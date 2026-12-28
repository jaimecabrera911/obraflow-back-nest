import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import type { DbTx } from '../database/transaction.js';
import { statusLabel } from '../projects/lifecycle.js';
import { getBogotaBaseDate } from '../documents/calendar-days.js';
import { TimeclockRepository } from '../timeclock/timeclock.repository.js';
import { CloseoutRepository } from './closeout.repository.js';
import { actFileUrl, type Act, type ActData, type ActSignatures, DeliveryActsRepository } from './delivery-acts.repository.js';
import type { DraftInput, EmitInput } from './delivery-acts.schemas.js';

const CLOSED = new Set(['completed', 'liquidated', 'cancelled']);
const PARTIAL_STATUSES = new Set(['active', 'review']);
const FILE_URL = /^\/crm\/projects\/[0-9a-f-]{36}\/delivery-acts\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const projectNotFound = () => new ApiError(404, 'NOT_FOUND', 'Proyecto no encontrado');

function assertOpen(status: string | null): asserts status is string {
  if (status === null) throw projectNotFound();
  if (CLOSED.has(status))
    throw new ApiError(409, 'PROJECT_CLOSED', `La obra está en estado "${statusLabel(status)}"; no admite actas de entrega.`);
}

@Injectable()
export class DeliveryActsService {
  constructor(
    private readonly repo: DeliveryActsRepository,
    private readonly closeouts: CloseoutRepository,
    private readonly timeclock: TimeclockRepository,
  ) {}

  /** Sin `withContactData` el cliente viaja solo con `name` y `linked`: son datos del CRM. */
  async list(tenantId: string, projectId: string, withContactData: boolean) {
    if ((await this.repo.projectStatus(tenantId, projectId)) === null) throw projectNotFound();
    const [acts, client] = await Promise.all([this.repo.list(tenantId, projectId), this.repo.client(tenantId, projectId)]);
    if (withContactData) return { ...acts, client };
    return {
      ...acts,
      client: {
        id: null,
        name: client.name,
        documentType: null,
        documentNumber: null,
        phone: null,
        email: null,
        address: null,
        city: null,
        department: null,
        linked: client.linked,
        contacts: [],
      },
    };
  }

  async saveDraft(tenantId: string, projectId: string, userId: string, input: DraftInput): Promise<Act> {
    return this.repo.transaction(async (tx) => {
      assertOpen(await this.repo.projectStatus(tenantId, projectId, tx, true));
      const draft = await this.repo.findDraft(tenantId, projectId, tx);
      const data = await this.resolve(tenantId, projectId, userId, input, draft, tx);
      if (draft) return this.repo.updateDraft(tenantId, projectId, draft.id, data, null, tx);
      return this.repo.insert(tenantId, projectId, userId, await this.number(tenantId, tx), data, null, tx);
    });
  }

  /** Firma el acta (consume el borrador). La final además entrega la obra, en la misma transacción. */
  async emit(
    tenantId: string,
    projectId: string,
    userId: string,
    input: EmitInput,
    evidence: { ip: string; userAgent: string },
  ): Promise<Act> {
    if (input.type === 'final') await this.timeclock.closeExpired(tenantId);
    const signatures: ActSignatures = {
      contractorSignature: input.contractorSignature,
      clientSignature: input.clientSignature,
      ...evidence,
    };
    return this.repo.transaction(async (tx) => {
      const status = await this.repo.projectStatus(tenantId, projectId, tx, true);
      assertOpen(status);
      if (input.type === 'partial' && !PARTIAL_STATUSES.has(status))
        throw new ApiError(
          409,
          'PROJECT_NOT_DELIVERABLE',
          `El acta parcial solo se emite con la obra en ejecución o en revisión; está en estado "${statusLabel(status)}".`,
        );
      const draft = await this.repo.findDraft(tenantId, projectId, tx);
      const data = await this.resolve(tenantId, projectId, userId, input, null, tx);
      if (input.type === 'final') {
        await this.closeouts.closeWithin(tx, tenantId, projectId, userId, {
          deliveryNotes: data.observations,
          warrantyMonths: data.warrantyMonths,
          deliveryDate: data.deliveryDate,
          signerName: data.receiverName,
          signerIdNumber: data.receiverIdNumber,
          clientSignature: input.clientSignature,
          ...evidence,
        });
      }
      const act = draft
        ? await this.repo.updateDraft(tenantId, projectId, draft.id, data, signatures, tx)
        : await this.repo.insert(tenantId, projectId, userId, await this.number(tenantId, tx), data, signatures, tx);
      await this.repo.createDailyLog(tenantId, projectId, userId, act, tx);
      return act;
    });
  }

  async uploadFile(tenantId: string, projectId: string, userId: string, file: { contentType: string; data: Buffer; name: string }) {
    assertOpen(await this.repo.projectStatus(tenantId, projectId));
    return this.repo.createFile(tenantId, projectId, userId, file);
  }

  async file(tenantId: string, projectId: string, fileId: string) {
    const file = await this.repo.findFile(tenantId, projectId, fileId);
    if (!file) throw new ApiError(404, 'NOT_FOUND', 'El archivo no existe');
    return file;
  }

  private number(tenantId: string, tx: DbTx) {
    return this.repo.nextNumber(tenantId, getBogotaBaseDate(null).slice(0, 4), tx);
  }

  /** Lo que no llega conserva el valor del borrador, o el valor inicial. */
  private async resolve(
    tenantId: string,
    projectId: string,
    userId: string,
    input: DraftInput,
    draft: Act | null,
    tx: DbTx,
  ): Promise<ActData> {
    const pick = <T>(value: T | undefined, previous: T | undefined, initial: T): T =>
      value !== undefined ? value : previous !== undefined ? previous : initial;

    const deliveredByUserId = input.deliveredByUserId ?? draft?.deliveredByUserId ?? userId;
    const deliveredByName = await this.repo.memberName(tenantId, deliveredByUserId, tx);
    if (deliveredByName === undefined)
      throw validationError('Datos inválidos', [
        { path: 'deliveredByUserId', message: 'El responsable de la entrega no pertenece a la empresa' },
      ]);

    return {
      type: input.type,
      deliveryDate: pick(input.deliveryDate, draft?.deliveryDate, getBogotaBaseDate(null)),
      warrantyMonths: pick(input.warrantyMonths, draft?.warrantyMonths, 0),
      deliveredByUserId,
      deliveredByName,
      receiverName: pick(input.receiverName, draft?.receiverName, ''),
      receiverIdNumber: pick(input.receiverIdNumber, draft?.receiverIdNumber, ''),
      receiverRole: pick(input.receiverRole, draft?.receiverRole, ''),
      items: pick(input.items, draft?.items, []),
      observations: pick(input.observations, draft?.observations, ''),
      remediationDate: pick(input.remediationDate, draft?.remediationDate, null),
      attachmentIds: await this.attachmentIds(
        tenantId,
        projectId,
        pick(input.attachments, draft?.attachments.map((a) => a.url), []),
        tx,
      ),
    };
  }

  private async attachmentIds(tenantId: string, projectId: string, urls: string[], tx: DbTx): Promise<string[]> {
    const invalid = () =>
      validationError('Datos inválidos', [{ path: 'attachments', message: 'Hay un archivo adjunto que no es de esta obra' }]);
    const ids = [...new Set(urls)].map((url) => {
      const id = FILE_URL.exec(url)?.[1];
      if (!id || url !== actFileUrl(projectId, id)) throw invalid();
      return id;
    });
    if (ids.length && (await this.repo.countFiles(tenantId, projectId, ids, tx)) !== ids.length) throw invalid();
    return ids;
  }
}
