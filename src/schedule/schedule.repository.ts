import { Injectable } from '@nestjs/common';
import { ApiError, validationError } from '../common/http/api-error.js';
import { isForeignKeyViolation } from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type { DbTx } from '../database/transaction.js';
import type { Assignee, Comment, Task } from './schedule.types.js';
import type { SaveInput, PatchInput } from './schedule.schemas.js';
import { MAX_COMMENTS_PER_TASK, statusForProgress } from './schedule.validation.js';

/**
 * Columnas de una tarea. Mismo SQL que el Go; los alias evitan nombres repetidos
 * (to_char, id, case) al leer las filas como objetos.
 */
const TASK_COLUMNS = `t.id, t.project_id, t.parent_id, t.title, to_char(t.start_date, 'YYYY-MM-DD') AS start_date, to_char(t.end_date, 'YYYY-MM-DD') AS end_date, CASE WHEN t.parent_id IS NULL THEN COALESCE((SELECT ROUND(AVG(child.progress_pct))::integer FROM project_schedule_tasks child WHERE child.parent_id = t.id AND child.project_id = t.project_id AND child.tenant_id = t.tenant_id), t.progress_pct) ELSE t.progress_pct END AS progress_pct, t.status, t.position, u.id AS assignee_id, u.name AS assignee_name, t.description, t.comments`;

/** El responsable se une con LEFT JOIN: una tarea puede no tener responsable. */
const TASK_FROM = ` FROM project_schedule_tasks t LEFT JOIN users u ON u.id = t.assigned_user_id`;

const TASK_SELECT = `SELECT ${TASK_COLUMNS}${TASK_FROM} WHERE t.id = $1 AND t.project_id = $2 AND t.tenant_id = $3`;

export interface TaskRow {
  id: string;
  project_id: string;
  parent_id: string | null;
  title: string;
  start_date: string;
  end_date: string;
  progress_pct: number;
  status: string;
  position: number;
  assignee_id: string | null;
  assignee_name: string | null;
  description: string | null;
  comments: unknown;
}

interface CommentRow {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

/** Equivalente a scanTask de Go. */
export function toTask(row: TaskRow): Task {
  const assignee: Assignee | null =
    row.assignee_id !== null && row.assignee_name !== null
      ? { id: row.assignee_id, name: row.assignee_name }
      : null;
  const comments: Comment[] = Array.isArray(row.comments)
    ? (row.comments as CommentRow[]).map((c) => ({
        id: c.id,
        authorId: c.authorId,
        authorName: c.authorName,
        body: c.body,
        createdAt: c.createdAt,
      }))
    : [];
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    title: row.title,
    startDate: row.start_date,
    endDate: row.end_date,
    progressPct: row.progress_pct,
    status: row.status,
    position: row.position,
    assignee,
    description: row.description,
    comments,
  };
}

/** El estado de la tarea padre sigue el avance promedio de sus subtareas. */
async function syncParentStatus(tx: DbTx, tenantId: string, projectId: string, parentId: string): Promise<void> {
  const parent = (
    await tx.query<{ status: string; average: number | null }>(
      `SELECT p.status, (SELECT ROUND(AVG(c.progress_pct))::int FROM project_schedule_tasks c WHERE c.parent_id = p.id AND c.tenant_id = p.tenant_id) AS average
       FROM project_schedule_tasks p WHERE p.id = $1 AND p.project_id = $2 AND p.tenant_id = $3`,
      [parentId, projectId, tenantId],
    )
  ).rows[0];
  if (parent?.average == null) return;
  const status = statusForProgress(parent.average, parent.status);
  if (status === parent.status) return;
  await tx.query(
    `UPDATE project_schedule_tasks SET status = $1, updated_at = now(),
       position = (SELECT COALESCE(MAX(position), -1) + 1 FROM project_schedule_tasks WHERE tenant_id = $3 AND project_id = $4 AND parent_id IS NULL AND status = $1)
     WHERE id = $2 AND tenant_id = $3 AND project_id = $4`,
    [status, parentId, tenantId, projectId],
  );
  await renumberColumn(tx, tenantId, projectId, parent.status);
}

/** undefined (omitido) y null se guardan como NULL. */
function orNull(input: string | null | undefined): string | null {
  return input ?? null;
}

@Injectable()
export class ScheduleRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Equivalente a PGRepository.List: primero comprueba que el proyecto es del tenant (404 si no). */
  async list(tenantId: string, projectId: string): Promise<Task[]> {
    const { rows } = await this.db.query<{ found: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND tenant_id = $2) AS found`,
      [projectId, tenantId],
    );
    if (!rows[0]?.found) {
      throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
    }
    return this.listTasks(this.db, tenantId, projectId);
  }

  async create(
    tenantId: string,
    projectId: string,
    input: SaveInput,
  ): Promise<Task> {
    return this.db.transaction(async (tx) => {
      if (!(await lockProject(tx, tenantId, projectId))) {
        throw new ApiError(404, 'NOT_FOUND', 'El proyecto no existe');
      }
      if (input.assigneeId) {
        await ensureTenantMember(tx, tenantId, input.assigneeId);
      }
      const isChild = input.parentId != null;
      if (isChild) {
        const { rows } = await tx.query(
          `SELECT 1 FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND parent_id IS NULL FOR UPDATE`,
          [input.parentId, projectId, tenantId],
        );
        if (rows.length === 0) {
          throw new ApiError(404, 'NOT_FOUND', 'El padre no existe');
        }
      }

      let position = 0;
      if (!isChild) {
        const { rows } = await tx.query<{ next_position: number }>(
          `SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM project_schedule_tasks WHERE tenant_id = $1 AND project_id = $2 AND parent_id IS NULL AND status = $3`,
          [tenantId, projectId, input.status],
        );
        position = rows[0].next_position;
      }

      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO project_schedule_tasks (tenant_id, project_id, parent_id, title, start_date, end_date, progress_pct, status, position, assigned_user_id, description) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $10::uuid, $11) RETURNING id`,
        [
          tenantId,
          projectId,
          orNull(input.parentId),
          input.title,
          input.startDate,
          input.endDate,
          input.progressPct,
          input.status,
          position,
          orNull(input.assigneeId),
          input.description ?? null,
        ],
      );
      return this.findTask(tx, tenantId, projectId, inserted.rows[0].id);
    });
  }

  /** Equivalente a PGRepository.Update. Devuelve null si la tarea o el proyecto no existen. */
  async update(
    tenantId: string,
    projectId: string,
    taskId: string,
    input: PatchInput,
  ): Promise<Task | null> {
    return this.db.transaction(async (tx) => {
      if (!(await lockProject(tx, tenantId, projectId))) return null;

      const current = await tx.query<{
        parent_id: string | null;
        status: string;
      }>(
        `SELECT parent_id, status FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3 FOR UPDATE`,
        [taskId, projectId, tenantId],
      );
      if (current.rows.length === 0) return null;
      const { parent_id: parentId, status: oldStatus } = current.rows[0];

      if (parentId === null && input.progressPct !== undefined) {
        const children = await tx.query<{ found: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM project_schedule_tasks WHERE parent_id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
          [taskId, projectId, tenantId],
        );
        if (children.rows[0].found) {
          throw new ApiError(
            409,
            'TASK_HAS_CHILDREN',
            'El progreso de una tarea con subtareas se calcula a partir de ellas y no se puede editar',
          );
        }
      }

      if (input.assigneeId) {
        await ensureTenantMember(tx, tenantId, input.assigneeId);
      }

      // assigned_user_id y description usan la bandera "enviado" para distinguir omitido de null (limpiar).
      const updated = await tx.query<{ status: string }>(
        `UPDATE project_schedule_tasks SET title = COALESCE($4, title), start_date = COALESCE($5::date, start_date), end_date = COALESCE($6::date, end_date), progress_pct = COALESCE($7, progress_pct), status = CASE WHEN $7::int IS NULL THEN COALESCE($8, status) WHEN $7::int >= 100 THEN 'completed' WHEN COALESCE($8, status) = 'delayed' THEN 'delayed' WHEN $7::int = 0 THEN 'pending' ELSE 'in_progress' END, assigned_user_id = CASE WHEN $9::boolean THEN $10::uuid ELSE assigned_user_id END, description = CASE WHEN $11::boolean THEN $12::text ELSE description END, updated_at = now() WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND COALESCE($5::date, start_date) <= COALESCE($6::date, end_date) RETURNING status`,
        [
          taskId,
          projectId,
          tenantId,
          input.title ?? null,
          input.startDate ?? null,
          input.endDate ?? null,
          input.progressPct ?? null,
          input.status ?? null,
          input.assigneeId !== undefined,
          orNull(input.assigneeId),
          input.description !== undefined,
          input.description ?? null,
        ],
      );
      if (updated.rows.length === 0) {
        throw validationError('Datos inválidos', [
          {
            path: 'endDate',
            message: 'La fecha final debe ser mayor o igual a la inicial',
          },
        ]);
      }
      const newStatus = updated.rows[0].status;

      if (parentId === null && oldStatus !== newStatus) {
        const next = await tx.query<{ next_position: number }>(
          `SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM project_schedule_tasks WHERE tenant_id = $1 AND project_id = $2 AND parent_id IS NULL AND status = $3`,
          [tenantId, projectId, newStatus],
        );
        await tx.query(
          `UPDATE project_schedule_tasks SET position = $1, updated_at = now() WHERE id = $2 AND project_id = $3 AND tenant_id = $4`,
          [next.rows[0].next_position, taskId, projectId, tenantId],
        );
        await renumberColumn(tx, tenantId, projectId, oldStatus);
      }
      if (parentId !== null && input.progressPct !== undefined) {
        await syncParentStatus(tx, tenantId, projectId, parentId);
      }
      return this.findTask(tx, tenantId, projectId, taskId);
    });
  }

  /**
   * Equivalente a PGRepository.Delete. false = no existe (404 en el servicio).
   * Con hijos, o si PostgreSQL rechaza el borrado por FK (23503), 409 TASK_HAS_CHILDREN.
   */
  async delete(
    tenantId: string,
    projectId: string,
    taskId: string,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await lockProject(tx, tenantId, projectId))) return false;

      const current = await tx.query<{
        parent_id: string | null;
        status: string;
      }>(
        `SELECT parent_id, status FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3 FOR UPDATE`,
        [taskId, projectId, tenantId],
      );
      if (current.rows.length === 0) return false;
      const { parent_id: parentId, status } = current.rows[0];

      const children = await tx.query<{ found: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM project_schedule_tasks WHERE parent_id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
        [taskId, projectId, tenantId],
      );
      if (children.rows[0].found) {
        throw hasChildrenError();
      }

      let removed: number;
      try {
        removed =
          (
            await tx.query(
              `DELETE FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3`,
              [taskId, projectId, tenantId],
            )
          ).rowCount ?? 0;
      } catch (err) {
        if (isForeignKeyViolation(err)) throw hasChildrenError();
        throw err;
      }
      if (removed === 0) return false;

      if (parentId === null) {
        await renumberColumn(tx, tenantId, projectId, status);
      }
      return true;
    });
  }

  /**
   * Equivalente a PGRepository.Move. Devuelve null si la tarea o el proyecto no existen;
   * devuelve el tablero completo (lista ya ordenada) si se movió.
   */
  async move(
    tenantId: string,
    projectId: string,
    taskId: string,
    beforeId: string | null,
    status: string,
  ): Promise<Task[] | null> {
    return this.db.transaction(async (tx) => {
      if (!(await lockProject(tx, tenantId, projectId))) return null;

      const current = await tx.query<{
        parent_id: string | null;
        status: string;
      }>(
        `SELECT parent_id, status FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3 FOR UPDATE`,
        [taskId, projectId, tenantId],
      );
      if (current.rows.length === 0) return null;
      const { parent_id: parentId, status: oldStatus } = current.rows[0];

      if (parentId !== null) {
        throw validationError('Datos inválidos', [
          {
            path: 'taskId',
            message: 'Solo las tareas raíz se mueven en el tablero',
          },
        ]);
      }

      await tx.query(
        `UPDATE project_schedule_tasks SET status = $1, updated_at = now() WHERE id = $2 AND project_id = $3 AND tenant_id = $4`,
        [status, taskId, projectId, tenantId],
      );

      if (beforeId !== null) {
        const anchor = await tx.query<{ same_column: boolean }>(
          `SELECT parent_id IS NULL AND status = $4 AS same_column FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3`,
          [beforeId, projectId, tenantId, status],
        );
        if (anchor.rows.length === 0) {
          throw new ApiError(
            404,
            'NOT_FOUND',
            'La tarjeta de referencia no existe',
          );
        }
        if (!anchor.rows[0].same_column) {
          throw validationError('Datos inválidos', [
            {
              path: 'beforeId',
              message:
                'La tarjeta de referencia debe ser una tarea raíz del mismo proyecto y estado',
            },
          ]);
        }
      }

      if (beforeId === null || beforeId === taskId) {
        const next = await tx.query<{ next_position: number }>(
          `SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM project_schedule_tasks WHERE tenant_id = $1 AND project_id = $2 AND parent_id IS NULL AND status = $3 AND id <> $4`,
          [tenantId, projectId, status, taskId],
        );
        await tx.query(
          `UPDATE project_schedule_tasks SET position = $1, updated_at = now() WHERE id = $2 AND project_id = $3 AND tenant_id = $4`,
          [next.rows[0].next_position, taskId, projectId, tenantId],
        );
      } else {
        await reorderRoot(tx, tenantId, projectId, taskId, beforeId, status);
      }

      if (oldStatus !== status) {
        await renumberColumn(tx, tenantId, projectId, oldStatus);
      }
      await renumberColumn(tx, tenantId, projectId, status);
      return this.listTasks(tx, tenantId, projectId);
    });
  }

  /**
   * Equivalente a PGRepository.AddComment: un solo UPDATE con el límite en el WHERE,
   * así dos comentarios simultáneos no pueden superarlo.
   */
  async addComment(
    tenantId: string,
    projectId: string,
    taskId: string,
    authorId: string,
    body: string,
  ): Promise<Task | null> {
    return this.db.transaction(async (tx) => {
      if (!(await lockProject(tx, tenantId, projectId))) return null;

      const added = await tx.query<{ id: string }>(
        `UPDATE project_schedule_tasks SET comments = comments || jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'authorId', $4::uuid::text, 'authorName', COALESCE((SELECT name FROM users WHERE id = $4::uuid), ''), 'body', $5::text, 'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))), updated_at = now() WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND jsonb_array_length(comments) < $6 RETURNING id`,
        [taskId, projectId, tenantId, authorId, body, MAX_COMMENTS_PER_TASK],
      );
      if (added.rows.length === 0) {
        const existing = await tx.query<{ found: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3) AS found`,
          [taskId, projectId, tenantId],
        );
        if (!existing.rows[0].found) return null;
        throw new ApiError(
          409,
          'COMMENT_LIMIT_REACHED',
          `La tarea ya tiene el máximo de ${MAX_COMMENTS_PER_TASK} comentarios`,
        );
      }
      return this.findTask(tx, tenantId, projectId, taskId);
    });
  }

  private async findTask(
    q: DbTx,
    tenantId: string,
    projectId: string,
    taskId: string,
  ): Promise<Task> {
    const { rows } = await q.query<TaskRow>(TASK_SELECT, [
      taskId,
      projectId,
      tenantId,
    ]);
    return toTask(rows[0]);
  }

  /** Equivalente a listTasks de Go: orden raíz por columna y posición; subtareas bajo su padre. */
  private async listTasks(
    q: DbTx,
    tenantId: string,
    projectId: string,
  ): Promise<Task[]> {
    const { rows } = await q.query<TaskRow>(
      `SELECT ${TASK_COLUMNS}${TASK_FROM} WHERE t.tenant_id = $1 AND t.project_id = $2 ORDER BY t.status, CASE WHEN t.parent_id IS NULL THEN 0 ELSE 1 END, CASE WHEN t.parent_id IS NULL THEN t.position ELSE COALESCE((SELECT r.position FROM project_schedule_tasks r WHERE r.id = t.parent_id AND r.project_id = t.project_id AND r.tenant_id = t.tenant_id), 0) END, t.position, t.start_date, t.id`,
      [tenantId, projectId],
    );
    return rows.map(toTask);
  }
}

function hasChildrenError(): ApiError {
  return new ApiError(
    409,
    'TASK_HAS_CHILDREN',
    'La tarea tiene hijos y no se puede eliminar',
  );
}

/**
 * Bloquea el proyecto (FOR UPDATE) para serializar cambios del cronograma.
 * false = no existe o es de otro tenant.
 */
export async function lockProject(
  tx: DbTx,
  tenantId: string,
  projectId: string,
): Promise<boolean> {
  const { rows } = await tx.query(
    `SELECT 1 FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
    [projectId, tenantId],
  );
  return rows.length > 0;
}

/** Rechaza como responsable a usuarios que no pertenecen al tenant. */
async function ensureTenantMember(
  tx: DbTx,
  tenantId: string,
  userId: string,
): Promise<void> {
  const { rows } = await tx.query<{ found: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2) AS found`,
    [tenantId, userId],
  );
  if (!rows[0].found) {
    throw validationError('Datos inválidos', [
      {
        path: 'assigneeId',
        message: 'El responsable debe ser miembro del tenant',
      },
    ]);
  }
}

/** Renumera 0..n las raíces de una columna (estado) ordenadas por posición, fecha e id. */
async function renumberColumn(
  tx: DbTx,
  tenantId: string,
  projectId: string,
  status: string,
): Promise<void> {
  await tx.query(
    `WITH ordered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY position, start_date, id) - 1 AS rn FROM project_schedule_tasks WHERE tenant_id = $1 AND project_id = $2 AND parent_id IS NULL AND status = $3) UPDATE project_schedule_tasks AS t SET position = ordered.rn FROM ordered WHERE t.id = ordered.id`,
    [tenantId, projectId, status],
  );
}

/** Inserta la tarea raíz en la posición de `beforeId` y desplaza el resto de la columna. */
async function reorderRoot(
  tx: DbTx,
  tenantId: string,
  projectId: string,
  taskId: string,
  beforeId: string,
  status: string,
): Promise<void> {
  await tx.query(
    `UPDATE project_schedule_tasks SET position = -1, updated_at = now() WHERE id = $1 AND project_id = $2 AND tenant_id = $3`,
    [taskId, projectId, tenantId],
  );
  const anchor = await tx.query<{ position: number }>(
    `SELECT position FROM project_schedule_tasks WHERE id = $1 AND project_id = $2 AND tenant_id = $3`,
    [beforeId, projectId, tenantId],
  );
  if (anchor.rows.length === 0) {
    throw new Error('tarjeta de referencia no encontrada al reordenar');
  }
  const anchorPosition = anchor.rows[0].position;
  await tx.query(
    `UPDATE project_schedule_tasks SET position = position + 1, updated_at = now() WHERE tenant_id = $1 AND project_id = $2 AND parent_id IS NULL AND id <> $3 AND position >= $4 AND status = $5`,
    [tenantId, projectId, taskId, anchorPosition, status],
  );
  await tx.query(
    `UPDATE project_schedule_tasks SET position = $1, updated_at = now() WHERE id = $2 AND project_id = $3 AND tenant_id = $4`,
    [anchorPosition, taskId, projectId, tenantId],
  );
}
