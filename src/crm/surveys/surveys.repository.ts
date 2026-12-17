import { Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { StoredFileRow } from '../../storage/file-store.service.js';
import { FileStore } from '../../storage/file-store.service.js';
import { Injectable } from '@nestjs/common';
import { isoUtc } from '../../common/http/helpers.js';
import { DatabaseService } from '../../database/database.service.js';
import type {
  SurveyPhotoFile,
  SurveyPhotoInput,
  SurveyPhotoResponse,
  TechnicalSurveyResponse,
  UpsertSurveyInput,
} from './surveys.types.js';

interface PhotoRow {
  id: string;
  deal_id: string;
  area: string;
  caption: string | null;
  content_type: string;
  file_size: number;
  created_at: string;
}

function mapPhoto(row: PhotoRow): SurveyPhotoResponse {
  return {
    id: row.id,
    dealId: row.deal_id,
    area: row.area,
    caption: row.caption,
    contentType: row.content_type,
    fileSize: row.file_size,
    createdAt: isoUtc(row.created_at),
  };
}

/** SQL de crm_deal_surveys y crm_deal_survey_photos. Mismas consultas que PGSurveysRepository de Go. */
@Injectable()
export class SurveysRepository {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly files?: FileStore,
  ) {}

  async dealExistsForTenant(
    dealId: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM crm_deals WHERE id = $1 AND tenant_id = $2)',
      [dealId, tenantId],
    );
    return rows[0].exists;
  }

  /** null si el trato no existe en el tenant. */
  async getSurvey(
    dealId: string,
    tenantId: string,
  ): Promise<TechnicalSurveyResponse | null> {
    if (!(await this.dealExistsForTenant(dealId, tenantId))) return null;

    const survey = await this.db.query<{
      visit_date: string | null;
      notes: string | null;
      updated_at: string;
    }>(
      `SELECT to_char(visit_date, 'YYYY-MM-DD') AS visit_date, notes, updated_at
			FROM crm_deal_surveys
			WHERE deal_id = $1 AND tenant_id = $2`,
      [dealId, tenantId],
    );
    const row = survey.rows[0];

    const photos = await this.db.query<PhotoRow>(
      `SELECT id, deal_id, area, caption, content_type, file_size, created_at
			FROM crm_deal_survey_photos
			WHERE deal_id = $1 AND tenant_id = $2
			ORDER BY created_at ASC`,
      [dealId, tenantId],
    );

    return {
      dealId,
      visitDate: row?.visit_date ?? null,
      notes: row?.notes ?? null,
      photos: photos.rows.map(mapPhoto),
      updatedAt: row ? isoUtc(row.updated_at) : null,
    };
  }

  /**
   * Upsert del levantamiento y, si procede, paso de "prospecting" a "site_visit", en una
   * transacción con FOR UPDATE sobre el trato. null si el trato no existe (no hay escritura).
   */
  async upsertSurvey(
    dealId: string,
    tenantId: string,
    userId: string,
    input: UpsertSurveyInput,
  ): Promise<TechnicalSurveyResponse | null> {
    const found = await this.db.transaction(async (tx) => {
      const deal = await tx.query<{ stage: string }>(
        'SELECT stage FROM crm_deals WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
        [dealId, tenantId],
      );
      if (deal.rows.length === 0) return false;
      const currentStage = deal.rows[0].stage;

      const current = await tx.query<{
        visit_date: string | null;
        notes: string | null;
      }>(
        `SELECT to_char(visit_date, 'YYYY-MM-DD') AS visit_date, notes
			FROM crm_deal_surveys
			WHERE deal_id = $1 AND tenant_id = $2
			FOR UPDATE`,
        [dealId, tenantId],
      );
      const cur = current.rows[0];

      const nextVisitDate =
        input.visitDate !== undefined
          ? input.visitDate
          : (cur?.visit_date ?? null);
      const nextNotes =
        input.notes !== undefined ? input.notes : (cur?.notes ?? null);

      const now = new Date();
      await tx.query(
        `INSERT INTO crm_deal_surveys (tenant_id, deal_id, visit_date, notes, updated_by, created_at, updated_at)
			VALUES ($1, $2, $3::date, $4, $5, $6, $6)
			ON CONFLICT (deal_id) DO UPDATE
			SET visit_date = EXCLUDED.visit_date,
			    notes = EXCLUDED.notes,
			    updated_by = EXCLUDED.updated_by,
			    updated_at = EXCLUDED.updated_at`,
        [tenantId, dealId, nextVisitDate, nextNotes, userId, now],
      );

      if (input.moveToSiteVisit && currentStage === 'prospecting') {
        await tx.query(
          `UPDATE crm_deals SET stage = 'site_visit', updated_at = $1
			WHERE id = $2 AND tenant_id = $3`,
          [now, dealId, tenantId],
        );
      }
      return true;
    });

    if (!found) return null;
    return this.getSurvey(dealId, tenantId);
  }

  async createPhoto(
    dealId: string,
    tenantId: string,
    userId: string,
    input: SurveyPhotoInput,
  ): Promise<SurveyPhotoResponse> {
    const key = this.files ? `${tenantId}/surveys/${dealId}/${randomUUID()}` : null;
    if (key) await this.files?.save(key, input.data, input.contentType);
    const { rows } = await this.db.query<PhotoRow>(
      `INSERT INTO crm_deal_survey_photos (tenant_id, deal_id, area, caption, content_type, file_size, image_data, storage_key, created_by, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
			RETURNING id, deal_id, area, caption, content_type, file_size, created_at`,
      [
        tenantId,
        dealId,
        input.area,
        input.caption,
        input.contentType,
        input.data.length,
        key ? null : input.data,
        key,
        userId,
        new Date(),
      ],
    );
    return mapPhoto(rows[0]);
  }

  async findPhotoFile(
    dealId: string,
    photoId: string,
    tenantId: string,
  ): Promise<SurveyPhotoFile | null> {
    const { rows } = await this.db.query<StoredFileRow>(
      `SELECT content_type, image_data, storage_key
			FROM crm_deal_survey_photos
			WHERE id = $1 AND deal_id = $2 AND tenant_id = $3`,
      [photoId, dealId, tenantId],
    );
    return this.files ? this.files.resolve(rows[0]) : rows[0] && rows[0].image_data ? { contentType: rows[0].content_type, data: rows[0].image_data } : null;
  }

  async deletePhoto(
    dealId: string,
    photoId: string,
    tenantId: string,
  ): Promise<boolean> {
    const result = await this.db.query<{ storage_key: string | null }>(
      `DELETE FROM crm_deal_survey_photos
			WHERE id = $1 AND deal_id = $2 AND tenant_id = $3
			RETURNING storage_key`,
      [photoId, dealId, tenantId],
    );
    await this.files?.remove(result.rows?.[0]?.storage_key);
    return (result.rowCount ?? 0) > 0;
  }
}
