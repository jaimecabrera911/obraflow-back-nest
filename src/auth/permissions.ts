/** Catálogo fijo de permisos (copia de internal/auth/permissions.go). `group` no se serializa en la API. */
export const PERMISSIONS_CATALOG = [
  {
    key: 'tenant.view',
    group: 'tenant',
    description: 'Ver los datos del tenant',
  },
  {
    key: 'tenant.manage',
    group: 'tenant',
    description: 'Editar los datos del tenant',
  },
  {
    key: 'members.view',
    group: 'members',
    description: 'Ver miembros e invitaciones pendientes',
  },
  {
    key: 'members.invite',
    group: 'members',
    description: 'Invitar y cancelar invitaciones',
  },
  {
    key: 'members.update_role',
    group: 'members',
    description: 'Cambiar el rol de un miembro',
  },
  {
    key: 'members.remove',
    group: 'members',
    description: 'Quitar miembros del tenant',
  },
  {
    key: 'roles.view',
    group: 'roles',
    description: 'Ver roles y catálogo de permisos',
  },
  {
    key: 'roles.manage',
    group: 'roles',
    description: 'Crear, editar y borrar roles personalizados',
  },
  {
    key: 'branches.view',
    group: 'branches',
    description: 'Ver sucursales del tenant',
  },
  {
    key: 'branches.manage',
    group: 'branches',
    description: 'Crear, editar y eliminar sucursales',
  },
  {
    key: 'crm.clients.view',
    group: 'crm',
    description: 'Ver clientes y contactos comerciales',
  },
  {
    key: 'crm.clients.manage',
    group: 'crm',
    description: 'Crear, editar y gestionar clientes y contactos comerciales',
  },
  {
    key: 'crm.deals.view',
    group: 'crm',
    description: 'Ver tratos comerciales y pipeline',
  },
  {
    key: 'crm.deals.manage',
    group: 'crm',
    description: 'Crear, editar y mover tratos en el pipeline',
  },
  {
    key: 'crm.quotes.view',
    group: 'crm',
    description: 'Ver cotizaciones comerciales y sus partidas',
  },
  {
    key: 'crm.quotes.manage',
    group: 'crm',
    description:
      'Crear, editar y cambiar el estado de cotizaciones comerciales',
  },
  {
    key: 'crm.activities.view',
    group: 'crm',
    description: 'Ver la bitácora de actividades comerciales',
  },
  {
    key: 'crm.activities.manage',
    group: 'crm',
    description: 'Registrar, completar y eliminar actividades comerciales',
  },
  {
    key: 'crm.surveys.view',
    group: 'crm',
    description: 'Ver visitas técnicas y levantamientos',
  },
  {
    key: 'crm.surveys.manage',
    group: 'crm',
    description: 'Crear, editar y gestionar visitas técnicas',
  },
  {
    key: 'designs.view',
    group: 'designs',
    description: 'Ver propuestas de diseño y sus fotos',
  },
  {
    key: 'designs.manage',
    group: 'designs',
    description: 'Crear, editar y gestionar diseños y fotos',
  },
  {
    key: 'catalog.view',
    group: 'catalog',
    description: 'Ver el catálogo de partidas e insumos',
  },
  {
    key: 'catalog.manage',
    group: 'catalog',
    description: 'Crear, editar y eliminar ítems del catálogo',
  },
  {
    key: 'suppliers.view',
    group: 'suppliers',
    description: 'Ver el directorio de proveedores y sus ofertas',
  },
  {
    key: 'suppliers.manage',
    group: 'suppliers',
    description: 'Crear, editar y eliminar proveedores y sus ofertas',
  },
  {
    key: 'budgets.view',
    group: 'budgets',
    description: 'Ver presupuestos detallados de obra',
  },
  {
    key: 'budgets.manage',
    group: 'budgets',
    description: 'Crear, editar y gestionar presupuestos y márgenes',
  },
  {
    key: 'budgets.margins.view',
    group: 'budgets',
    description: 'Ver márgenes comerciales, costos internos y utilidad',
  },
  {
    key: 'projects.view',
    group: 'projects',
    description: 'Ver obras y su presupuesto base',
  },
  {
    key: 'projects.create',
    group: 'projects',
    description: 'Convertir tratos ganados en obras y crear proyectos',
  },
  {
    key: 'projects.view_all',
    group: 'projects',
    description: 'Ver todas las obras (sin este permiso solo se ven las asignadas)',
  },
  {
    key: 'projects.manage',
    group: 'projects',
    description: 'Asignar personas a las obras y gestionar su equipo',
  },
  {
    key: 'costing.view',
    group: 'costing',
    description: 'Ver análisis de costos y registrar gastos de obra',
  },
  {
    key: 'costing.manage',
    group: 'costing',
    description: 'Gestionar capítulos, gastos, comprobantes y órdenes de cambio',
  },
  {
    key: 'payments.view',
    group: 'payments',
    description: 'Ver cobros, hitos y abonos de clientes',
  },
  {
    key: 'payments.manage',
    group: 'payments',
    description: 'Registrar, editar y anular abonos de clientes',
  },
  {
    key: 'treasury.manage',
    group: 'treasury',
    description: 'Gestionar cuentas bancarias de la empresa y medios de pago',
  },
  {
    key: 'schedule.view',
    group: 'schedule',
    description: 'Ver cronograma de obra y comentar tareas',
  },
  {
    key: 'schedule.manage',
    group: 'schedule',
    description: 'Crear, editar, mover y eliminar tareas del cronograma',
  },
  {
    key: 'schedule.progress',
    group: 'schedule',
    description: 'Reportar el avance de las tareas del cronograma',
  },
  {
    key: 'timeclock.clock',
    group: 'timeclock',
    description: 'Marcar entrada y salida en las obras asignadas',
  },
  {
    key: 'timeclock.approve',
    group: 'timeclock',
    description: 'Revisar, corregir y aprobar horas de las obras',
  },
  {
    key: 'timeclock.costs.view',
    group: 'timeclock',
    description: 'Ver y editar costos por hora y el costo de mano de obra',
  },
  {
    key: 'dailylogs.view',
    group: 'dailylogs',
    description: 'Ver y registrar entradas y fotos de bitácora diaria',
  },
  {
    key: 'dailylogs.manage',
    group: 'dailylogs',
    description: 'Eliminar entradas de bitácora diaria',
  },
] as const;

/** Unión de todas las claves de permiso. Los decoradores de seguridad solo aceptan estas claves. */
export type PermissionKey = (typeof PERMISSIONS_CATALOG)[number]['key'];

/** Todas las claves del catálogo. */
export function allPermissionKeys(): PermissionKey[] {
  return PERMISSIONS_CATALOG.map((p) => p.key);
}

/** true si la clave existe en el catálogo. */
export function isValidPermission(key: string): key is PermissionKey {
  return PERMISSIONS_CATALOG.some((p) => p.key === key);
}

export interface SystemRole {
  name: string;
  permissions: PermissionKey[];
}

/** Los tres roles de sistema que se siembran en cada tenant. */
export const SYSTEM_ROLES: readonly SystemRole[] = [
  { name: 'owner', permissions: allPermissionKeys() },
  // La tesorería queda por defecto solo en el propietario.
  { name: 'admin', permissions: allPermissionKeys().filter((key) => key !== 'treasury.manage') },
  {
    name: 'member',
    permissions: [
      'tenant.view',
      'members.view',
      'roles.view',
      'branches.view',
      'crm.clients.view',
      'crm.deals.view',
      'crm.quotes.view',
      'crm.activities.view',
      'crm.surveys.view',
      'designs.view',
      'catalog.view',
      'suppliers.view',
      'budgets.view',
      'projects.view',
      'costing.view',
      'schedule.view',
      'schedule.progress',
      'dailylogs.view',
      'timeclock.clock',
    ],
  },
];

const MASTER_BUILDER: PermissionKey[] = [
  'tenant.view',
  'branches.view',
  'projects.view',
  'costing.view',
  'schedule.view',
  'schedule.progress',
  'dailylogs.view',
  'timeclock.clock',
];

/** Roles de obra que nacen con cada empresa. No son de sistema: la empresa puede editarlos o borrarlos. */
export const FIELD_ROLES: readonly (SystemRole & { description: string })[] = [
  {
    name: 'Maestro de obra',
    description: 'Registra avance, bitácora, gastos y horas en las obras asignadas',
    permissions: MASTER_BUILDER,
  },
  {
    name: 'Supervisor',
    description: 'Supervisa las obras asignadas: aprueba horas y gestiona costos y bitácora',
    permissions: [...MASTER_BUILDER, 'timeclock.approve', 'costing.manage', 'dailylogs.manage', 'members.view'],
  },
];
