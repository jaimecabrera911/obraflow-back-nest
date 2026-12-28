import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import { FileStore } from '../storage/file-store.service.js';

export interface ActItem {
  label: string;
  status: 'ok' | 'observed' | 'na' | null;
}

/** Contenido editable de un acta, ya resuelto (sin campos opcionales). */
export interface ActData {
  type: 'partial' | 'final';
  deliveryDate: string;
  warrantyMonths: number;
  deliveredByUserId: string | null;
  deliveredByName: string;
  receiverName: string;
  receiverIdNumber: string;
  receiverRole: string;
  items: ActItem[];
  observations: string;
  remediationDate: string | null;
  attachmentIds: string[];
}

export interface ActFile {
  url: string;
  name: string;
  type: string;
  size: number;
}

export type Act = Omit<ActData, 'attachmentIds'> & {
  id: string;
  number: string;
  status: 'draft' | 'signed';
  attachments: ActFile[];
  signedAt: string | null;
};

export interface ActSignatures {
  contractorSignature: string;
  clientSignature: string;
  ip: string;
  userAgent: string;
}

export interface ActClient {
  /** Id del cliente del CRM; null si no está enlazado. */
  id: string | null;
  name: string | null;
  documentType: string | null;
  documentNumber: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  department: string | null;
  /** true si viene de un cliente del CRM; si no, son los datos sueltos de la obra. */
  linked: boolean;
  contacts: { name: string; jobTitle: string | null }[];
}

interface ClientRow {
  project_client_name: string;
  project_address: string;
  project_client_phone: string;
  client_id: string | null;
  name: string | null;
  document_type: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  department: string | null;
}

export const actFileUrl = (projectId: string, fileId: string) => `/crm/projects/${projectId}/delivery-acts/files/${fileId}`;

interface ActRow {
  id: string;
  project_id: string;
  number: string;
  type: ActData['type'];
  status: Act['status'];
  delivery_date: string;
  warranty_months: number;
  delivered_by_user_id: string | null;
  delivered_by_name: string;
  receiver_name: string;
  receiver_id_number: string;
  receiver_role: string;
  items: ActItem[];
  observations: string;
  remediation_date: string | null;
  attachment_ids: string[];
  signed_at: Date | string | null;
}

interface FileRow {
  id: string;
  content_type: string;
  file_name: string;
  file_size: number;
}

/** Sin las firmas: nunca viajan en el JSON. */
const COLUMNS = `id, project_id, number, type, status, to_char(delivery_date, 'YYYY-MM-DD') AS delivery_date,
  warranty_months, delivered_by_user_id, delivered_by_name, receiver_name, receiver_id_number, receiver_role, items,
  observations, to_char(remediation_date, 'YYYY-MM-DD') AS remediation_date, attachment_ids, signed_at`;

const DATA_COLUMNS = [
  'type',
  'delivery_date',
  'warranty_months',
  'delivered_by_user_id',
  'delivered_by_name',
  'receiver_name',
  'receiver_id_number',
  'receiver_role',
  'items',
  'observations',
  'remediation_date',
  'attachment_ids',
];

const values = (d: ActData): unknown[] => [
  d.type,
  d.deliveryDate,
  d.warrantyMonths,
  d.deliveredByUserId,
  d.deliveredByName,
  d.receiverName,
  d.receiverIdNumber,
  d.receiverRole,
  JSON.stringify(d.items),
  d.observations,
  d.remediationDate,
  d.attachmentIds,
];

const SIGNATURE_COLUMNS = ['contractor_signature', 'client_signature', 'signer_ip', 'signer_user_agent'];

type Queryable = Pick<DbTx, 'query'>;

@Injectable()
export class DeliveryActsRepository {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Estado de la obra del tenant; con `lock` la bloquea hasta el fin de la transacción. */
  async projectStatus(tenantId: string, projectId: string, db: Queryable = this.db, lock = false): Promise<string | null> {
    const { rows } = await db.query<{ status: string }>(
      `SELECT status FROM projects WHERE id = $1 AND tenant_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [projectId, tenantId],
    );
    return rows[0]?.status ?? null;
  }

  /** undefined si no es miembro de la empresa. */
  async memberName(tenantId: string, userId: string, db: Queryable): Promise<string | undefined> {
    const { rows } = await db.query<{ name: string }>(
      'SELECT u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 AND m.user_id = $2',
      [tenantId, userId],
    );
    return rows[0]?.name;
  }

  async countFiles(tenantId: string, projectId: string, ids: string[], db: Queryable): Promise<number> {
    const { rows } = await db.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM project_delivery_files WHERE tenant_id = $1 AND project_id = $2 AND id = ANY($3::uuid[])',
      [tenantId, projectId, ids],
    );
    return rows[0].count;
  }

  /** El cliente de la obra, o el del negocio; sin ninguno, los datos escritos en la obra. */
  async client(tenantId: string, projectId: string): Promise<ActClient> {
    const { rows } = await this.db.query<ClientRow>(
      `SELECT p.client_name AS project_client_name, p.address AS project_address,
              p.client_phone AS project_client_phone, c.id AS client_id, c.name,
              c.document_type, c.tax_id, c.phone, c.email, c.address, COALESCE(ci.name, c.city) AS city,
              d.name AS department
       FROM projects p
       LEFT JOIN crm_clients c ON c.tenant_id = p.tenant_id AND c.id = COALESCE(p.client_id,
         (SELECT deal.client_id FROM crm_deals deal WHERE deal.tenant_id = p.tenant_id AND deal.id = p.deal_id))
       LEFT JOIN cities ci ON ci.id = c.city_id
       LEFT JOIN departments d ON d.id = c.department_id
       WHERE p.id = $1 AND p.tenant_id = $2`,
      [projectId, tenantId],
    );
    const row = rows[0];
    const text = (value: string | null | undefined) => value?.trim() || null;
    if (!row.client_id) {
      return {
        id: null,
        name: text(row.project_client_name),
        documentType: null,
        documentNumber: null,
        phone: text(row.project_client_phone),
        email: null,
        address: text(row.project_address),
        city: null,
        department: null,
        linked: false,
        contacts: [],
      };
    }
    const contacts = await this.db.query<{ name: string; job_title: string | null }>(
      'SELECT name, job_title FROM crm_contacts WHERE client_id = $1 ORDER BY is_primary DESC, name',
      [row.client_id],
    );
    return {
      id: row.client_id,
      name: text(row.name),
      documentType: text(row.document_type),
      documentNumber: text(row.tax_id),
      phone: text(row.phone),
      email: text(row.email),
      address: text(row.address),
      city: text(row.city),
      department: text(row.department),
      linked: true,
      contacts: contacts.rows.map((c) => ({ name: c.name, jobTitle: text(c.job_title) })),
    };
  }

  /** La entrada de bitácora que deja un acta emitida: interna y a nombre de quien la emite. */
  async createDailyLog(tenantId: string, projectId: string, userId: string, act: Act, db: Queryable): Promise<void> {
    const kind = act.type === 'final' ? 'final' : 'parcial';
    await db.query(
      `INSERT INTO project_daily_logs
         (tenant_id, project_id, log_date, weather, notes, visible_to_client, author_name, author_role, created_by, delivery_act_id)
       SELECT $1::uuid, $2::uuid, $3::date, 'sunny', $4::text, false, u.name, 'Obra', u.id, $6::uuid
       FROM users u WHERE u.id = $5::uuid`,
      [
        tenantId,
        projectId,
        act.deliveryDate,
        `Acta de entrega ${kind} ${act.number} emitida. Recibe: ${act.receiverName}.`,
        userId,
        act.id,
      ],
    );
  }

  /** Firmadas primero por fecha de firma descendente; el borrador aparte. */
  async list(tenantId: string, projectId: string): Promise<{ items: Act[]; draft: Act | null }> {
    const { rows } = await this.db.query<ActRow>(
      `SELECT ${COLUMNS} FROM project_delivery_acts WHERE tenant_id = $1 AND project_id = $2
       ORDER BY signed_at DESC NULLS LAST, number DESC`,
      [tenantId, projectId],
    );
    const acts = await this.toActs(tenantId, projectId, rows, this.db);
    return {
      items: acts.filter((a) => a.status === 'signed'),
      draft: acts.find((a) => a.status === 'draft') ?? null,
    };
  }

  async findDraft(tenantId: string, projectId: string, db: Queryable): Promise<Act | null> {
    const { rows } = await db.query<ActRow>(
      `SELECT ${COLUMNS} FROM project_delivery_acts WHERE tenant_id = $1 AND project_id = $2 AND status = 'draft' FOR UPDATE`,
      [tenantId, projectId],
    );
    return (await this.toActs(tenantId, projectId, rows, db))[0] ?? null;
  }

  async nextNumber(tenantId: string, year: string, db: Queryable): Promise<string> {
    const { rows } = await db.query<{ last_number: number }>(
      `INSERT INTO delivery_act_sequences (tenant_id, last_number) VALUES ($1, 1)
       ON CONFLICT (tenant_id) DO UPDATE SET last_number = delivery_act_sequences.last_number + 1
       RETURNING last_number`,
      [tenantId],
    );
    return `ACT-${year}-${String(rows[0].last_number).padStart(3, '0')}`;
  }

  async insert(
    tenantId: string,
    projectId: string,
    userId: string,
    number: string,
    data: ActData,
    signatures: ActSignatures | null,
    db: Queryable,
  ): Promise<Act> {
    const columns = ['tenant_id', 'project_id', 'created_by', 'number', 'status', ...DATA_COLUMNS];
    const params = [tenantId, projectId, userId, number, signatures ? 'signed' : 'draft', ...values(data)];
    if (signatures) {
      columns.push(...SIGNATURE_COLUMNS);
      params.push(signatures.contractorSignature, signatures.clientSignature, signatures.ip, signatures.userAgent);
    }
    const placeholders = params.map((_, i) => `$${i + 1}`);
    if (signatures) {
      columns.push('signed_at');
      placeholders.push('now()');
    }
    const { rows } = await db.query<ActRow>(
      `INSERT INTO project_delivery_acts (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING ${COLUMNS}`,
      params,
    );
    return (await this.toActs(tenantId, projectId, rows, db))[0];
  }

  /** Solo toca borradores: un acta firmada es inmutable. */
  async updateDraft(
    tenantId: string,
    projectId: string,
    id: string,
    data: ActData,
    signatures: ActSignatures | null,
    db: Queryable,
  ): Promise<Act> {
    const columns = [...DATA_COLUMNS];
    const params = [id, tenantId, ...values(data)];
    if (signatures) {
      columns.push(...SIGNATURE_COLUMNS);
      params.push(signatures.contractorSignature, signatures.clientSignature, signatures.ip, signatures.userAgent);
    }
    const set = columns.map((column, i) => `${column} = $${i + 3}`);
    if (signatures) set.push("status = 'signed'", 'signed_at = now()');
    const { rows } = await db.query<ActRow>(
      `UPDATE project_delivery_acts SET ${set.join(', ')}, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND status = 'draft' RETURNING ${COLUMNS}`,
      params,
    );
    return (await this.toActs(tenantId, projectId, rows, db))[0];
  }

  async createFile(
    tenantId: string,
    projectId: string,
    userId: string,
    file: { contentType: string; data: Buffer; name: string },
  ): Promise<ActFile> {
    const key = `${tenantId}/delivery-acts/${projectId}/${randomUUID()}`;
    await this.files.save(key, file.data, file.contentType);
    const { rows } = await this.db.query<FileRow>(
      `INSERT INTO project_delivery_files (tenant_id, project_id, content_type, file_name, file_size, storage_key, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, content_type, file_name, file_size`,
      [tenantId, projectId, file.contentType, file.name, file.data.length, key, userId],
    );
    return this.toFile(projectId, rows[0]);
  }

  async findFile(tenantId: string, projectId: string, fileId: string) {
    const { rows } = await this.db.query<{ content_type: string; file_name: string; storage_key: string }>(
      'SELECT content_type, file_name, storage_key FROM project_delivery_files WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
      [fileId, projectId, tenantId],
    );
    if (!rows[0]) return null;
    const file = await this.files.resolve({ ...rows[0], image_data: null });
    return file ? { ...file, fileName: rows[0].file_name } : null;
  }

  private toFile(projectId: string, row: FileRow): ActFile {
    return { url: actFileUrl(projectId, row.id), name: row.file_name, type: row.content_type, size: row.file_size };
  }

  private async toActs(tenantId: string, projectId: string, rows: ActRow[], db: Queryable): Promise<Act[]> {
    const ids = rows.flatMap((r) => r.attachment_ids);
    const found = ids.length
      ? (
          await db.query<FileRow>(
            `SELECT id, content_type, file_name, file_size FROM project_delivery_files
             WHERE tenant_id = $1 AND project_id = $2 AND id = ANY($3::uuid[])`,
            [tenantId, projectId, ids],
          )
        ).rows
      : [];
    const files = new Map(found.map((f) => [f.id, this.toFile(projectId, f)]));
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      type: r.type,
      deliveryDate: r.delivery_date,
      warrantyMonths: r.warranty_months,
      deliveredByUserId: r.delivered_by_user_id,
      deliveredByName: r.delivered_by_name,
      receiverName: r.receiver_name,
      receiverIdNumber: r.receiver_id_number,
      receiverRole: r.receiver_role,
      items: r.items,
      observations: r.observations,
      remediationDate: r.remediation_date,
      attachments: r.attachment_ids.flatMap((id) => files.get(id) ?? []),
      signedAt: r.signed_at ? isoUtc(r.signed_at as string) : null,
    }));
  }
}
