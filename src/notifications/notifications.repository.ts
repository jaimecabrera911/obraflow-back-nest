import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { NewNotification, Notification, NotificationRecipient } from './notifications.types.js';

/** Quien recibe los avisos: miembros de la empresa que ven márgenes (los textos pueden referir obras y clientes). */
const RECIPIENT_PERMISSION = 'budgets.margins.view';
const LIST_LIMIT = 100;

interface NotificationRow {
  id: string;
  type: Notification['type'];
  title: string;
  body: string;
  entity_type: Notification['entityType'];
  entity_id: string;
  project_id: string | null;
  created_at: string;
  read_at: string | null;
}

@Injectable()
export class NotificationsRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Crea un aviso por destinatario y devuelve sus correos. */
  async createForMarginViewers(tenantId: string, input: NewNotification): Promise<NotificationRecipient[]> {
    const { rows } = await this.db.query<NotificationRecipient>(
      `WITH recipients AS (
         SELECT u.id, u.name, u.email
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         JOIN roles r ON r.id = m.role_id AND r.active
         JOIN role_permissions rp ON rp.role_id = m.role_id AND rp.permission_key = $2
         WHERE m.tenant_id = $1
       ), created AS (
         INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id)
         SELECT $1::uuid, id, $3::text, $4::text, $5::text, $6::text, $7::uuid FROM recipients
       )
       SELECT name, email FROM recipients`,
      [tenantId, RECIPIENT_PERMISSION, input.type, input.title, input.body, input.entityType, input.entityId],
    );
    return rows;
  }

  async createForUsers(tenantId: string, userIds: string[], input: NewNotification): Promise<void> {
    await this.db.query(
      `INSERT INTO notifications (tenant_id, user_id, type, title, body, entity_type, entity_id, project_id)
       SELECT m.tenant_id, m.user_id, $3::text, $4::text, $5::text, $6::text, $7::uuid, $8::uuid
       FROM memberships m WHERE m.tenant_id = $1 AND m.user_id = ANY($2::uuid[])`,
      [tenantId, userIds, input.type, input.title, input.body, input.entityType, input.entityId, input.projectId ?? null],
    );
  }

  async list(tenantId: string, userId: string): Promise<{ items: Notification[]; unread: number }> {
    const { rows } = await this.db.query<NotificationRow>(
      `SELECT id, type, title, body, entity_type, entity_id, project_id, created_at, read_at FROM notifications
       WHERE tenant_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT $3`,
      [tenantId, userId, LIST_LIMIT],
    );
    const unread = await this.db.query<{ unread: number }>(
      'SELECT COUNT(*)::int AS unread FROM notifications WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL',
      [tenantId, userId],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        entityType: row.entity_type,
        entityId: row.entity_id,
        ...(row.project_id ? { projectId: row.project_id } : {}),
        createdAt: isoUtc(row.created_at),
        readAt: row.read_at ? isoUtc(row.read_at) : null,
      })),
      unread: Number(unread.rows[0]?.unread ?? 0),
    };
  }

  async markRead(tenantId: string, userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND tenant_id = $2 AND user_id = $3',
      [id, tenantId, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async markAllRead(tenantId: string, userId: string): Promise<void> {
    await this.db.query(
      'UPDATE notifications SET read_at = now() WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL',
      [tenantId, userId],
    );
  }
}
