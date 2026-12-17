import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { DatabaseService } from '../database/database.service.js';
import { AuthContext } from '../security/auth-context.js';
import { ProjectScopeGuard } from './project-scope.guard.js';

const PID = '11111111-1111-4111-8111-111111111111';

function run(perms: string[], params: Record<string, string>, rowCount: number) {
  const query = vi.fn().mockResolvedValue({ rowCount });
  const guard = new ProjectScopeGuard({ query } as unknown as DatabaseService);
  const request = { auth: new AuthContext('u1', 't1', 's1', 'r1', new Set(perms)), params };
  const ctx = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
  return { result: guard.canActivate(ctx), query };
}

describe('ProjectScopeGuard', () => {
  it('projects.view_all pasa sin consultar', async () => {
    const { result, query } = run(['projects.view_all'], { id: PID }, 0);
    await expect(result).resolves.toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it('asignado pasa; no asignado recibe 404', async () => {
    await expect(run(['projects.view'], { id: PID }, 1).result).resolves.toBe(true);
    const err = await run(['projects.view'], { projectId: PID }, 0).result.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(404);
  });

  it('rutas sin id (lista/alta) o con id inválido pasan al pipe de la ruta', async () => {
    await expect(run(['projects.view'], {}, 0).result).resolves.toBe(true);
    await expect(run(['projects.view'], { id: 'x' }, 0).result).resolves.toBe(true);
  });
});
