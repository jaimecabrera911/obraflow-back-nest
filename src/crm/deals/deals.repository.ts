import type { DbTx } from '../../database/transaction.js';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import {
  isoUtc,
  paginationMeta,
  escapeLike,
} from '../../common/http/helpers.js';
import type {
  BranchRef,
  ClientRef,
  CreateDealInput,
  DealResponse,
  ListDealsResult,
  UpdateDealInput,
} from './deals.types.js';
import type { ListDealsQuery } from './deals.schemas.js';

/** Fila de dealSelectSQL. Alias explícitos: en Go el Scan es posicional; aquí pg usaría el último de los nombres duplicados. */
type DealRow = {
  id: string;
  code: string | null;
  client_id: string;
  client_ref_id: string;
  client_name: string;
  branch_id: string;
  branch_ref_id: string;
  branch_name: string;
  branch_code: string;
  title: string;
  project_id: string | null;
  stage: string;
  currency: string;
  estimated_value: number;
  expected_close_date: string | null;
  assigned_user_id: string | null;
  lost_reason: string | null;
  notes: string | null;
  origin?: string | null;
  proposal_status?: 'draft' | 'sent' | 'opened' | 'approved' | null;
  visit_date: string | null;
  visit_photos_count: number;
  cover_survey_photo_id: string | null;
  created_at: string;
  updated_at: string;
};

/** Equivale a dealSelectSQL de Go (mismas tablas, joins y subconsultas). */
const DEAL_SELECT_SQL = `
		SELECT d.id, d.code, d.client_id, c.id AS client_ref_id, c.name AS client_name, d.branch_id, b.id AS branch_ref_id, b.name AS branch_name, b.code AS branch_code,
		       d.title, d.project_id, d.stage, d.currency, d.estimated_value,
		       d.expected_close_date, d.assigned_user_id, d.lost_reason, d.notes, d.origin,
		       to_char(s.visit_date, 'YYYY-MM-DD') AS visit_date,
		       COALESCE((SELECT count(*)::int FROM crm_deal_survey_photos p WHERE p.deal_id = d.id AND p.tenant_id = d.tenant_id), 0) AS visit_photos_count,
		       (SELECT p.id::text FROM crm_deal_survey_photos p WHERE p.deal_id = d.id AND p.tenant_id = d.tenant_id ORDER BY p.created_at ASC LIMIT 1) AS cover_survey_photo_id,
		       d.created_at, d.updated_at,
		       (SELECT CASE WHEN pb.status IN ('approved', 'frozen') THEN 'approved'
		                    WHEN pb.status = 'sent' AND pb.opened_at IS NOT NULL THEN 'opened'
		                    ELSE pb.status END
		          FROM budgets pb WHERE pb.deal_id = d.id AND pb.tenant_id = d.tenant_id
		         ORDER BY pb.created_at DESC LIMIT 1) AS proposal_status
		FROM crm_deals d
		INNER JOIN crm_clients c ON c.id = d.client_id
		INNER JOIN branches b ON b.id = d.branch_id
		LEFT JOIN crm_deal_surveys s ON s.deal_id = d.id AND s.tenant_id = d.tenant_id
	`;

const SORT_COLUMNS: Record<string, string> = {
  createdAt: 'd.created_at',
  estimatedValue: 'd.estimated_value',
  expectedCloseDate: 'd.expected_close_date',
};

/** Equivale a scanDeal de Go: timestamps en UTC ISO y date/numeric según el contrato. */
function toDealResponse(row: DealRow): DealResponse {
  return {
    id: row.id,
    ...(row.code ? { code: row.code } : {}),
    clientId: row.client_id,
    client: { id: row.client_ref_id, name: row.client_name },
    branchId: row.branch_id,
    branch: {
      id: row.branch_ref_id,
      name: row.branch_name,
      code: row.branch_code,
    },
    title: row.title,
    projectId: row.project_id,
    stage: row.stage,
    currency: row.currency,
    estimatedValue: row.estimated_value,
    expectedCloseDate: isoUtc(row.expected_close_date),
    assignedUserId: row.assigned_user_id,
    lostReason: row.lost_reason,
    notes: row.notes,
    ...(row.origin ? { origin: row.origin } : {}),
    proposalStatus: row.proposal_status ?? null,
    visitDate: row.visit_date,
    visitPhotosCount: row.visit_photos_count,
    coverSurveyPhotoId: row.cover_survey_photo_id,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

export interface NewDealResolved {
  branchId: string;
  stage: string;
  currency: string;
  estimatedValue: number;
  lostReason: string | null;
}

@Injectable()
export class DealsRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Área del miembro dentro del tenant: undefined si no es miembro, null si no tiene área. */
  async findMemberArea(
    tenantId: string,
    userId: string,
  ): Promise<string | null | undefined> {
    const row = (
      await this.db.query<{ area: string | null }>(
        'SELECT area FROM memberships WHERE tenant_id = $1 AND user_id = $2',
        [tenantId, userId],
      )
    ).rows[0];
    return row ? row.area : undefined;
  }

  async findClientForTenant(
    clientId: string,
    tenantId: string,
  ): Promise<ClientRef | null> {
    const { rows } = await this.db.query<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM crm_clients WHERE id = $1 AND tenant_id = $2`,
      [clientId, tenantId],
    );
    const row = rows[0];
    return row ? { id: row.id, branchId: row.branch_id } : null;
  }

  async findBranchForTenant(
    branchId: string,
    tenantId: string,
  ): Promise<BranchRef | null> {
    const { rows } = await this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM branches WHERE id = $1 AND tenant_id = $2`,
      [branchId, tenantId],
    );
    const row = rows[0];
    return row ? { id: row.id, status: row.status } : null;
  }

  async listDeals(
    tenantId: string,
    query: ListDealsQuery,
  ): Promise<ListDealsResult> {
    const where: string[] = ['d.tenant_id = $1'];
    const args: unknown[] = [tenantId];
    const add = (cond: (n: number) => string, value: unknown) => {
      args.push(value);
      where.push(cond(args.length));
    };
    if (query.branchId) add((n) => `d.branch_id = $${n}`, query.branchId);
    if (query.clientId) add((n) => `d.client_id = $${n}`, query.clientId);
    if (query.assignedUserId)
      add((n) => `d.assigned_user_id = $${n}`, query.assignedUserId);
    if (query.stage) add((n) => `d.stage = $${n}`, query.stage);
    if (query.search)
      add((n) => `d.title ILIKE $${n}`, `%${escapeLike(query.search)}%`);
    const whereSql = where.join(' AND ');

    const { rows: countRows } = await this.db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM crm_deals d WHERE ${whereSql}`,
      args,
    );
    const total = countRows[0]?.total ?? 0;

    const sortCol = SORT_COLUMNS[query.sort] ?? 'd.created_at';
    const orderDir = query.order === 'asc' ? 'ASC' : 'DESC';
    const n = args.length;

    const { rows } = await this.db.query<DealRow>(
      `${DEAL_SELECT_SQL} WHERE ${whereSql}
			ORDER BY ${sortCol} ${orderDir}
			LIMIT $${n + 1} OFFSET $${n + 2}
		`,
      [...args, query.limit, (query.page - 1) * query.limit],
    );

    return {
      data: rows.map(toDealResponse),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async listAllDealsForKanban(
    tenantId: string,
    branchId?: string,
  ): Promise<DealResponse[]> {
    const { rows } = branchId
      ? await this.db.query<DealRow>(
          `${DEAL_SELECT_SQL} WHERE d.tenant_id = $1 AND d.branch_id = $2 ORDER BY d.created_at DESC`,
          [tenantId, branchId],
        )
      : await this.db.query<DealRow>(
          `${DEAL_SELECT_SQL} WHERE d.tenant_id = $1 ORDER BY d.created_at DESC`,
          [tenantId],
        );
    return rows.map(toDealResponse);
  }

  async findDealById(
    id: string,
    tenantId: string,
  ): Promise<DealResponse | null> {
    const { rows } = await this.db.query<DealRow>(
      `${DEAL_SELECT_SQL} WHERE d.id = $1 AND d.tenant_id = $2`,
      [id, tenantId],
    );
    const row = rows[0];
    return row ? toDealResponse(row) : null;
  }

  /** INSERT ... RETURNING id. Devuelve el id creado. */
  async createDeal(
    tenantId: string,
    input: CreateDealInput,
    resolved: NewDealResolved,
    outer?: DbTx,
  ): Promise<string> {
    const run = async (tx: DbTx): Promise<string> => {
      const seqRow = (
        await tx.query<{ seq: number }>(
          `
            INSERT INTO tenant_deal_sequences (tenant_id, next_number)
            VALUES ($1, 2)
            ON CONFLICT (tenant_id) DO UPDATE
            SET next_number = tenant_deal_sequences.next_number + 1,
                updated_at = NOW()
            RETURNING next_number - 1 AS seq
          `,
          [tenantId],
        )
      ).rows[0];
      const code = `LEAD${String(seqRow.seq).padStart(6, '0')}`;

      const { rows } = await tx.query<{ id: string }>(
        `
			INSERT INTO crm_deals (tenant_id, code, client_id, branch_id, assigned_user_id, title, stage, currency, estimated_value, expected_close_date, lost_reason, notes)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
			RETURNING id
		`,
        [
          tenantId,
          code,
          input.clientId,
          resolved.branchId,
          input.assignedUserId ?? null,
          input.title,
          resolved.stage,
          resolved.currency,
          resolved.estimatedValue,
          input.expectedCloseDate ?? null,
          resolved.lostReason,
          input.notes ?? null,
        ],
      );
      return rows[0].id;
    };
    return outer ? run(outer) : this.db.transaction(run);
  }

  /** UPDATE dinámico: solo las columnas presentes en `input` (como UpdateDeal de Go). */
  async updateDeal(
    id: string,
    tenantId: string,
    input: UpdateDealInput,
  ): Promise<void> {
    const sets: string[] = ['updated_at = $1'];
    const args: unknown[] = [new Date()];
    const add = (col: string, value: unknown) => {
      args.push(value);
      sets.push(`${col} = $${args.length}`);
    };
    if (input.clientId !== undefined) add('client_id', input.clientId);
    if (input.branchId !== undefined) add('branch_id', input.branchId);
    if (input.title !== undefined) add('title', input.title);
    if (input.stage !== undefined) add('stage', input.stage);
    if (input.currency !== undefined) add('currency', input.currency);
    if (input.estimatedValue !== undefined)
      add('estimated_value', input.estimatedValue);
    if (input.expectedCloseDate !== undefined)
      add('expected_close_date', input.expectedCloseDate);
    if (input.assignedUserId !== undefined)
      add('assigned_user_id', input.assignedUserId);
    if (input.lostReason !== undefined) add('lost_reason', input.lostReason);
    if (input.notes !== undefined) add('notes', input.notes);

    args.push(id, tenantId);
    await this.db.query(
      `
			UPDATE crm_deals SET ${sets.join(', ')} WHERE id = $${args.length - 1} AND tenant_id = $${args.length}
		`,
      args,
    );
  }

  async moveDealStage(
    id: string,
    tenantId: string,
    stage: string,
    lostReason: string | null,
  ): Promise<void> {
    await this.db.query(
      `
			UPDATE crm_deals SET stage = $1, lost_reason = $2, updated_at = $3
			WHERE id = $4 AND tenant_id = $5
		`,
      [stage, lostReason, new Date(), id, tenantId],
    );
  }
}
