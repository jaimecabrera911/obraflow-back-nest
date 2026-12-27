import { describe, expect, it, vi } from 'vitest';
import { cleanCommentHtml, hasVisibleText } from './comments.logic.js';
import { CommentsService } from './comments.service.js';
import type { CommentRow, CommentsRepository } from './comments.repository.js';
import type { AuthContext } from '../security/auth-context.js';

describe('cleanCommentHtml', () => {
  it('conserva el formato permitido', () => {
    expect(cleanCommentHtml('<p><strong>Hola</strong> <em>mundo</em></p>')).toBe('<p><strong>Hola</strong> <em>mundo</em></p>');
  });
  it('elimina scripts, handlers y esquemas peligrosos', () => {
    const out = cleanCommentHtml('<p onclick="x()">a</p><script>alert(1)</script><a href="javascript:alert(1)">l</a><img src=x onerror=y>');
    expect(out).not.toMatch(/script|onclick|javascript|img|onerror/i);
  });
  it('fuerza rel y target en enlaces', () => {
    expect(cleanCommentHtml('<a href="https://a.co">x</a>')).toContain('rel="noopener noreferrer"');
  });
});

describe('hasVisibleText', () => {
  it('rechaza HTML vacío', () => {
    expect(hasVisibleText('<p>&nbsp;</p><p><br></p>')).toBe(false);
    expect(hasVisibleText('<p>ok</p>')).toBe(true);
  });
});

const auth = { tenantId: 't1', userId: 'u1' } as AuthContext;
const service = (repo: object, notifications = { notifyUsers: vi.fn() }) =>
  new CommentsService(repo as CommentsRepository, notifications as never);
const row = (author: string): CommentRow => ({ id: 'c1', author_id: author, author_name: 'Ana', body: '<p>x</p>', created_at: '2026-12-17T10:00:00Z', updated_at: '2026-12-17T10:00:00Z' });

describe('CommentsService', () => {
  it('toma el autor de la sesión y devuelve su nombre', async () => {
    const repo = { targetExists: vi.fn().mockResolvedValue(true), create: vi.fn().mockResolvedValue('c1'), findOne: vi.fn().mockResolvedValue(row('u1')) };
    const out = await service(repo).create(auth, { column: 'deal_id', id: 'd1' }, '<p>x</p>');
    expect(repo.create).toHaveBeenCalledWith('t1', { column: 'deal_id', id: 'd1' }, 'u1', '<p>x</p>');
    expect(out).toMatchObject({ authorId: 'u1', authorName: 'Ana', edited: false });
  });
  it('404 si la tarjeta no existe en el tenant', async () => {
    const repo = { targetExists: vi.fn().mockResolvedValue(false) };
    await expect(service(repo).create(auth, { column: 'task_id', id: 'x', projectId: 'p' }, '<p>x</p>')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('403 al editar o eliminar un comentario ajeno', async () => {
    const repo = { findOne: vi.fn().mockResolvedValue(row('otro')), update: vi.fn(), remove: vi.fn() };
    const svc = service(repo);
    await expect(svc.update(auth, 'c1', '<p>y</p>')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(svc.remove(auth, 'c1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  });
  it('rechaza comentarios sin texto visible', async () => {
    await expect(service({}).create(auth, { column: 'deal_id', id: 'd' }, '<p>&nbsp;</p>')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('CommentsService: gastos', () => {
  const target = { column: 'expense_id', id: 'e1', projectId: 'p1' } as const;
  const member = (userId: string, manage = false) =>
    ({ tenantId: 't1', userId, hasPermission: (p: string) => manage && p === 'costing.manage' }) as unknown as AuthContext;
  const repoFor = (reviewers: Array<{ userId: string; participated: boolean }> = []) => ({
    findExpense: vi.fn().mockResolvedValue({ createdBy: 'u1', concept: 'Cemento', projectName: 'Cocina' }),
    listExpenseReviewers: vi.fn().mockResolvedValue(reviewers),
    create: vi.fn().mockResolvedValue('c1'),
    findOne: vi.fn().mockResolvedValue(row('u1')),
    list: vi.fn().mockResolvedValue([]),
  });

  it('sin costing.manage el gasto ajeno responde 404', async () => {
    const repo = repoFor();
    await expect(service(repo).list(member('otro'), target)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service(repo).create(member('otro'), target, '<p>x</p>')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(repo.create).not.toHaveBeenCalled();
    await expect(service(repo).list(member('u1'), target)).resolves.toEqual({ items: [] });
    await expect(service(repo).list(member('otro', true), target)).resolves.toEqual({ items: [] });
  });

  it('avisa a quien registró el gasto cuando comenta otra persona', async () => {
    const notifications = { notifyUsers: vi.fn() };
    await service(repoFor(), notifications).create(member('u2', true), target, '<p>x</p>');
    expect(notifications.notifyUsers).toHaveBeenCalledWith(
      't1',
      ['u1'],
      expect.objectContaining({ type: 'expense_comment', entityType: 'expense', entityId: 'e1', projectId: 'p1' }),
    );
  });

  it.each([
    [[{ userId: 'a', participated: true }, { userId: 'b', participated: false }], ['a']],
    [[{ userId: 'a', participated: false }, { userId: 'b', participated: false }], ['a', 'b']],
  ])('si comenta quien lo registró avisa a los participantes o, sin ellos, a los revisores', async (reviewers, expected) => {
    const notifications = { notifyUsers: vi.fn() };
    await service(repoFor(reviewers), notifications).create(member('u1'), target, '<p>x</p>');
    expect(notifications.notifyUsers).toHaveBeenCalledWith('t1', expected, expect.anything());
  });
});
