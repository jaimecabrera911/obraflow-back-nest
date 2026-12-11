/** Usuario autenticado, tenant activo, sesión, rol y permisos. Lo rellena SecurityGuard. */
export class AuthContext {
  constructor(
    readonly userId: string,
    readonly tenantId: string,
    readonly sessionId: string,
    readonly roleId: string,
    readonly permissions: Set<string>,
  ) {}

  hasPermission(key: string): boolean {
    return this.permissions.has(key);
  }
}
