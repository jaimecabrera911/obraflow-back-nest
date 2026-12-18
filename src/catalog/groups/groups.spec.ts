import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/http/api-error.js';
import { groupPath } from './groups.repository.js';
import { SaveGroupBody } from './groups.schemas.js';
import { GroupsService } from './groups.service.js';

const nodes = new Map([
  ['a', { parentId: null, name: 'Tableros' }],
  ['b', { parentId: 'a', name: 'Estructura' }],
  ['c', { parentId: 'b', name: 'Melamina' }],
]);

describe('groupPath', () => {
  it('lists names from the root down to the node', () => {
    expect(groupPath(nodes, 'c')).toEqual([
      'Tableros',
      'Estructura',
      'Melamina',
    ]);
    expect(groupPath(nodes, 'a')).toEqual(['Tableros']);
    expect(groupPath(nodes, 'zzz')).toEqual([]);
  });
});

describe('SaveGroupBody', () => {
  it('keeps omitted optionals undefined and turns "" into null', () => {
    const out = SaveGroupBody.parse({ name: ' Cubiertas ' });
    expect(out).toMatchObject({ name: 'Cubiertas' });
    expect(out.parentId).toBeUndefined();
    expect(out.kind).toBeUndefined();
    expect(
      SaveGroupBody.parse({ name: 'x', parentId: '', kind: '' }),
    ).toMatchObject({ parentId: null, kind: null });
  });

  it('rejects an invalid parent id and kind', () => {
    expect(SaveGroupBody.safeParse({ name: 'x', parentId: 'no' }).success).toBe(
      false,
    );
    expect(SaveGroupBody.safeParse({ name: 'x', kind: 'otro' }).success).toBe(
      false,
    );
  });
});

describe('GroupsService errors', () => {
  const pgError = (code: string) => Object.assign(new Error('pg'), { code });
  const svc = (repo: object) => new GroupsService(repo as never);

  it('maps a unique violation to 409', async () => {
    const s = svc({ create: vi.fn().mockRejectedValue(pgError('23505')) });
    const err = await s.create('t', { name: 'x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(409);
  });

  it('answers 404 for a missing group on update and delete', async () => {
    const s = svc({
      update: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue(false),
    });
    expect(
      (
        (await s
          .update('t', 'id', { name: 'x' })
          .catch((e: unknown) => e)) as ApiError
      ).getStatus(),
    ).toBe(404);
    expect(
      (
        (await s.delete('t', 'id').catch((e: unknown) => e)) as ApiError
      ).getStatus(),
    ).toBe(404);
  });

  it('refuses to delete a group that still has children or items (409)', async () => {
    const s = svc({ delete: vi.fn().mockRejectedValue(pgError('23503')) });
    const err = (await s
      .delete('t', 'id')
      .catch((e: unknown) => e)) as ApiError;
    expect(err.getStatus()).toBe(409);
  });
});
