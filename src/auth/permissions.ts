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
    key: 'projects.view',
    group: 'projects',
    description: 'Ver obras y su presupuesto base',
  },
  {
    key: 'projects.create',
    group: 'projects',
    description: 'Convertir tratos ganados en obras y crear proyectos',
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
  {
    name: 'admin',
    permissions: [
      'tenant.view',
      'members.view',
      'members.invite',
      'members.update_role',
      'members.remove',
      'roles.view',
      'roles.manage',
      'branches.view',
      'branches.manage',
      'crm.clients.view',
      'crm.clients.manage',
      'crm.deals.view',
      'crm.deals.manage',
      'crm.quotes.view',
      'crm.quotes.manage',
      'crm.activities.view',
      'crm.activities.manage',
      'projects.view',
      'projects.create',
    ],
  },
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
      'projects.view',
    ],
  },
];
