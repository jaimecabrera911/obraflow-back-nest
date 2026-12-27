import { describe, expect, it, vi } from 'vitest';
import { ScheduleController } from './schedule.controller.js';
import { statusForProgress } from './schedule.validation.js';

const auth = (...permissions: string[]) => ({ tenantId: 't1', hasPermission: (p: string) => permissions.includes(p) }) as never;

describe('avance del cronograma', () => {
  it('el estado sigue al avance y respeta delayed por debajo de 100', () => {
    expect(statusForProgress(0, 'in_progress')).toBe('pending');
    expect(statusForProgress(50, 'pending')).toBe('in_progress');
    expect(statusForProgress(100, 'delayed')).toBe('completed');
    expect(statusForProgress(50, 'delayed')).toBe('delayed');
  });

  it('con solo schedule.progress únicamente pasa el avance', () => {
    const service = { update: vi.fn() };
    const controller = new ScheduleController(service as never);
    void controller.update(auth('schedule.progress'), 'p', 'k', { progressPct: 40, status: 'completed' });
    expect(service.update).toHaveBeenCalledWith('t1', 'p', 'k', { progressPct: 40 });
    expect(() => controller.update(auth('schedule.progress'), 'p', 'k', { title: 'x', progressPct: 1 })).toThrow();
    expect(() => controller.update(auth('schedule.progress'), 'p', 'k', { status: 'completed' })).toThrow();
  });
});
