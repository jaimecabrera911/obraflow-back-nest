import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProjectOpenGuard } from './project-open.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const context = (manage: boolean) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ auth: { tenantId: 't1', hasPermission: () => manage }, params: { id: PROJECT } }),
    }),
  }) as unknown as ExecutionContext;

describe('ProjectOpenGuard', () => {
  const guard = (status: string) => new ProjectOpenGuard({ query: vi.fn().mockResolvedValue({ rows: [{ status }] }) } as never);

  it('bloquea registros en una obra entregada salvo para quien la gestiona', async () => {
    await expect(guard('completed').canActivate(context(false))).rejects.toMatchObject({ status: 409, code: 'PROJECT_CLOSED' });
    await expect(guard('completed').canActivate(context(true))).resolves.toBe(true);
    await expect(guard('active').canActivate(context(false))).resolves.toBe(true);
  });
});
