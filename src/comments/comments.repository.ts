import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

export type CommentTarget = { column: 'deal_id' | 'task_id' | 'expense_id'; id: string; projectId?: string };

export interface ExpenseTarget {
  createdBy: string | null;
  concept: string;
  projectName: string;
}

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
    if (t.column === 'expense_id') return Boolean(await this.findExpense(tenantId, t.projectId as string, t.id));
    const { rowCount } =
      t.column === 'deal_id'
        ? await this.db.query('SELECT 1 FROM crm_deals WHERE id = $1 AND tenant_id = $2', [t.id, tenantId])
        : await this.db.query(
            'SELECT 1 FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3',
            [t.id, t.projectId, tenantId],
          );
    return Boolean(rowCount);
  }

  async findExpense(tenantId: string, projectId: string, expenseId: string): Promise<ExpenseTarget | null> {
    const { rows } = await this.db.query<{ created_by: string | null; concept: string; project_name: string }>(
      `SELECT e.created_by, e.concept, p.name AS project_name
       FROM project_expenses e JOIN projects p ON p.id = e.project_id AND p.tenant_id = e.tenant_id
       WHERE e.id = $1 AND e.project_id = $2 AND e.tenant_id = $3`,
      [expenseId, projectId, tenantId],
    );
    return rows[0] ? { createdBy: rows[0].created_by, concept: rows[0].concept, projectName: rows[0].project_name } : null;
  }

  /**
   * Quienes pueden revisar gastos de la obra (costing.manage con acceso a ella), distintos del autor.
   * `participated`: ya comentó o revisó este gasto.
   */
  async listExpenseReviewers(
    tenantId: string,
    projectId: string,
    expenseId: string,
    exceptUserId: string,
  ): Promise<Array<{ userId: string; participated: boolean }>> {
    const { rows } = await this.db.query<{ user_id: string; participated: boolean }>(
      `SELECT m.user_id,
              (EXISTS (SELECT 1 FROM comments c WHERE c.tenant_id = m.tenant_id AND c.expense_id = $3 AND c.author_id = m.user_id)
               OR EXISTS (SELECT 1 FROM project_expense_reviews v WHERE v.expense_id = $3 AND v.user_id = m.user_id)) AS participated
       FROM memberships m
       JOIN roles r ON r.id = m.role_id AND r.active
       JOIN role_permissions rp ON rp.role_id = m.role_id AND rp.permission_key = 'costing.manage'
       WHERE m.tenant_id = $1 AND m.user_id <> $4
         AND (EXISTS (SELECT 1 FROM role_permissions v WHERE v.role_id = m.role_id AND v.permission_key = 'projects.view_all')
              OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.tenant_id = m.tenant_id AND pm.project_id = $2 AND pm.user_id = m.user_id))`,
      [tenantId, projectId, expenseId, exceptUserId],
    );
    return rows.map((row) => ({ userId: row.user_id, participated: row.participated }));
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
