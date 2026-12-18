import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

export type CommentTarget = { column: 'deal_id' | 'task_id'; id: string; projectId?: string };

export interface CommentRow {
  id: string;
  author_id: string | null;
  author_name: string;
  body: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const SELECT = `
  SELECT c.id, c.author_id, COALESCE(u.name, 'Usuario eliminado') AS author_name, c.body, c.created_at, c.updated_at
  FROM comments c LEFT JOIN users u ON u.id = c.author_id`;

@Injectable()
export class CommentsRepository {
  constructor(private readonly db: DatabaseService) {}

  /** `column` es una constante del código, nunca entrada del usuario. */
  async targetExists(tenantId: string, t: CommentTarget): Promise<boolean> {
    const { rowCount } =
      t.column === 'deal_id'
        ? await this.db.query('SELECT 1 FROM crm_deals WHERE id = $1 AND tenant_id = $2', [t.id, tenantId])
        : await this.db.query(
            'SELECT 1 FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
            [t.id, t.projectId, tenantId],
          );
    return Boolean(rowCount);
  }

  async list(tenantId: string, t: CommentTarget): Promise<CommentRow[]> {
    const { rows } = await this.db.query<CommentRow>(
      `${SELECT} WHERE c.tenant_id = $1 AND c.${t.column} = $2 ORDER BY c.created_at ASC LIMIT 500`,
      [tenantId, t.id],
    );
    return rows;
  }

  async findOne(id: string, tenantId: string): Promise<CommentRow | null> {
    const { rows } = await this.db.query<CommentRow>(`${SELECT} WHERE c.id = $1 AND c.tenant_id = $2`, [id, tenantId]);
    return rows[0] ?? null;
  }

  async create(tenantId: string, t: CommentTarget, authorId: string, body: string): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO comments (tenant_id, ${t.column}, author_id, body) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, t.id, authorId, body],
    );
    return rows[0].id;
  }

  async update(id: string, tenantId: string, body: string): Promise<void> {
    await this.db.query('UPDATE comments SET body = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2', [id, tenantId, body]);
  }

  async remove(id: string, tenantId: string): Promise<void> {
    await this.db.query('DELETE FROM comments WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  }
}
