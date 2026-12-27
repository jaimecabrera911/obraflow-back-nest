import { describe, expect, it, vi } from 'vitest';
import { seedFieldRoles } from './field-roles.js';
import { FIELD_ROLES, isValidPermission } from './permissions.js';

describe('Roles de obra', () => {
  it('no ven márgenes ni todas las obras, ni tocan CRM, diseño, presupuestos, catálogo o cobros', () => {
    for (const role of FIELD_ROLES) {
      expect(role.permissions.every(isValidPermission)).toBe(true);
      for (const key of role.permissions) {
        expect(key).not.toMatch(/^(crm|designs|budgets|catalog|payments|suppliers)\./);
        expect(['projects.view_all', 'projects.manage', 'timeclock.costs.view']).not.toContain(key);
      }
    }
  });

  it('se siembran como roles editables', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await seedFieldRoles(query, 't1');
    expect(query.mock.calls.map((call) => call[1][1])).toEqual(['Maestro de obra', 'Supervisor']);
    expect(query.mock.calls[0][0]).toContain('false');
  });
});
