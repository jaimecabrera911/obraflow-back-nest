import { Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { StoredFileRow } from '../storage/file-store.service.js';
import { FileStore } from '../storage/file-store.service.js';
import { Injectable } from '@nestjs/common';
import { isoUtc } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  DailyLogResponse,
  DailyLogRow,
  NormalizedDailyLogInput,
  PhotoFile,
  PhotoResponse,
} from './dailylogs.types.js';

const DAILY_LOG_SELECT = `
		SELECT id, project_id, to_char(log_date, 'YYYY-MM-DD'), weather,
		       officials_count, helpers_count, downtime_hours, downtime_reason,
		       notes, visible_to_client, author_name, author_role, created_at
		FROM project_daily_logs
	`;

const DAILY_LOG_RETURNING = `
		RETURNING id, project_id, to_char(log_date, 'YYYY-MM-DD'), weather,
		          officials_count, helpers_count, downtime_hours, downtime_reason,
		          notes, visible_to_client, author_name, author_role, created_at
	`;

interface PhotoRow {
  id: string;
  log_id: string;
  caption: string;
  created_at: string;
}

/** Equivale a scanDailyLog de Go: total = oficiales + ayudantes, fotos vacías, timestamp en UTC. */
function toDailyLog(row: DailyLogRow): DailyLogResponse {
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.log_date,
    weather: row.weather,
    officialsCount: row.officials_count,
    helpersCount: row.helpers_count,
    totalWorkers: row.officials_count + row.helpers_count,
    downtimeHours: row.downtime_hours,
    downtimeReason: row.downtime_reason,
    notes: row.notes,
    visibleToClient: row.visible_to_client,
    authorName: row.author_name,
    authorRole: row.author_role,
    photos: [],
    createdAt: isoUtc(row.created_at),
  };
}

@Injectable()
export class DailyLogsRepository {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly files?: FileStore,
  ) {}

  async projectExists(tenantId: string, projectId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `
			SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND tenant_id = $2)
		`,
      [projectId, tenantId],
    );
    return rows[0]?.exists === true;
  }

  async logExists(
    tenantId: string,
    projectId: string,
    logId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      `
			SELECT EXISTS (
				SELECT 1 FROM project_daily_logs
				WHERE id = $1 AND project_id = $2 AND tenant_id = $3
			)
		`,
      [logId, projectId, tenantId],
    );
    return rows[0]?.exists === true;
  }

  async list(tenantId: string, projectId: string): Promise<DailyLogResponse[]> {
    const { rows } = await this.db.query<DailyLogRow>(
      `${DAILY_LOG_SELECT}
			WHERE tenant_id = $1 AND project_id = $2
			ORDER BY log_date DESC, created_at DESC
		`,
      [tenantId, projectId],
    );
    const logs = rows.map(toDailyLog);
    await this.loadPhotos(tenantId, projectId, logs, false);
    return logs;
  }

  async listPublic(projectId: string): Promise<DailyLogResponse[]> {
    const { rows } = await this.db.query<DailyLogRow>(
      `${DAILY_LOG_SELECT}
			WHERE project_id = $1 AND visible_to_client = true
			ORDER BY log_date DESC, created_at DESC
		`,
      [projectId],
    );
    const logs = rows.map(toDailyLog);
    await this.loadPhotos('', projectId, logs, true);
    return logs;
  }

  /**
   * Carga las fotos de las entradas. La vista pública no filtra por tenant, igual que el Go.
   * Las fotos de entradas que no están en la lista se descartan.
   */
  private async loadPhotos(
    tenantId: string,
    projectId: string,
    logs: DailyLogResponse[],
    isPublic: boolean,
  ): Promise<void> {
    if (logs.length === 0) return;

    const { rows } = isPublic
      ? await this.db.query<PhotoRow>(
          `
				SELECT id, log_id, caption, created_at
				FROM project_daily_log_photos
				WHERE project_id = $1
				ORDER BY created_at ASC
			`,
          [projectId],
        )
      : await this.db.query<PhotoRow>(
          `
				SELECT id, log_id, caption, created_at
				FROM project_daily_log_photos
				WHERE tenant_id = $1 AND project_id = $2
				ORDER BY created_at ASC
			`,
          [tenantId, projectId],
        );

    const byLog = new Map<string, DailyLogResponse>();
    for (const log of logs) byLog.set(log.id, log);

    const prefix = isPublic
      ? `/public/projects/${projectId}`
      : `/crm/projects/${projectId}`;
    for (const row of rows) {
      const log = byLog.get(row.log_id);
      if (!log) continue;
      const photo: PhotoResponse = {
        id: row.id,
        logId: row.log_id,
        url: `${prefix}/daily-logs/${row.log_id}/photos/${row.id}/file`,
        caption: row.caption,
        createdAt: isoUtc(row.created_at),
      };
      log.photos.push(photo);
    }
  }

  async create(
    tenantId: string,
    projectId: string,
    userId: string,
    input: NormalizedDailyLogInput,
  ): Promise<DailyLogResponse> {
    const { rows } = await this.db.query<DailyLogRow>(
      `
			INSERT INTO project_daily_logs (
				tenant_id, project_id, log_date, weather,
				officials_count, helpers_count, downtime_hours, downtime_reason,
				notes, visible_to_client, author_name, author_role,
				created_by, created_at, updated_at
			) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now(), now())
			${DAILY_LOG_RETURNING}
		`,
      [
        tenantId,
        projectId,
        input.date,
        input.weather,
        input.officialsCount,
        input.helpersCount,
        input.downtimeHours,
        input.downtimeReason,
        input.notes,
        input.visibleToClient === true,
        input.authorName,
        input.authorRole,
        userId,
      ],
    );
    return toDailyLog(rows[0] as DailyLogRow);
  }

  async update(
    tenantId: string,
    projectId: string,
    logId: string,
    input: NormalizedDailyLogInput,
  ): Promise<DailyLogResponse | null> {
    const { rows } = await this.db.query<DailyLogRow>(
      `
			UPDATE project_daily_logs
			SET log_date = $4::date, weather = $5,
			    officials_count = $6, helpers_count = $7,
			    downtime_hours = $8, downtime_reason = $9,
			    notes = $10, visible_to_client = $11, updated_at = now()
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
			${DAILY_LOG_RETURNING}
		`,
      [
        logId,
        projectId,
        tenantId,
        input.date,
        input.weather,
        input.officialsCount,
        input.helpersCount,
        input.downtimeHours,
        input.downtimeReason,
        input.notes,
        input.visibleToClient === true,
      ],
    );
    const row = rows[0];
    return row ? toDailyLog(row) : null;
  }

  async delete(
    tenantId: string,
    projectId: string,
    logId: string,
  ): Promise<boolean> {
    const result = await this.db.query(
      `
			DELETE FROM project_daily_logs
			WHERE id = $1 AND project_id = $2 AND tenant_id = $3
		`,
      [logId, projectId, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async createPhoto(
    tenantId: string,
    projectId: string,
    logId: string,
    caption: string,
    contentType: string,
    data: Buffer,
  ): Promise<PhotoResponse> {
    const key = this.files ? `${tenantId}/daily-logs/${projectId}/${randomUUID()}` : null;
    if (key) await this.files?.save(key, data, contentType);
    const row = (
      await this.db.query<PhotoRow>(
        `
			INSERT INTO project_daily_log_photos (
				tenant_id, project_id, log_id, caption, content_type, file_size, image_data, storage_key, created_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
			RETURNING id, log_id, caption, created_at
		`,
        [tenantId, projectId, logId, caption, contentType, data.length, key ? null : data, key],
      )
    ).rows[0] as PhotoRow;
    return {
      id: row.id,
      logId: row.log_id,
      url: `/crm/projects/${projectId}/daily-logs/${logId}/photos/${row.id}/file`,
      caption: row.caption,
      createdAt: isoUtc(row.created_at),
    };
  }

  async findPhotoFile(
    tenantId: string,
    projectId: string,
    logId: string,
    photoId: string,
  ): Promise<PhotoFile | null> {
    const row = (
      await this.db.query<StoredFileRow>(
        `
			SELECT content_type, image_data, storage_key
			FROM project_daily_log_photos
			WHERE id = $1 AND log_id = $2 AND project_id = $3 AND tenant_id = $4
		`,
        [photoId, logId, projectId, tenantId],
      )
    ).rows[0];
    return this.resolveFile(row);
  }

  async findPublicPhotoFile(
    projectId: string,
    logId: string,
    photoId: string,
  ): Promise<PhotoFile | null> {
    const row = (
      await this.db.query<StoredFileRow>(
        `
			SELECT p.content_type, p.image_data, p.storage_key
			FROM project_daily_log_photos p
			JOIN project_daily_logs l ON l.id = p.log_id
			WHERE p.id = $1 AND p.log_id = $2 AND p.project_id = $3
			  AND l.visible_to_client = true
		`,
        [photoId, logId, projectId],
      )
    ).rows[0];
    return this.resolveFile(row);
  }

  private resolveFile(row: StoredFileRow | undefined): Promise<PhotoFile | null> | PhotoFile | null {
    if (this.files) return this.files.resolve(row);
    return row?.image_data ? { contentType: row.content_type, data: row.image_data } : null;
  }
}
