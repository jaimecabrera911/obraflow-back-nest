import type { CanActivate, ExecutionContext, Type } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { canRegister, canTransition, PROJECT_STATUSES, TRANSITIONS } from './lifecycle.js';
import { ExpenseOpenGuard, ProgressOpenGuard } from './project-open.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const context = (manage: boolean, body: unknown = {}) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ auth: { tenantId: 't1', hasPermission: () => manage }, params: { id: PROJECT }, body }),
    }),
  }) as unknown as ExecutionContext;
const guard = (type: Type<CanActivate>, status: string) =>
  new (type as new (db: unknown) => CanActivate)({ query: vi.fn().mockResolvedValue({ rows: [{ status }] }) });

describe('Ciclo de vida de la obra', () => {
  it('solo admite las transiciones definidas', () => {
    const allowed = PROJECT_STATUSES.flatMap((from) => TRANSITIONS[from].map((to) => `${from}>${to}`));
    expect(allowed).toHaveLength(15);
    expect(canTransition('study', 'active')).toBe(false);
    expect(canTransition('liquidated', 'active')).toBe(false);
    expect(canTransition('cancelled', 'study')).toBe(false);
  });

  it('quién registra según el estado', () => {
    expect(canRegister('paused', 'dailylog', false)).toBe(true);
    expect(canRegister('paused', 'expense', false)).toBe(false);
    expect(canRegister('approved', 'expense', true)).toBe(true);
    expect(canRegister('liquidated', 'expense', true)).toBe(false);
    expect(canRegister('cancelled', 'expense', true)).toBe(true);
    expect(canRegister('cancelled', 'dailylog', true)).toBe(false);
  });

  it('el mensaje nombra el estado; editar una tarea sin avance no se bloquea', async () => {
    await expect(guard(ExpenseOpenGuard, 'paused').canActivate(context(false))).rejects.toMatchObject({
      code: 'PROJECT_CLOSED',
      message: 'La obra está en estado "Suspendido"; no admite registrar gastos.',
    });
    await expect(guard(ProgressOpenGuard, 'planning').canActivate(context(false, { title: 'x' }))).resolves.toBe(true);
    await expect(guard(ProgressOpenGuard, 'planning').canActivate(context(false, { progressPct: 5 }))).rejects.toMatchObject({
      status: 409,
    });
  });
});
