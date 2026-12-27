import { describe, expect, it, vi } from 'vitest';
import { BudgetTemplatesRepository } from './budget-templates.repository.js';

const ID = '11111111-1111-4111-8111-111111111111';
const row = {
  id: ID,
  name: 'Baño',
  description: '',
  project_type: 'Baño',
  tax_scheme: 'aiu',
  percentages: {},
  chapters: [],
  created_at: '2026-12-10 09:22:31+00',
};
const input = { id: ID, name: 'Baño' } as never;

describe('plantillas: id del cliente', () => {
  it('repetir el id devuelve la plantilla guardada de esa empresa', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [row] });
    const out = await new BudgetTemplatesRepository({ query } as never).create('t1', 'u1', input);
    expect(out?.id).toBe(ID);
    expect(query.mock.calls[0][0]).toContain('ON CONFLICT (id) DO NOTHING');
    expect(query.mock.calls[1][1]).toEqual([ID, 't1']);
  });

  it('un id de otra empresa no se entrega', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(new BudgetTemplatesRepository({ query } as never).create('t2', 'u1', input)).resolves.toBeNull();
  });
});
