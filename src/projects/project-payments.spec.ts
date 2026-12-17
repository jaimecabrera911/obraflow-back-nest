import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../common/http/api-error.js';
import type { ProjectsRepository } from './projects.repository.js';
import { ProjectsService } from './projects.service.js';

function svc(repo: Partial<Record<keyof ProjectsRepository, unknown>>) {
  return new ProjectsService(repo as unknown as ProjectsRepository);
}

describe('abonos de obra', () => {
  it('registrar en una obra de otro tenant da 404', async () => {
    const s = svc({ addPayment: vi.fn().mockResolvedValue(null) });
    await expect(s.addPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo' })).rejects.toBeInstanceOf(ApiError);
  });

  it('devuelve el abono creado', async () => {
    const created = { id: 'a1', amount: 10, method: 'Efectivo', date: '2026-12-17' };
    const s = svc({ addPayment: vi.fn().mockResolvedValue(created) });
    await expect(s.addPayment('t1', 'p1', 'u1', { amount: 10, method: 'Efectivo' })).resolves.toEqual(created);
  });

  it('eliminar un abono inexistente da 404', async () => {
    const s = svc({ deletePayment: vi.fn().mockResolvedValue(false) });
    await expect(s.deletePayment('t1', 'p1', 'a1')).rejects.toBeInstanceOf(ApiError);
  });
});
