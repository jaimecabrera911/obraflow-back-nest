import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { BudgetTemplateInput } from './budget-templates.schemas.js';

export interface BudgetTemplate extends Omit<BudgetTemplateInput, 'id'> {
  id: string;
  createdAt: string;
}

interface TemplateRow {
  id: string;
  name: string;
  description: string;
  project_type: string;
  tax_scheme: BudgetTemplateInput['taxScheme'];
  percentages: BudgetTemplateInput['percentages'];
  chapters: BudgetTemplateInput['chapters'];
  created_at: string;
}

const COLUMNS = 'id, name, description, project_type, tax_scheme, percentages, chapters, created_at';

const toTemplate = (row: TemplateRow): BudgetTemplate => ({
  id: row.id,
  name: row.name,
  description: row.description,
  projectType: row.project_type,
  taxScheme: row.tax_scheme,
  percentages: row.percentages,
  chapters: row.chapters,
  createdAt: isoUtc(row.created_at),
});

@Injectable()
export class BudgetTemplatesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<BudgetTemplate[]> {
    const { rows } = await this.db.query<TemplateRow>(
      `SELECT ${COLUMNS} FROM budget_templates WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [tenantId],
    );
    return rows.map(toTemplate);
  }

  /** Con `input.id` repetido devuelve la plantilla ya guardada. null: el id pertenece a otra empresa. */
  async create(tenantId: string, userId: string, input: BudgetTemplateInput): Promise<BudgetTemplate | null> {
    const { rows } = await this.db.query<TemplateRow>(
      `INSERT INTO budget_templates (tenant_id, name, description, project_type, tax_scheme, percentages, chapters, created_by, id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, COALESCE($9::uuid, gen_random_uuid()))
       ON CONFLICT (id) DO NOTHING RETURNING ${COLUMNS}`,
      [
        tenantId,
        input.name,
        input.description,
        input.projectType,
        input.taxScheme,
        JSON.stringify(input.percentages),
        JSON.stringify(input.chapters),
        userId,
        input.id ?? null,
      ],
    );
    if (rows[0]) return toTemplate(rows[0]);
    const existing = await this.db.query<TemplateRow>(
      `SELECT ${COLUMNS} FROM budget_templates WHERE id = $1 AND tenant_id = $2`,
      [input.id, tenantId],
    );
    return existing.rows[0] ? toTemplate(existing.rows[0]) : null;
  }

  async update(tenantId: string, id: string, input: BudgetTemplateInput): Promise<BudgetTemplate | null> {
    const { rows } = await this.db.query<TemplateRow>(
      `UPDATE budget_templates SET name = $3, description = $4, project_type = $5, tax_scheme = $6,
         percentages = $7::jsonb, chapters = $8::jsonb
       WHERE id = $1 AND tenant_id = $2 RETURNING ${COLUMNS}`,
      [
        id,
        tenantId,
        input.name,
        input.description,
        input.projectType,
        input.taxScheme,
        JSON.stringify(input.percentages),
        JSON.stringify(input.chapters),
      ],
    );
    return rows[0] ? toTemplate(rows[0]) : null;
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    const result = await this.db.query('DELETE FROM budget_templates WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
    return (result.rowCount ?? 0) > 0;
  }
}
