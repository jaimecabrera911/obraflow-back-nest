export const AUTO_CLOSE_HOURS = 14;
const SKEW_MS = 5 * 60_000;
const MAX_OFFLINE_MS = 48 * 3_600_000;

/**
 * Hora efectiva de una marca. Una marca hecha sin conexión llega con la hora del dispositivo: se respeta
 * si es razonable (hasta 48 h atrás y 5 min a futuro); si no, se usa la del servidor. Marca `clock_skew`
 * cuando difieren más de 5 min.
 */
export function resolveMarkTime(deviceAt: string | undefined, now: Date): { at: Date; flags: string[] } {
  if (!deviceAt) return { at: now, flags: [] };
  const device = new Date(deviceAt);
  const diff = now.getTime() - device.getTime();
  if (Number.isNaN(device.getTime()) || diff > MAX_OFFLINE_MS || diff < -SKEW_MS) return { at: now, flags: ['clock_skew'] };
  return { at: device, flags: Math.abs(diff) > SKEW_MS ? ['clock_skew'] : [] };
}

export function gpsFlags(lat: number | undefined, lng: number | undefined, kind: 'in' | 'out'): string[] {
  return lat === undefined || lng === undefined ? [`no_gps_${kind}`] : [];
}

/** Horas pagables de un turno cerrado (nunca negativas). */
export function workedHours(clockIn: Date, clockOut: Date, breakMinutes: number): number {
  const minutes = (clockOut.getTime() - clockIn.getTime()) / 60_000 - breakMinutes;
  return Math.max(0, Math.round((minutes / 60) * 100) / 100);
}

export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value as string | number);
  // Neutraliza fórmulas al abrir en Excel.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const MAX_PHOTO_BYTES = 1024 * 1024;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const photoMime = (ext: string) => Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
export const photoExt = (mime: string) => EXT[mime];
