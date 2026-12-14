import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import {
  isUniqueViolation,
  isoUtc,
  paginationMeta,
  type PaginationMeta,
  escapeLike,
} from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  CreateMemberBody,
  ListMembersQuery,
  UpdateMemberProfileBody,
} from './members.schemas.js';

export interface RoleRef {
  id: string;
  name: string;
}

export interface MemberItem {
  userId: string;
  name: string;
  email: string | null;
  tipoDocumento?: string | null;
  numeroDocumento?: string | null;
  telefono?: string | null;
  activo?: boolean;
  role: RoleRef;
  joinedAt: string;
}

export interface MemberDetail {
  userId: string;
  name: string;
  email: string | null;
  roleId: string;
  roleName: string;
  isSystemRole: boolean;
  joinedAt: string;
}

export interface MemberFullDetail {
  userId: string;
  name: string;
  email: string | null;
  primerNombre: string | null;
  segundoNombre: string | null;
  primerApellido: string | null;
  segundoApellido: string | null;
  tipoDocumento: string | null;
  numeroDocumento: string | null;
  razonSocial: string | null;
  telefono: string | null;
  matriculaProfesional: string | null;
  especialidad: string | null;
  departamentoId: string | null;
  ciudadId: string | null;
  direccion: string | null;
  firmaUrl: string | null;
  activo: boolean;
  role: RoleRef;
  joinedAt: string;
}

export interface ListMembersResult {
  data: MemberItem[];
  meta: PaginationMeta;
}

interface MemberItemRow {
  user_id: string;
  user_name: string;
  email: string | null;
  tipo_documento?: string | null;
  numero_documento?: string | null;
  telefono?: string | null;
  activo?: boolean;
  role_id: string;
  role_name: string;
  created_at: string;
}

const toMemberItem = (row: MemberItemRow): MemberItem => ({
  userId: row.user_id,
  name: row.user_name,
  email: row.email,
  ...(row.tipo_documento !== undefined
    ? { tipoDocumento: row.tipo_documento }
    : {}),
  ...(row.numero_documento !== undefined
    ? { numeroDocumento: row.numero_documento }
    : {}),
  ...(row.telefono !== undefined ? { telefono: row.telefono } : {}),
  ...(row.activo !== undefined ? { activo: row.activo } : {}),
  role: { id: row.role_id, name: row.role_name },
  joinedAt: isoUtc(row.created_at),
});

/**
 * Equivalente a members.PGRepository. Los alias de columna (user_id, role_id...) evitan que
 * pg pise columnas con el mismo nombre (u.id y ro.id); el SQL es el del Go.
 */
@Injectable()
export class MembersRepository {
  constructor(private readonly db: DatabaseService) {}

  async findMembers(
    tenantId: string,
    query: ListMembersQuery,
  ): Promise<ListMembersResult> {
    const offset = (query.page - 1) * query.limit;
    let total: number;
    let rows: MemberItemRow[];

    if (query.search !== '') {
      const term = `%${escapeLike(query.search)}%`;
      total =
        (
          await this.db.query<{ total: number }>(
            `
          SELECT count(*)::int AS total
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          WHERE m.tenant_id = $1 AND (u.name ILIKE $2 OR u.email ILIKE $2 OR u.numero_documento ILIKE $2 OR u.telefono ILIKE $2)
        `,
            [tenantId, term],
          )
        ).rows[0]?.total ?? 0;

      rows = (
        await this.db.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email,
                 u.tipo_documento, u.numero_documento, u.telefono, u.activo,
                 ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1 AND (u.name ILIKE $2 OR u.email ILIKE $2 OR u.numero_documento ILIKE $2 OR u.telefono ILIKE $2)
          ORDER BY m.created_at, u.name
          LIMIT $3 OFFSET $4
        `,
          [tenantId, term, query.limit, offset],
        )
      ).rows;
    } else {
      total =
        (
          await this.db.query<{ total: number }>(
            'SELECT count(*)::int AS total FROM memberships WHERE tenant_id = $1',
            [tenantId],
          )
        ).rows[0]?.total ?? 0;

      rows = (
        await this.db.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email,
                 u.tipo_documento, u.numero_documento, u.telefono, u.activo,
                 ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1
          ORDER BY m.created_at, u.name
          LIMIT $2 OFFSET $3
        `,
          [tenantId, query.limit, offset],
        )
      ).rows;
    }

    return {
      data: rows.map(toMemberItem),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async findMember(
    tenantId: string,
    userId: string,
  ): Promise<MemberDetail | null> {
    const row = (
      await this.db.query<{
        user_id: string;
        name: string;
        email: string;
        role_id: string;
        role_name: string;
        is_system: boolean;
        created_at: string;
      }>(
        `
        SELECT u.id AS user_id, u.name, u.email, ro.id AS role_id, ro.name AS role_name, ro.is_system, m.created_at
        FROM memberships m
        INNER JOIN users u ON u.id = m.user_id
        INNER JOIN roles ro ON ro.id = m.role_id
        WHERE m.tenant_id = $1 AND m.user_id = $2
      `,
        [tenantId, userId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      name: row.name,
      email: row.email,
      roleId: row.role_id,
      roleName: row.role_name,
      isSystemRole: row.is_system,
      joinedAt: isoUtc(row.created_at),
    };
  }

  async findRole(tenantId: string, roleId: string): Promise<RoleRef | null> {
    const row = (
      await this.db.query<{ id: string; name: string }>(
        'SELECT id, name FROM roles WHERE tenant_id = $1 AND id = $2',
        [tenantId, roleId],
      )
    ).rows[0];
    return row ? { id: row.id, name: row.name } : null;
  }

  updateMemberRole(
    tenantId: string,
    userId: string,
    newRoleId: string,
  ): Promise<MemberItem> {
    return this.db.transaction(async (tx) => {
      await tx.query(
        `
        UPDATE memberships SET role_id = $1, updated_at = $2
        WHERE tenant_id = $3 AND user_id = $4
      `,
        [newRoleId, new Date(), tenantId, userId],
      );

      const row = (
        await tx.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email, ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1 AND m.user_id = $2
        `,
          [tenantId, userId],
        )
      ).rows[0];
      if (!row) throw new Error('members: el miembro actualizado no existe');
      return toMemberItem(row);
    });
  }

  async deleteMember(tenantId: string, userId: string): Promise<void> {
    await this.db.query(
      'DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2',
      [tenantId, userId],
    );
  }

  createMemberWithUser(input: {
    tenantId: string;
    fullName: string;
    passwordHash: string;
    body: CreateMemberBody;
    resetTokenHash: string | null;
    resetExpiresAt: Date | null;
  }): Promise<MemberItem> {
    return this.db.transaction(async (tx) => {
      let userId: string;
      const now = new Date();
      try {
        const res = await tx.query<{ id: string }>(
          `
          INSERT INTO users (
            email, password_hash, name, email_verified_at, last_tenant_id,
            primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
            tipo_documento, numero_documento, razon_social, telefono,
            matricula_profesional, especialidad, departamento_id, ciudad_id,
            direccion, firma_url, activo
          )
          VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, $13,
            $14, $15, $16, $17,
            $18, $19, $20
          )
          RETURNING id
        `,
          [
            input.body.email,
            input.passwordHash,
            input.fullName,
            now,
            input.tenantId,
            input.body.primerNombre,
            input.body.segundoNombre,
            input.body.primerApellido,
            input.body.segundoApellido,
            input.body.tipoDocumento,
            input.body.numeroDocumento,
            input.body.razonSocial,
            input.body.telefono,
            input.body.matriculaProfesional,
            input.body.especialidad,
            input.body.departamentoId,
            input.body.ciudadId,
            input.body.direccion,
            input.body.firmaUrl,
            input.body.activo,
          ],
        );
        userId = res.rows[0].id;
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            'CONFLICT',
            'Ya existe un usuario con ese correo, documento o teléfono',
          );
        }
        throw err;
      }

      await tx.query(
        `INSERT INTO memberships (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [input.tenantId, userId, input.body.roleId],
      );

      if (input.resetTokenHash && input.resetExpiresAt) {
        await tx.query(
          `INSERT INTO one_time_tokens (user_id, type, token_hash, expires_at) VALUES ($1, 'password_reset', $2, $3)`,
          [userId, input.resetTokenHash, input.resetExpiresAt.toISOString()],
        );
      }

      const row = (
        await tx.query<MemberItemRow>(
          `
          SELECT u.id AS user_id, u.name AS user_name, u.email, u.tipo_documento, u.numero_documento, u.telefono, u.activo,
                 ro.id AS role_id, ro.name AS role_name, m.created_at
          FROM memberships m
          INNER JOIN users u ON u.id = m.user_id
          INNER JOIN roles ro ON ro.id = m.role_id
          WHERE m.tenant_id = $1 AND m.user_id = $2
        `,
          [input.tenantId, userId],
        )
      ).rows[0];
      if (!row) throw new Error('members: error al leer el usuario creado');
      return toMemberItem(row);
    });
  }

  async createPasswordResetForMember(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO one_time_tokens (user_id, type, token_hash, expires_at) VALUES ($1, 'password_reset', $2, $3)`,
      [userId, tokenHash, expiresAt.toISOString()],
    );
  }

  async documentTypeExists(code: string): Promise<boolean> {
    const result = await this.db.query(
      'SELECT 1 FROM document_type WHERE code = $1 AND is_active = true',
      [code],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async findMemberProfile(
    tenantId: string,
    userId: string,
  ): Promise<MemberFullDetail | null> {
    const row = (
      await this.db.query<{
        user_id: string;
        name: string;
        email: string | null;
        primer_nombre: string | null;
        segundo_nombre: string | null;
        primer_apellido: string | null;
        segundo_apellido: string | null;
        tipo_documento: string | null;
        numero_documento: string | null;
        razon_social: string | null;
        telefono: string | null;
        matricula_profesional: string | null;
        especialidad: string | null;
        departamento_id: string | null;
        ciudad_id: string | null;
        direccion: string | null;
        firma_url: string | null;
        activo: boolean | null;
        role_id: string;
        role_name: string;
        created_at: string;
      }>(
        `
        SELECT u.id AS user_id, u.name, u.email,
               u.primer_nombre, u.segundo_nombre, u.primer_apellido, u.segundo_apellido,
               u.tipo_documento, u.numero_documento, u.razon_social, u.telefono,
               u.matricula_profesional, u.especialidad, u.departamento_id, u.ciudad_id,
               u.direccion, u.firma_url, u.activo,
               ro.id AS role_id, ro.name AS role_name, m.created_at
        FROM memberships m
        INNER JOIN users u ON u.id = m.user_id
        INNER JOIN roles ro ON ro.id = m.role_id
        WHERE m.tenant_id = $1 AND m.user_id = $2
      `,
        [tenantId, userId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      name: row.name,
      email: row.email,
      primerNombre: row.primer_nombre,
      segundoNombre: row.segundo_nombre,
      primerApellido: row.primer_apellido,
      segundoApellido: row.segundo_apellido,
      tipoDocumento: row.tipo_documento,
      numeroDocumento: row.numero_documento,
      razonSocial: row.razon_social,
      telefono: row.telefono,
      matriculaProfesional: row.matricula_profesional,
      especialidad: row.especialidad,
      departamentoId: row.departamento_id,
      ciudadId: row.ciudad_id,
      direccion: row.direccion,
      firmaUrl: row.firma_url,
      activo: row.activo ?? true,
      role: { id: row.role_id, name: row.role_name },
      joinedAt: isoUtc(row.created_at),
    };
  }

  async updateMemberProfile(input: {
    tenantId: string;
    userId: string;
    fullName: string;
    body: UpdateMemberProfileBody;
  }): Promise<MemberFullDetail> {
    await this.db.transaction(async (tx) => {
      try {
        await tx.query(
          `
          UPDATE users
          SET name = $1,
              primer_nombre = $2,
              segundo_nombre = $3,
              primer_apellido = $4,
              segundo_apellido = $5,
              tipo_documento = $6,
              numero_documento = $7,
              razon_social = $8,
              email = $9,
              telefono = $10,
              matricula_profesional = $11,
              especialidad = $12,
              departamento_id = $13,
              ciudad_id = $14,
              direccion = $15,
              firma_url = $16,
              activo = COALESCE($17, activo),
              updated_at = NOW()
          WHERE id = $18
        `,
          [
            input.fullName,
            input.body.primerNombre,
            input.body.segundoNombre,
            input.body.primerApellido,
            input.body.segundoApellido,
            input.body.tipoDocumento,
            input.body.numeroDocumento,
            input.body.razonSocial,
            input.body.email,
            input.body.telefono,
            input.body.matriculaProfesional,
            input.body.especialidad,
            input.body.departamentoId,
            input.body.ciudadId,
            input.body.direccion,
            input.body.firmaUrl,
            input.body.activo ?? null,
            input.userId,
          ],
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            'CONFLICT',
            'Ya existe un usuario con ese correo, documento o teléfono',
          );
        }
        throw err;
      }

      if (input.body.roleId) {
        await tx.query(
          `UPDATE memberships SET role_id = $1, updated_at = NOW() WHERE tenant_id = $2 AND user_id = $3`,
          [input.body.roleId, input.tenantId, input.userId],
        );
      }

      if (input.body.activo === false) {
        await tx.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [input.userId],
        );
      }
    });

    const updated = await this.findMemberProfile(input.tenantId, input.userId);
    if (!updated) throw new Error('members: el usuario actualizado no existe');
    return updated;
  }

  async updateMemberStatus(
    tenantId: string,
    userId: string,
    activo: boolean,
  ): Promise<MemberItem> {
    await this.db.transaction(async (tx) => {
      await tx.query(
        `UPDATE users SET activo = $1, updated_at = NOW() WHERE id = $2`,
        [activo, userId],
      );
      if (!activo) {
        await tx.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
    });

    const row = (
      await this.db.query<MemberItemRow>(
        `
        SELECT u.id AS user_id, u.name AS user_name, u.email,
               u.tipo_documento, u.numero_documento, u.telefono, u.activo,
               ro.id AS role_id, ro.name AS role_name, m.created_at
        FROM memberships m
        INNER JOIN users u ON u.id = m.user_id
        INNER JOIN roles ro ON ro.id = m.role_id
        WHERE m.tenant_id = $1 AND m.user_id = $2
      `,
        [tenantId, userId],
      )
    ).rows[0];
    if (!row) throw new Error('members: el miembro actualizado no existe');
    return toMemberItem(row);
  }
}
