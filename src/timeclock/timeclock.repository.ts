import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { isUniqueViolation } from '../common/http/helpers.js';
import { AUTO_CLOSE_HOURS } from './timeclock.logic.js';

export interface EntryRow {
  id: string;
  project_id: string;
  project_name: string;
  user_id: string;
  user_name: string;
  clock_in_at: Date;
  clock_out_at: Date | null;
  break_minutes: number;
  note: string | null;
  status: string;
  flags: string[];
  hourly_cost_snapshot: string | null;
  in_photo_key: string | null;
  out_photo_key: string | null;
  in_lat: number | null;
  in_lng: number | null;
  out_lat: number | null;
  out_lng: number | null;
}

/** El driver devuelve timestamptz como texto: se normaliza a Date. */
const toDate = (v: Date | string | null): Date | null => (v === null ? null : new Date(v));
const fixDates = (r: EntryRow): EntryRow => ({
  ...r,
  clock_in_at: toDate(r.clock_in_at) as Date,
  clock_out_at: toDate(r.clock_out_at),
});

const ENTRY_SELECT = `
  SELECT e.id, e.project_id, p.name AS project_name, e.user_id, u.name AS user_name, e.clock_in_at, e.clock_out_at,
         e.break_minutes, e.note, e.status, e.flags, e.hourly_cost_snapshot, e.in_photo_key, e.out_photo_key,
         e.in_lat, e.in_lng, e.out_lat, e.out_lng
  FROM time_entries e
  JOIN projects p ON p.id = e.project_id
  JOIN users u ON u.id = e.user_id`;

export interface EntryFilter {
  tenantId: string;
  projectId?: string;
  userId?: string;
  status?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class TimeclockRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Cierra turnos que superan el tope (sin tarea programada: se barre al consultar o marcar). */
  async closeExpired(tenantId?: string): Promise<void> {
    await this.db.query(
      `UPDATE time_entries
       SET clock_out_at = clock_in_at + make_interval(hours => $2), server_out_at = now(),
           status = 'pending', flags = array_append(flags, 'auto_closed')
       WHERE ($1::uuid IS NULL OR tenant_id = $1) AND clock_out_at IS NULL
         AND clock_in_at < now() - make_interval(hours => $2)`,
      [tenantId ?? null, AUTO_CLOSE_HOURS],
    );
  }

  async findProjectStatus(tenantId: string, projectId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ status: string }>('SELECT status FROM projects WHERE id = $1 AND tenant_id = $2', [
      projectId,
      tenantId,
    ]);
    return rows[0]?.status ?? null;
  }

  async canWorkOn(tenantId: string, projectId: string, userId: string, viewAll: boolean): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `SELECT 1 FROM projects p WHERE p.id = $2 AND p.tenant_id = $1
         AND ($4::boolean OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $3))`,
      [tenantId, projectId, userId, viewAll],
    );
    return (rowCount ?? 0) > 0;
  }

  /** Devuelve null si ya hay un turno abierto. */
  async clockIn(a: {
    tenantId: string;
    projectId: string;
    userId: string;
    at: Date;
    lat?: number;
    lng?: number;
    flags: string[];
  }): Promise<string | null> {
    try {
      const { rows } = await this.db.query<{ id: string }>(
        `INSERT INTO time_entries (tenant_id, project_id, user_id, clock_in_at, in_lat, in_lng, flags, hourly_cost_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
           (SELECT hourly_cost FROM memberships WHERE tenant_id = $1 AND user_id = $3))
         RETURNING id`,
        [a.tenantId, a.projectId, a.userId, a.at, a.lat ?? null, a.lng ?? null, a.flags],
      );
      return rows[0].id;
    } catch (err) {
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  }

  /** Cierra el turno abierto del usuario. */
  async clockOut(a: {
    tenantId: string;
    userId: string;
    at: Date;
    lat?: number;
    lng?: number;
    flags: string[];
  }): Promise<{ id: string } | 'no_open' | 'before_start' | 'liquidated'> {
    const { rows } = await this.db.query<{ id: string; clock_in_at: Date; project_status: string }>(
      `SELECT id, clock_in_at,
         (SELECT p.status FROM projects p WHERE p.id = time_entries.project_id AND p.tenant_id = time_entries.tenant_id) AS project_status
       FROM time_entries WHERE tenant_id = $1 AND user_id = $2 AND clock_out_at IS NULL`,
      [a.tenantId, a.userId],
    );
    if (!rows[0]) return 'no_open';
    if (rows[0].project_status === 'liquidated') return 'liquidated';
    if (a.at <= new Date(rows[0].clock_in_at)) return 'before_start';
    await this.db.query(
      `UPDATE time_entries SET clock_out_at = $3, server_out_at = now(), out_lat = $4, out_lng = $5, status = 'pending',
         flags = flags || $6::text[]
       WHERE id = $1 AND tenant_id = $2`,
      [rows[0].id, a.tenantId, a.at, a.lat ?? null, a.lng ?? null, a.flags],
    );
    return { id: rows[0].id };
  }

  /** Guarda la clave de la foto; si falla el almacenamiento se llama con null y queda un aviso. */
  async setPhoto(tenantId: string, id: string, kind: 'in' | 'out', key: string | null): Promise<void> {
    const col = kind === 'in' ? 'in_photo_key' : 'out_photo_key';
    await this.db.query(
      `UPDATE time_entries SET ${col} = $3, flags = CASE WHEN $3::text IS NULL THEN array_append(flags, 'photo_failed') ELSE flags END
       WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId, key],
    );
  }

  async list(f: EntryFilter, viewAllProjects: boolean, requesterId: string): Promise<EntryRow[]> {
    const { rows } = await this.db.query<EntryRow>(
      `${ENTRY_SELECT}
       WHERE e.tenant_id = $1
         AND ($2::uuid IS NULL OR e.project_id = $2) AND ($3::uuid IS NULL OR e.user_id = $3)
         AND ($4::text IS NULL OR e.status = $4)
         AND ($5::timestamptz IS NULL OR e.clock_in_at >= $5) AND ($6::timestamptz IS NULL OR e.clock_in_at < $6)
         AND ($7::boolean OR e.project_id IN (SELECT project_id FROM project_members WHERE user_id = $8))
       ORDER BY e.clock_in_at DESC LIMIT 500`,
      [
        f.tenantId,
        f.projectId ?? null,
        f.userId ?? null,
        f.status ?? null,
        f.from ?? null,
        f.to ?? null,
        viewAllProjects,
        requesterId,
      ],
    );
    return rows.map(fixDates);
  }

  async findOne(tenantId: string, id: string): Promise<EntryRow | undefined> {
    const { rows } = await this.db.query<EntryRow>(`${ENTRY_SELECT} WHERE e.tenant_id = $1 AND e.id = $2`, [
      tenantId,
      id,
    ]);
    return rows[0] ? fixDates(rows[0]) : undefined;
  }

  async adjust(
    tenantId: string,
    id: string,
    userId: string,
    p: { clockInAt?: Date; clockOutAt?: Date; breakMinutes?: number; note?: string },
  ): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE time_entries SET
         clock_in_at = COALESCE($3, clock_in_at), clock_out_at = COALESCE($4, clock_out_at),
         break_minutes = COALESCE($5, break_minutes), note = COALESCE($6, note),
         status = 'pending', approved_by = NULL, approved_at = NULL, adjusted_by = $7, adjusted_at = now(),
         flags = array_remove(array_remove(flags, 'auto_closed'), 'clock_skew')
       WHERE id = $1 AND tenant_id = $2 AND clock_out_at IS NOT NULL
         AND COALESCE($4, clock_out_at) > COALESCE($3, clock_in_at)`,
      [id, tenantId, p.clockInAt ?? null, p.clockOutAt ?? null, p.breakMinutes ?? null, p.note ?? null, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async approve(tenantId: string, id: string, userId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE time_entries SET status = 'approved', approved_by = $3, approved_at = now()
       WHERE id = $1 AND tenant_id = $2 AND clock_out_at IS NOT NULL`,
      [id, tenantId, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async listRates(tenantId: string) {
    const { rows } = await this.db.query<{ user_id: string; name: string; hourly_cost: string | null }>(
      `SELECT m.user_id, u.name, m.hourly_cost FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.tenant_id = $1 ORDER BY u.name`,
      [tenantId],
    );
    return rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      hourlyCost: r.hourly_cost === null ? null : Number(r.hourly_cost),
    }));
  }

  async setRate(tenantId: string, userId: string, hourlyCost: number | null): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'UPDATE memberships SET hourly_cost = $3 WHERE tenant_id = $1 AND user_id = $2',
      [tenantId, userId, hourlyCost],
    );
    return (rowCount ?? 0) > 0;
  }

  /** Horas y costo aprobados por persona. El costo usa la tarifa congelada en cada turno. */
  async costSummary(tenantId: string, projectId: string) {
    const { rows } = await this.db.query<{ user_id: string; name: string; hours: string; cost: string; without_rate: boolean }>(
      `SELECT e.user_id, u.name,
         SUM(GREATEST(0, EXTRACT(EPOCH FROM (e.clock_out_at - e.clock_in_at)) / 3600 - e.break_minutes / 60.0)) AS hours,
         SUM(GREATEST(0, EXTRACT(EPOCH FROM (e.clock_out_at - e.clock_in_at)) / 3600 - e.break_minutes / 60.0)
             * COALESCE(e.hourly_cost_snapshot, 0)) AS cost,
         bool_or(e.hourly_cost_snapshot IS NULL) AS without_rate
       FROM time_entries e JOIN users u ON u.id = e.user_id
       WHERE e.tenant_id = $1 AND e.project_id = $2 AND e.status = 'approved'
       GROUP BY e.user_id, u.name ORDER BY u.name`,
      [tenantId, projectId],
    );
    return rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      hours: Math.round(Number(r.hours) * 100) / 100,
      cost: Math.round(Number(r.cost) * 100) / 100,
      withoutRate: r.without_rate,
    }));
  }
}
