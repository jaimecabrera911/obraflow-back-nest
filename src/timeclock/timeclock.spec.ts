import { describe, expect, it } from 'vitest';
import { csvCell, gpsFlags, resolveMarkTime, workedHours } from './timeclock.logic.js';

const NOW = new Date('2026-12-17T15:00:00Z');

describe('resolveMarkTime', () => {
  it('sin hora de dispositivo usa la del servidor', () => {
    expect(resolveMarkTime(undefined, NOW)).toEqual({ at: NOW, flags: [] });
  });
  it('respeta una marca offline razonable y la señala como desvío', () => {
    const r = resolveMarkTime('2026-12-17T08:00:00Z', NOW);
    expect(r.at.toISOString()).toBe('2026-12-17T08:00:00.000Z');
    expect(r.flags).toEqual(['clock_skew']);
  });
  it('sin desvío si la diferencia es menor a 5 min', () => {
    expect(resolveMarkTime('2026-12-17T14:58:00Z', NOW).flags).toEqual([]);
  });
  it('descarta horas a futuro o de hace más de 48 h', () => {
    expect(resolveMarkTime('2026-12-18T15:00:00Z', NOW).at).toBe(NOW);
    expect(resolveMarkTime('2026-12-10T15:00:00Z', NOW).at).toBe(NOW);
    expect(resolveMarkTime('no-es-fecha', NOW).at).toBe(NOW);
  });
});

describe('workedHours / gpsFlags / csvCell', () => {
  it('descuenta el descanso y nunca es negativo', () => {
    expect(workedHours(new Date('2026-12-17T08:00:00Z'), new Date('2026-12-17T17:00:00Z'), 60)).toBe(8);
    expect(workedHours(new Date('2026-12-17T08:00:00Z'), new Date('2026-12-17T08:30:00Z'), 60)).toBe(0);
  });
  it('marca la ausencia de GPS', () => {
    expect(gpsFlags(undefined, 1, 'in')).toEqual(['no_gps_in']);
    expect(gpsFlags(4.6, -74, 'out')).toEqual([]);
  });
  it('escapa comillas y neutraliza fórmulas', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell('=SUMA(A1)')).toBe("'=SUMA(A1)");
  });
});
