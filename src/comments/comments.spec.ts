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
const row = (author: string): CommentRow => ({ id: 'c1', author_id: author, author_name: 'Ana', body: '<p>x</p>', created_at: '2026-12-17T10:00:00Z', updated_at: '2026-12-17T10:00:00Z' });

describe('CommentsService', () => {
  it('toma el autor de la sesión y devuelve su nombre', async () => {
    const repo = { targetExists: vi.fn().mockResolvedValue(true), create: vi.fn().mockResolvedValue('c1'), findOne: vi.fn().mockResolvedValue(row('u1')) };
    const out = await new CommentsService(repo as unknown as CommentsRepository).create(auth, { column: 'deal_id', id: 'd1' }, '<p>x</p>');
    expect(repo.create).toHaveBeenCalledWith('t1', { column: 'deal_id', id: 'd1' }, 'u1', '<p>x</p>');
    expect(out).toMatchObject({ authorId: 'u1', authorName: 'Ana', edited: false });
  });
  it('404 si la tarjeta no existe en el tenant', async () => {
    const repo = { targetExists: vi.fn().mockResolvedValue(false) };
    await expect(new CommentsService(repo as unknown as CommentsRepository).create(auth, { column: 'task_id', id: 'x', projectId: 'p' }, '<p>x</p>')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('403 al editar o eliminar un comentario ajeno', async () => {
    const repo = { findOne: vi.fn().mockResolvedValue(row('otro')), update: vi.fn(), remove: vi.fn() };
    const svc = new CommentsService(repo as unknown as CommentsRepository);
    await expect(svc.update(auth, 'c1', '<p>y</p>')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(svc.remove(auth, 'c1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  });
  it('rechaza comentarios sin texto visible', async () => {
    await expect(new CommentsService({} as CommentsRepository).create(auth, { column: 'deal_id', id: 'd' }, '<p>&nbsp;</p>')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
