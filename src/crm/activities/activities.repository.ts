import { Injectable } from '@nestjs/common';
import { isoUtc, paginationMeta } from '../../common/http/helpers.js';
import { DatabaseService } from '../../database/database.service.js';
import type {
  ActivityResponse,
  CreateActivityInput,
  DealClientRef,
  ListActivitiesQuery,
  ListActivitiesResponse,
} from './activities.types.js';

interface ActivityRow {
  id: string;
  client_id: string | null;
  deal_id: string | null;
  user_id: string | null;
  type: string;
  title: string;
  description: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  result_notes: string | null;
  created_at: string;
  updated_at: string;
}

const ACTIVITY_COLUMNS = `id, client_id, deal_id, user_id, type, title, description, scheduled_at, completed_at, result_notes, created_at, updated_at`;

function toActivity(row: ActivityRow): ActivityResponse {
  return {
    id: row.id,
    clientId: row.client_id,
    dealId: row.deal_id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    description: row.description,
    scheduledAt: isoUtc(row.scheduled_at),
    completedAt: isoUtc(row.completed_at),
    resultNotes: row.result_notes,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** Equivale a PGActivitiesRepository (internal/crm/activities.go). */
@Injectable()
export class ActivitiesRepository {
  constructor(private readonly db: DatabaseService) {}

  async findClientForTenant(
    clientId: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM crm_clients WHERE id = $1 AND tenant_id = $2)`,
      [clientId, tenantId],
    );
    return rows[0].exists;
  }

  async findDealForTenant(
    dealId: string,
    tenantId: string,
  ): Promise<DealClientRef | null> {
    const { rows } = await this.db.query<{ id: string; client_id: string }>(
      `SELECT id, client_id FROM crm_deals WHERE id = $1 AND tenant_id = $2`,
      [dealId, tenantId],
    );
    const row = rows[0];
    return row ? { id: row.id, clientId: row.client_id } : null;
  }

  async listActivities(
    tenantId: string,
    query: ListActivitiesQuery,
  ): Promise<ListActivitiesResponse> {
    const where: string[] = ['tenant_id = $1'];
    const args: unknown[] = [tenantId];
    const addFilter = (column: string, value: string): void => {
      args.push(value);
      where.push(`${column} = $${args.length}`);
    };

    if (query.dealId) addFilter('deal_id', query.dealId);
    if (query.clientId) addFilter('client_id', query.clientId);
    if (query.userId) addFilter('user_id', query.userId);
    if (query.type) addFilter('type', query.type);
    if (query.status === 'pending') where.push('completed_at IS NULL');
    else if (query.status === 'completed')
      where.push('completed_at IS NOT NULL');
    const whereSql = where.join(' AND ');

    const count = await this.db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM crm_activities WHERE ${whereSql}`,
      args,
    );
    const total = count.rows[0].total;

    const { rows } = await this.db.query<ActivityRow>(
      `SELECT ${ACTIVITY_COLUMNS} FROM crm_activities
			WHERE ${whereSql}
			ORDER BY scheduled_at ASC, created_at DESC
			LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, query.limit, (query.page - 1) * query.limit],
    );
    return {
      data: rows.map(toActivity),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async findActivityById(
    id: string,
    tenantId: string,
  ): Promise<ActivityResponse | null> {
    const { rows } = await this.db.query<ActivityRow>(
      `SELECT ${ACTIVITY_COLUMNS} FROM crm_activities WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toActivity(rows[0]) : null;
  }

  async createActivity(
    tenantId: string,
    userId: string,
    input: CreateActivityInput,
  ): Promise<ActivityResponse> {
    const { rows } = await this.db.query<ActivityRow>(
      `INSERT INTO crm_activities (tenant_id, user_id, client_id, deal_id, type, title, description, scheduled_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING ${ACTIVITY_COLUMNS}`,
      [
        tenantId,
        userId,
        input.clientId,
        input.dealId,
        input.type,
        input.title,
        input.description,
        input.scheduledAt,
      ],
    );
    return toActivity(rows[0]);
  }

  async completeActivity(
    id: string,
    tenantId: string,
    resultNotes: string | null,
  ): Promise<ActivityResponse | null> {
    const now = new Date();
    const { rows } = await this.db.query<ActivityRow>(
      `UPDATE crm_activities SET completed_at = $1, result_notes = $2, updated_at = $1
			WHERE id = $3 AND tenant_id = $4
			RETURNING ${ACTIVITY_COLUMNS}`,
      [now, resultNotes, id, tenantId],
    );
    return rows[0] ? toActivity(rows[0]) : null;
  }

  async deleteActivity(id: string, tenantId: string): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM crm_activities WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
