import { Injectable, Logger } from '@nestjs/common';
import { FileStore } from '../storage/file-store.service.js';
import { sniffLogoMime } from '../tenants/tenant-profile.schemas.js';
import { assertCanRegister, assertNotLiquidated } from '../projects/project-open.js';
import { ApiError } from '../common/http/api-error.js';
import type { AuthContext } from '../security/auth-context.js';
import { csvCell, gpsFlags, MAX_PHOTO_BYTES, photoExt, photoMime, resolveMarkTime, workedHours } from './timeclock.logic.js';
import { TimeclockRepository, type EntryFilter, type EntryRow } from './timeclock.repository.js';

export interface MarkInput {
  lat?: number;
  lng?: number;
  deviceAt?: string;
  photoBase64?: string;
}

/** Vista de un turno. El costo solo se incluye con timeclock.costs.view (RN-001). */
function toEntry(r: EntryRow, withCost: boolean) {
  const hours = r.clock_out_at ? workedHours(r.clock_in_at, r.clock_out_at, r.break_minutes) : null;
  return {
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    userId: r.user_id,
    userName: r.user_name,
    clockInAt: r.clock_in_at.toISOString(),
    clockOutAt: r.clock_out_at?.toISOString() ?? null,
    breakMinutes: r.break_minutes,
    note: r.note,
    status: r.status,
    flags: r.flags,
    hasPhotoIn: Boolean(r.in_photo_key),
    hasPhotoOut: Boolean(r.out_photo_key),
    inLocation: r.in_lat === null || r.in_lng === null ? null : { lat: r.in_lat, lng: r.in_lng },
    outLocation: r.out_lat === null || r.out_lng === null ? null : { lat: r.out_lat, lng: r.out_lng },
    hours,
    ...(withCost
      ? { hourlyCost: r.hourly_cost_snapshot === null ? null : Number(r.hourly_cost_snapshot), cost: hours === null ? null : Math.round(hours * Number(r.hourly_cost_snapshot ?? 0) * 100) / 100 }
      : {}),
  };
}

@Injectable()
export class TimeclockService {
  private readonly log = new Logger(TimeclockService.name);

  constructor(
    private readonly repo: TimeclockRepository,
    private readonly files: FileStore,
  ) {}

  /** Valida y guarda la foto de evidencia. Nunca bloquea la marca: si falla, queda el aviso photo_failed. */
  private async savePhoto(auth: AuthContext, id: string, kind: 'in' | 'out', base64?: string): Promise<void> {
    if (!base64) return;
    const data = Buffer.from(base64.replace(/^data:[^,]+,/, ''), 'base64');
    const mime = sniffLogoMime(data);
    try {
      if (!mime || data.length > MAX_PHOTO_BYTES) throw new Error('foto inválida');
      const key = `timeclock/${auth.tenantId}/${id}/${kind}.${photoExt(mime)}`;
      await this.files.save(key, data, mime);
      await this.repo.setPhoto(auth.tenantId, id, kind, key);
    } catch (err) {
      this.log.warn(`foto de ${kind} no guardada: ${(err as Error).message}`);
      await this.repo.setPhoto(auth.tenantId, id, kind, null);
    }
  }

  async photo(auth: AuthContext, id: string, kind: 'in' | 'out') {
    const row = await this.loadScoped(auth, id);
    const key = kind === 'in' ? row.in_photo_key : row.out_photo_key;
    const file = await this.files.resolve(key ? { content_type: photoMime(key.split('.').pop() ?? ''), image_data: null, storage_key: key } : undefined);
    if (!file) throw new ApiError(404, 'NOT_FOUND', 'El registro no tiene foto');
    return file;
  }


  async clockIn(auth: AuthContext, projectId: string, m: MarkInput) {
    await this.repo.closeExpired(auth.tenantId);
    if (!(await this.repo.canWorkOn(auth.tenantId, projectId, auth.userId, auth.hasPermission('projects.view_all'))))
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    const status = await this.repo.findProjectStatus(auth.tenantId, projectId);
    assertCanRegister(status, 'clockin', auth.hasPermission('projects.manage'));
    const { at, flags } = resolveMarkTime(m.deviceAt, new Date());
    const id = await this.repo.clockIn({
      tenantId: auth.tenantId,
      projectId,
      userId: auth.userId,
      at,
      lat: m.lat,
      lng: m.lng,
      flags: [...flags, ...gpsFlags(m.lat, m.lng, 'in')],
    });
    if (!id) throw new ApiError(409, 'CONFLICT', 'Ya tienes un turno abierto; marca la salida primero');
    await this.savePhoto(auth, id, 'in', m.photoBase64);
    return toEntry((await this.repo.findOne(auth.tenantId, id))!, false);
  }

  async clockOut(auth: AuthContext, m: MarkInput) {
    const { at, flags } = resolveMarkTime(m.deviceAt, new Date());
    const res = await this.repo.clockOut({
      tenantId: auth.tenantId,
      userId: auth.userId,
      at,
      lat: m.lat,
      lng: m.lng,
      flags: [...flags, ...gpsFlags(m.lat, m.lng, 'out')],
    });
    if (res === 'no_open') {
      await this.repo.closeExpired(auth.tenantId);
      throw new ApiError(409, 'CONFLICT', 'No tienes un turno abierto');
    }
    if (res === 'liquidated') assertNotLiquidated(res);
    if (res === 'before_start') throw new ApiError(409, 'CONFLICT', 'La salida no puede ser anterior a la entrada');
    const { id } = res as { id: string };
    await this.savePhoto(auth, id, 'out', m.photoBase64);
    return toEntry((await this.repo.findOne(auth.tenantId, id))!, false);
  }

  async open(auth: AuthContext) {
    await this.repo.closeExpired(auth.tenantId);
    const [row] = (await this.repo.list({ tenantId: auth.tenantId, userId: auth.userId }, true, auth.userId)).filter(
      (e) => e.clock_out_at === null,
    );
    return { entry: row ? toEntry(row, false) : null };
  }

  async mine(auth: AuthContext, f: Pick<EntryFilter, 'from' | 'to'>) {
    await this.repo.closeExpired(auth.tenantId);
    const rows = await this.repo.list({ tenantId: auth.tenantId, userId: auth.userId, ...f }, true, auth.userId);
    return { items: rows.map((r) => toEntry(r, false)) };
  }

  async byProject(auth: AuthContext, projectId: string, f: Pick<EntryFilter, 'status' | 'from' | 'to' | 'userId'>) {
    await this.repo.closeExpired(auth.tenantId);
    const rows = await this.repo.list(
      { tenantId: auth.tenantId, projectId, ...f },
      auth.hasPermission('projects.view_all'),
      auth.userId,
    );
    const withCost = auth.hasPermission('timeclock.costs.view');
    return { items: rows.map((r) => toEntry(r, withCost)) };
  }

  /** El turno debe pertenecer a una obra a la que el revisor tiene acceso (404 si no, sin revelarlo). */
  private async loadScoped(auth: AuthContext, id: string): Promise<EntryRow> {
    const row = await this.repo.findOne(auth.tenantId, id);
    if (
      !row ||
      !(await this.repo.canWorkOn(auth.tenantId, row.project_id, auth.userId, auth.hasPermission('projects.view_all')))
    )
      throw new ApiError(404, 'NOT_FOUND', 'El registro de horas no existe');
    return row;
  }

  async adjust(
    auth: AuthContext,
    id: string,
    p: { clockInAt?: Date; clockOutAt?: Date; breakMinutes?: number; note?: string },
  ) {
    const row = await this.loadScoped(auth, id);
    assertNotLiquidated(await this.repo.findProjectStatus(auth.tenantId, row.project_id));
    if (!row.clock_out_at) throw new ApiError(409, 'CONFLICT', 'El turno sigue abierto');
    if (!(await this.repo.adjust(auth.tenantId, id, auth.userId, p)))
      throw new ApiError(400, 'VALIDATION_ERROR', 'La salida debe ser posterior a la entrada');
    return toEntry((await this.repo.findOne(auth.tenantId, id))!, auth.hasPermission('timeclock.costs.view'));
  }

  async approve(auth: AuthContext, id: string) {
    const row = await this.loadScoped(auth, id);
    assertNotLiquidated(await this.repo.findProjectStatus(auth.tenantId, row.project_id));
    if (!row.clock_out_at) throw new ApiError(409, 'CONFLICT', 'El turno sigue abierto');
    await this.repo.approve(auth.tenantId, id, auth.userId);
    return toEntry((await this.repo.findOne(auth.tenantId, id))!, auth.hasPermission('timeclock.costs.view'));
  }

  async csv(auth: AuthContext, projectId: string, f: Pick<EntryFilter, 'from' | 'to'>): Promise<string> {
    const { items } = await this.byProject(auth, projectId, f);
    const withCost = auth.hasPermission('timeclock.costs.view');
    const header = ['Persona', 'Entrada', 'Salida', 'Descanso (min)', 'Horas', 'Estado', ...(withCost ? ['Costo/hora', 'Costo'] : [])];
    const lines = items.map((e) =>
      [e.userName, e.clockInAt, e.clockOutAt, e.breakMinutes, e.hours, e.status, ...(withCost ? [e.hourlyCost, e.cost] : [])]
        .map(csvCell)
        .join(','),
    );
    return `\uFEFF${[header.map(csvCell).join(','), ...lines].join('\n')}\n`;
  }

  async cost(auth: AuthContext, projectId: string) {
    if (!(await this.repo.canWorkOn(auth.tenantId, projectId, auth.userId, auth.hasPermission('projects.view_all'))))
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    const people = await this.repo.costSummary(auth.tenantId, projectId);
    return {
      people,
      totalHours: Math.round(people.reduce((n, p) => n + p.hours, 0) * 100) / 100,
      totalCost: Math.round(people.reduce((n, p) => n + p.cost, 0) * 100) / 100,
    };
  }

  async rates(auth: AuthContext) {
    return { items: await this.repo.listRates(auth.tenantId) };
  }

  async setRate(auth: AuthContext, userId: string, hourlyCost: number | null) {
    if (!(await this.repo.setRate(auth.tenantId, userId, hourlyCost)))
      throw new ApiError(404, 'NOT_FOUND', 'El miembro no existe');
    return { userId, hourlyCost };
  }
}
