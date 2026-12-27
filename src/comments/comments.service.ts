import { Injectable, Logger } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AuthContext } from '../security/auth-context.js';
import { cleanCommentHtml, hasVisibleText, MAX_COMMENT_HTML } from './comments.logic.js';
import { CommentsRepository, type CommentRow, type CommentTarget, type ExpenseTarget } from './comments.repository.js';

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
  private readonly logger = new Logger(CommentsService.name);

  constructor(
    private readonly repo: CommentsRepository,
    private readonly notifications: NotificationsService,
  ) {}

  /** Sin costing.manage solo se ve el gasto propio; el ajeno se responde como inexistente. */
  private async visibleExpense(auth: AuthContext, t: CommentTarget): Promise<ExpenseTarget> {
    const expense = await this.repo.findExpense(auth.tenantId, t.projectId as string, t.id);
    if (!expense || (!auth.hasPermission('costing.manage') && expense.createdBy !== auth.userId)) {
      throw new ApiError(404, 'NOT_FOUND', 'El gasto no existe');
    }
    return expense;
  }

  private async assertTarget(auth: AuthContext, t: CommentTarget): Promise<void> {
    if (t.column === 'expense_id') {
      await this.visibleExpense(auth, t);
      return;
    }
    const { tenantId } = auth;
    if (!(await this.repo.targetExists(tenantId, t))) {
      throw new ApiError(404, 'NOT_FOUND', t.column === 'deal_id' ? 'El trato no existe' : 'La tarea no existe');
    }
  }

  async list(auth: AuthContext, t: CommentTarget) {
    await this.assertTarget(auth, t);
    return { items: (await this.repo.list(auth.tenantId, t)).map(toView) };
  }

  async create(auth: AuthContext, t: CommentTarget, raw: string) {
    const body = validBody(raw);
    await this.assertTarget(auth, t);
    const id = await this.repo.create(auth.tenantId, t, auth.userId, body);
    const view = toView((await this.repo.findOne(id, auth.tenantId)) as CommentRow);
    if (t.column === 'expense_id') await this.notifyExpenseComment(auth, t);
    return view;
  }

  /** A quien registró el gasto; si comenta esa persona, a quienes ya participaron (o pueden revisarlo). */
  private async notifyExpenseComment(auth: AuthContext, t: CommentTarget): Promise<void> {
    try {
      const projectId = t.projectId as string;
      const expense = await this.visibleExpense(auth, t);
      let recipients = expense.createdBy && expense.createdBy !== auth.userId ? [expense.createdBy] : [];
      if (recipients.length === 0) {
        const reviewers = await this.repo.listExpenseReviewers(auth.tenantId, projectId, t.id, auth.userId);
        const participants = reviewers.filter((r) => r.participated);
        recipients = (participants.length ? participants : reviewers).map((r) => r.userId);
      }
      await this.notifications.notifyUsers(auth.tenantId, recipients, {
        type: 'expense_comment',
        title: 'Nuevo comentario en un gasto',
        body: `Hay un comentario en el gasto "${expense.concept}" de la obra ${expense.projectName}.`,
        entityType: 'expense',
        entityId: t.id,
        projectId,
      });
    } catch (error) {
      // El comentario ya quedó guardado: un aviso que falla no lo deshace.
      this.logger.error(`No se pudo avisar el comentario: ${error instanceof Error ? error.message : String(error)}`);
    }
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
