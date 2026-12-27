// Generado mecánicamente desde internal/docs (Go). Mantener sincronizado con el origen.
import {
  type M,
  errEx,
  intProp,
  jsonBody,
  objSchema,
  opSpec,
  pathUUID,
  resp,
  strProp,
} from './openapi-helpers.js';
import {
  exForbidden,
  exTokenInvalid,
  exValidation,
} from './openapi-helpers.js';

export function schedulePaths(): M {
  const task = {
    id: '22222222-2222-4222-8222-222222222222',
    projectId: 'd1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f',
    parentId: null,
    title: 'Cimentación',
    startDate: '2026-01-01',
    endDate: '2026-01-10',
    progressPct: 25,
    status: 'in_progress',
    position: 0,
    assignee: {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Juan Pérez',
    },
    description: 'Excavación y armado de zapatas',
    comments: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        authorId: '33333333-3333-4333-8333-333333333333',
        authorName: 'Juan Pérez',
        body: 'Falta acero en eje B',
        createdAt: '2026-01-05T14:30:00.000Z',
      },
    ],
  };
  const input = objSchema(
    {
      assigneeId: strProp(
        'Miembro del tenant responsable de la tarea; null la deja sin responsable',
        '33333333-3333-4333-8333-333333333333',
        { format: 'uuid', nullable: true },
      ),
      description: strProp(
        'Descripción de la tarea (máximo 20000 caracteres); vacía se guarda como null',
        'Excavación y armado de zapatas',
        { maxLength: 20000, nullable: true },
      ),
      parentId: strProp(
        'Tarea raíz o padre de primer nivel',
        '11111111-1111-4111-8111-111111111111',
        { format: 'uuid', nullable: true },
      ),
      title: strProp('Título de la tarea', 'Cimentación'),
      chapterName: strProp(
        'Campo legado de clientes anteriores. Se acepta y se ignora; ya no se almacena. Retirar cuando todo cliente migre.',
        'Estructura',
        { deprecated: true },
      ),
      startDate: strProp('Fecha de inicio', '2026-01-01', { format: 'date' }),
      endDate: strProp('Fecha final', '2026-01-10', { format: 'date' }),
      progressPct: intProp(
        'Progreso manual entre 0 y 100; en la respuesta de una tarea raíz con subtareas se reemplaza por el promedio redondeado de sus subtareas directas',
        25,
        { minimum: 0, maximum: 100 },
      ),
      status: strProp('Estado de la tarea', 'in_progress', {
        enum: ['pending', 'in_progress', 'completed', 'delayed'],
      }),
    },
    ['title', 'startDate', 'endDate', 'progressPct', 'status'],
    task,
  );
  const patchInput = objSchema(
    {
      assigneeId: strProp(
        'Responsable (miembro del tenant); null lo limpia',
        '33333333-3333-4333-8333-333333333333',
        { format: 'uuid', nullable: true },
      ),
      description: strProp(
        'Descripción (máximo 20000 caracteres); null o vacía la limpia',
        'Excavación y armado de zapatas',
        { maxLength: 20000, nullable: true },
      ),
      title: strProp('Título', 'Cimentación'),
      chapterName: strProp(
        'Campo legado de clientes anteriores. Se acepta y se ignora.',
        'Estructura',
        { deprecated: true },
      ),
      startDate: strProp('Fecha inicial', '2026-01-01', { format: 'date' }),
      endDate: strProp('Fecha final', '2026-01-10', { format: 'date' }),
      progressPct: intProp(
        'Progreso manual; rechaza cualquier valor enviado para una tarea raíz con subtareas, incluso si coincide con el efectivo',
        25,
        { minimum: 0, maximum: 100 },
      ),
      status: strProp('Estado', 'completed', {
        enum: ['pending', 'in_progress', 'completed', 'delayed'],
      }),
    },
    null,
    { status: 'completed' },
  );
  const moveInput = objSchema(
    {
      status: strProp('Estado/columna destino', 'in_progress', {
        enum: ['pending', 'in_progress', 'completed', 'delayed'],
      }),
      beforeId: strProp(
        'Tarjeta raíz del mismo estado y proyecto antes de la cual ubicar la tarea; null para insertar al final',
        null,
        { format: 'uuid', nullable: true },
      ),
    },
    ['status'],
    { status: 'in_progress', beforeId: null },
  );
  const projectID = 'd1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f';
  const taskID = '22222222-2222-4222-8222-222222222222';
  const scheduleList = { projectId: projectID, items: [task] };
  return {
    '/crm/projects/{projectId}/schedule': {
      get: opSpec(
        'CRM Cronograma',
        'Lista el cronograma del proyecto',
        'Devuelve las tareas del proyecto y su jerarquía de un nivel, ordenadas por estado y posición.',
        true,
        [pathUUID('projectId', 'ID del proyecto', projectID)],
        null,
        {
          '200': resp('Cronograma', scheduleList),
          '400': resp('ID inválido', exValidation),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.view', exForbidden),
          '404': resp(
            'Proyecto no encontrado',
            errEx(404, 'NOT_FOUND', 'El proyecto no existe'),
          ),
        },
      ),
      post: opSpec(
        'CRM Cronograma',
        'Crea una tarea',
        'Crea una tarea raíz o hija de una tarea raíz del mismo proyecto y tenant. La sección (chapterName) se retiró: no se solicita ni se almacena; si un cliente anterior la envía, se acepta y se ignora.',
        true,
        [pathUUID('projectId', 'ID del proyecto', projectID)],
        jsonBody(input, true),
        {
          '201': resp('Tarea creada', task),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.create', exForbidden),
          '404': resp(
            'Proyecto o padre no encontrado',
            errEx(404, 'NOT_FOUND', 'El recurso no existe'),
          ),
        },
      ),
    },
    '/crm/projects/{projectId}/schedule/{taskId}': {
      patch: opSpec(
        'CRM Cronograma',
        'Actualiza una tarea',
        'Permisos: schedule.manage, o schedule.progress (solo para reportar avance). Actualiza únicamente los campos editables; parentId no se puede cambiar. chapterName es legado y se ignora. Un cambio de status en una tarea raíz la reubica al final de la columna destino. progressPct se rechaza (409 TASK_HAS_CHILDREN) en una tarea raíz con subtareas, ya que su progreso efectivo se deriva del promedio de sus subtareas directas.',
        true,
        [
          pathUUID('projectId', 'ID del proyecto', projectID),
          pathUUID('taskId', 'ID de la tarea', taskID),
        ],
        jsonBody(patchInput, true),
        {
          '200': resp('Tarea actualizada', task),
          '400': resp('Datos inválidos', exValidation),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.create', exForbidden),
          '404': resp(
            'Tarea no encontrada',
            errEx(404, 'NOT_FOUND', 'La tarea no existe'),
          ),
          '409': resp(
            'La tarea tiene subtareas',
            errEx(
              409,
              'TASK_HAS_CHILDREN',
              'El progreso de una tarea con subtareas se calcula a partir de ellas y no se puede editar',
            ),
          ),
        },
      ),
      delete: opSpec(
        'CRM Cronograma',
        'Elimina una tarea',
        'Elimina una tarea sin hijos.',
        true,
        [
          pathUUID('projectId', 'ID del proyecto', projectID),
          pathUUID('taskId', 'ID de la tarea', taskID),
        ],
        null,
        {
          '204': resp('Tarea eliminada', null),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.create', exForbidden),
          '404': resp(
            'Tarea no encontrada',
            errEx(404, 'NOT_FOUND', 'La tarea no existe'),
          ),
          '409': resp(
            'La tarea tiene hijos',
            errEx(
              409,
              'TASK_HAS_CHILDREN',
              'La tarea tiene hijos y no se puede eliminar',
            ),
          ),
        },
      ),
    },
    '/crm/projects/{projectId}/schedule/{taskId}/comments': {
      post: opSpec(
        'CRM Cronograma',
        'Agrega un comentario a una tarea',
        'Agrega un comentario al arreglo de comentarios de la tarea. El autor se toma del token. Máximo 200 comentarios por tarea. Devuelve la tarea completa.',
        true,
        [
          pathUUID('projectId', 'ID del proyecto', projectID),
          pathUUID('taskId', 'ID de la tarea', taskID),
        ],
        jsonBody(
          objSchema(
            {
              body: strProp(
                'Texto del comentario (1 a 2000 caracteres)',
                'Falta acero en eje B',
                { minLength: 1, maxLength: 2000 },
              ),
            },
            ['body'],
            { body: 'Falta acero en eje B' },
          ),
          true,
        ),
        {
          '201': resp('Comentario agregado', task),
          '400': resp('Comentario inválido', exValidation),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.view', exForbidden),
          '404': resp(
            'Tarea no encontrada',
            errEx(404, 'NOT_FOUND', 'La tarea no existe'),
          ),
          '409': resp(
            'Límite de comentarios alcanzado',
            errEx(
              409,
              'COMMENT_LIMIT_REACHED',
              'La tarea ya tiene el máximo de 200 comentarios',
            ),
          ),
        },
      ),
    },
    '/crm/projects/{projectId}/schedule/{taskId}/move': {
      patch: opSpec(
        'CRM Cronograma',
        'Mueve y reordena una tarea raíz',
        'Cambia el estado y la posición de una tarea raíz dentro del tablero del mismo proyecto y tenant, bajo bloqueo del proyecto. beforeId ubica la tarea antes de esa tarjeta raíz del mismo estado; null la inserta al final. Sólo se mueven tareas raíz. Devuelve el cronograma completo ya reordenado.',
        true,
        [
          pathUUID('projectId', 'ID del proyecto', projectID),
          pathUUID('taskId', 'ID de la tarea', taskID),
        ],
        jsonBody(moveInput, true),
        {
          '200': resp('Cronograma reordenado', scheduleList),
          '400': resp('Estado o beforeId inválidos', exValidation),
          '401': resp('Token inválido', exTokenInvalid),
          '403': resp('Sin permiso projects.create', exForbidden),
          '404': resp(
            'Proyecto o tarea no encontrados',
            errEx(404, 'NOT_FOUND', 'El recurso no existe'),
          ),
        },
      ),
    },
  };
}
