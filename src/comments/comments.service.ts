import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import type { AuthContext } from '../security/auth-context.js';
import { cleanCommentHtml, hasVisibleText, MAX_COMMENT_HTML } from './comments.logic.js';
import { CommentsRepository, type CommentRow, type CommentTarget } from './comments.repository.js';

const iso = (v: Date | string) => new Date(v).toISOString();

export interface CommentView {
  id: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
}

const toView = (r: CommentRow): CommentView => ({
  id: r.id,
  authorId: r.author_id,
  authorName: r.author_name,
  body: r.body,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  edited: iso(r.updated_at) !== iso(r.created_at),
});

function validBody(raw: string): string {
  const body = cleanCommentHtml(raw);
  if (!hasVisibleText(body)) throw new ApiError(400, 'VALIDATION_ERROR', 'El comentario es obligatorio');
  if (body.length > MAX_COMMENT_HTML) throw new ApiError(400, 'VALIDATION_ERROR', 'El comentario es demasiado largo');
  return body;
}

@Injectable()
export class CommentsService {
  constructor(private readonly repo: CommentsRepository) {}

  private async assertTarget(tenantId: string, t: CommentTarget): Promise<void> {
    if (!(await this.repo.targetExists(tenantId, t))) {
      throw new ApiError(404, 'NOT_FOUND', t.column === 'deal_id' ? 'El trato no existe' : 'La tarea no existe');
    }
  }

  async list(auth: AuthContext, t: CommentTarget) {
    await this.assertTarget(auth.tenantId, t);
    return { items: (await this.repo.list(auth.tenantId, t)).map(toView) };
  }

  async create(auth: AuthContext, t: CommentTarget, raw: string) {
    const body = validBody(raw);
    await this.assertTarget(auth.tenantId, t);
    const id = await this.repo.create(auth.tenantId, t, auth.userId, body);
    return toView((await this.repo.findOne(id, auth.tenantId)) as CommentRow);
  }

  /** Solo el autor edita o elimina su comentario; los demás reciben 403. */
  private async ownOrFail(auth: AuthContext, id: string): Promise<void> {
    const row = await this.repo.findOne(id, auth.tenantId);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'El comentario no existe');
    if (row.author_id !== auth.userId) throw new ApiError(403, 'FORBIDDEN', 'Solo el autor puede modificar su comentario');
  }

  async update(auth: AuthContext, id: string, raw: string) {
    const body = validBody(raw);
    await this.ownOrFail(auth, id);
    await this.repo.update(id, auth.tenantId, body);
    return toView((await this.repo.findOne(id, auth.tenantId)) as CommentRow);
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    await this.ownOrFail(auth, id);
    await this.repo.remove(id, auth.tenantId);
  }
}
