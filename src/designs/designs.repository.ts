import { Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { StoredFileRow } from '../storage/file-store.service.js';
import { FileStore } from '../storage/file-store.service.js';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { escapeLike, isoUtc } from '../common/http/helpers.js';
import type { SaveDesignInput } from './designs.dto.js';

export interface DesignProject {
  id: string;
  leadId: string;
  dealId?: string;
  projectId?: string;
  projectName: string;
  clientName: string;
  clientPhone: string;
  clientAddress: string;
  activeVersionId: string;
  versions: unknown[];
  createdAt: string;
  updatedAt: string;
}

export interface DesignPhoto {
  id: string;
  designId: string;
  url: string;
  contentType: string;
  fileSize: number;
  createdAt: string;
}

export interface DesignPhotoFile {
  contentType: string;
  data: Buffer;
}

export interface DesignListQuery {
  dealId: string;
  projectId?: string;
  search: string;
}

interface DesignRow {
  id: string;
  lead_id: string;
  deal_id: string | null;
  project_id: string | null;
  project_name: string;
  client_name: string;
  client_phone: string;
  client_address: string;
  active_version_id: string;
  versions: unknown[] | null;
  created_at: string;
  updated_at: string;
}

interface PhotoRow {
  id: string;
  design_id: string;
  content_type: string;
  file_size: number;
  created_at: string;
}

/** Igual que selectCols del Go. `COALESCE` lleva alias `lead_id` para leerlo por nombre. */
const SELECT_COLS = `id, COALESCE(deal_id::text, lead_ref, '') AS lead_id, deal_id::text, project_id::text, project_name, client_name, client_phone, client_address, active_version_id, versions, created_at, updated_at`;

function toDesign(row: DesignRow): DesignProject {
  return {
    id: row.id,
    leadId: row.lead_id,
    ...(row.deal_id !== null ? { dealId: row.deal_id } : {}),
    ...(row.project_id !== null ? { projectId: row.project_id } : {}),
    projectName: row.project_name,
    clientName: row.client_name,
    clientPhone: row.client_phone,
    clientAddress: row.client_address,
    activeVersionId: row.active_version_id,
    versions: row.versions ?? [],
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

function toPhoto(row: PhotoRow, designId: string): DesignPhoto {
  return {
    id: row.id,
    designId: row.design_id ?? designId,
    url: `/designs/${designId}/photos/${row.id}/file`,
    contentType: row.content_type,
    fileSize: row.file_size,
    createdAt: isoUtc(row.created_at),
  };
}

@Injectable()
export class DesignsRepository {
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
    return rows[0]?.exists === true;
  }

  async designExistsForTenant(id: string, tenantId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM design_projects WHERE id = $1 AND tenant_id = $2)',
      [id, tenantId],
    );
    return rows[0]?.exists === true;
  }

  async projectExistsForTenant(
    projectId: string,
    tenantId: string,
  ): Promise<boolean> {
    const { rows } = await this.db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND tenant_id = $2)',
      [projectId, tenantId],
    );
    return rows[0]?.exists === true;
  }

  async list(
    tenantId: string,
    query: DesignListQuery,
  ): Promise<DesignProject[]> {
    const where = ['tenant_id = $1'];
    const args: unknown[] = [tenantId];
    if (query.dealId) {
      args.push(query.dealId);
      where.push(`deal_id = $${args.length}`);
    }
    if (query.projectId) {
      args.push(query.projectId);
      where.push(`project_id = $${args.length}`);
    }
    if (query.search) {
      args.push(`%${escapeLike(query.search)}%`);
      const p = `$${args.length}`;
      where.push(
        `(project_name ILIKE ${p} OR client_name ILIKE ${p} OR client_address ILIKE ${p})`,
      );
    }
    const { rows } = await this.db.query<DesignRow>(
      `SELECT ${SELECT_COLS} FROM design_projects WHERE ${where.join(' AND ')} ORDER BY updated_at DESC`,
      args,
    );
    return rows.map(toDesign);
  }

  async findById(id: string, tenantId: string): Promise<DesignProject | null> {
    const { rows } = await this.db.query<DesignRow>(
      `SELECT ${SELECT_COLS} FROM design_projects WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toDesign(rows[0]) : null;
  }

  async create(
    tenantId: string,
    userId: string,
    input: SaveDesignInput,
  ): Promise<DesignProject> {
    const { rows } = await this.db.query<DesignRow>(
      `
		INSERT INTO design_projects (id, tenant_id, deal_id, project_id, lead_ref, project_name, client_name, client_phone, client_address, active_version_id, versions, created_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $13)
		RETURNING ${SELECT_COLS}`,
      [
        input.id ?? randomUUID(),
        tenantId,
        input.dealId,
        input.projectId,
        input.leadRef || null,
        input.projectName,
        input.clientName,
        input.clientPhone,
        input.clientAddress,
        input.activeVersionId,
        JSON.stringify(input.versions),
        userId,
        new Date(),
      ],
    );
    return toDesign(rows[0]);
  }

  async update(
    id: string,
    tenantId: string,
    input: SaveDesignInput,
  ): Promise<DesignProject | null> {
    const { rows } = await this.db.query<DesignRow>(
      `
		UPDATE design_projects
		SET deal_id = COALESCE($1, deal_id),
		    project_id = COALESCE($2, project_id),
		    lead_ref = COALESCE($3, lead_ref),
		    project_name = $4,
		    client_name = $5,
		    client_phone = $6,
		    client_address = $7,
		    active_version_id = $8,
		    versions = $9::jsonb,
		    updated_at = $10
		WHERE id = $11 AND tenant_id = $12
		RETURNING ${SELECT_COLS}`,
      [
        input.dealId,
        input.projectId,
        input.leadRef || null,
        input.projectName,
        input.clientName,
        input.clientPhone,
        input.clientAddress,
        input.activeVersionId,
        JSON.stringify(input.versions),
        new Date(),
        id,
        tenantId,
      ],
    );
    return rows[0] ? toDesign(rows[0]) : null;
  }

  async delete(id: string, tenantId: string): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM design_projects WHERE id = $1 AND tenant_id = $2',
      [id, tenantId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async createPhoto(
    designId: string,
    tenantId: string,
    userId: string,
    contentType: string,
    data: Buffer,
  ): Promise<DesignPhoto> {
    const key = this.files ? `${tenantId}/designs/${designId}/${randomUUID()}` : null;
    if (key) await this.files?.save(key, data, contentType);
    const { rows } = await this.db.query<PhotoRow>(
      `
		INSERT INTO design_photos (tenant_id, design_id, content_type, file_size, image_data, storage_key, created_by, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, design_id, content_type, file_size, created_at`,
      [tenantId, designId, contentType, data.length, key ? null : data, key, userId, new Date()],
    );
    return toPhoto(rows[0], designId);
  }

  async findPhotoFile(
    designId: string,
    photoId: string,
    tenantId: string,
  ): Promise<DesignPhotoFile | null> {
    const { rows } = await this.db.query<StoredFileRow>(
      `
		SELECT content_type, image_data, storage_key
		FROM design_photos
		WHERE id = $1 AND design_id = $2 AND tenant_id = $3`,
      [photoId, designId, tenantId],
    );
    if (this.files) return this.files.resolve(rows[0]);
    return rows[0]?.image_data ? { contentType: rows[0].content_type, data: rows[0].image_data } : null;
  }

  async deletePhoto(
    designId: string,
    photoId: string,
    tenantId: string,
  ): Promise<boolean> {
    const result = await this.db.query<{ storage_key: string | null }>(
      `
		DELETE FROM design_photos
		WHERE id = $1 AND design_id = $2 AND tenant_id = $3
		RETURNING storage_key`,
      [photoId, designId, tenantId],
    );
    await this.files?.remove(result.rows?.[0]?.storage_key);
    return (result.rowCount ?? 0) > 0;
  }
}
