import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import {
  escapeLike,
  isoUtc,
  isUniqueViolation,
  paginationMeta,
} from '../common/http/helpers.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  Branch,
  CreateBranchInput,
  ListBranchesQuery,
  ListBranchesResult,
  UpdateBranchInput,
} from './branches.types.js';

const BRANCH_COLUMNS = `id, tenant_id, name, code, is_default, status, address, city, phone, email, created_at, updated_at`;

type BranchRow = {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  is_default: boolean;
  status: 'active' | 'inactive';
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
};

function toBranch(row: BranchRow): Branch {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    code: row.code,
    isDefault: row.is_default,
    status: row.status,
    address: row.address,
    city: row.city,
    phone: row.phone,
    email: row.email,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** Equivalente a PGRepository de internal/branches. Todo el SQL va filtrado por tenant_id. */
@Injectable()
export class BranchesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(
    tenantId: string,
    query: ListBranchesQuery,
  ): Promise<ListBranchesResult> {
    const where = ['tenant_id = $1'];
    const args: unknown[] = [tenantId];

    if (query.status !== undefined) {
      args.push(query.status);
      where.push(`status = $${args.length}`);
    }
    if (query.search !== '') {
      args.push(`%${escapeLike(query.search)}%`);
      where.push(`(name ILIKE $${args.length} OR code ILIKE $${args.length})`);
    }
    const whereSql = where.join(' AND ');

    const count = await this.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM branches WHERE ${whereSql}`,
      args,
    );
    const total = count.rows[0].count;

    const { rows } = await this.db.query<BranchRow>(
      `SELECT ${BRANCH_COLUMNS} FROM branches
		WHERE ${whereSql}
		ORDER BY is_default DESC, name ASC
		LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, query.limit, (query.page - 1) * query.limit],
    );

    return {
      data: rows.map(toBranch),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async findById(id: string, tenantId: string): Promise<Branch | null> {
    const { rows } = await this.db.query<BranchRow>(
      `SELECT ${BRANCH_COLUMNS} FROM branches WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? toBranch(rows[0]) : null;
  }

  async findByCode(code: string, tenantId: string): Promise<Branch | null> {
    const { rows } = await this.db.query<BranchRow>(
      `SELECT ${BRANCH_COLUMNS} FROM branches WHERE code = $1 AND tenant_id = $2`,
      [code, tenantId],
    );
    return rows[0] ? toBranch(rows[0]) : null;
  }

  async create(tenantId: string, input: CreateBranchInput): Promise<Branch> {
    try {
      const { rows } = await this.db.query<BranchRow>(
        `INSERT INTO branches (tenant_id, name, code, address, city, phone, email, is_default, status)
		VALUES ($1, $2, $3, $4, $5, $6, $7, false, 'active')
		RETURNING ${BRANCH_COLUMNS}`,
        [
          tenantId,
          input.name,
          input.code,
          input.address,
          input.city,
          input.phone,
          input.email,
        ],
      );
      return toBranch(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) throw branchCodeAlreadyExists();
      throw err;
    }
  }

  /** Solo SET las columnas con valor (undefined = no tocar). `updated_at` siempre. */
  async update(
    id: string,
    tenantId: string,
    input: UpdateBranchInput,
  ): Promise<Branch | null> {
    const sets = ['updated_at = $1'];
    const args: unknown[] = [new Date()];
    const add = (column: string, value: unknown) => {
      args.push(value);
      sets.push(`${column} = $${args.length}`);
    };

    if (input.name !== undefined) add('name', input.name);
    if (input.code !== undefined) add('code', input.code);
    if (input.status !== undefined) add('status', input.status);
    if (input.address !== undefined) add('address', input.address);
    if (input.city !== undefined) add('city', input.city);
    if (input.phone !== undefined) add('phone', input.phone);
    if (input.email !== undefined) add('email', input.email);

    args.push(id, tenantId);
    try {
      const { rows } = await this.db.query<BranchRow>(
        `UPDATE branches SET ${sets.join(', ')}
		WHERE id = $${args.length - 1} AND tenant_id = $${args.length}
		RETURNING ${BRANCH_COLUMNS}`,
        args,
      );
      return rows[0] ? toBranch(rows[0]) : null;
    } catch (err) {
      if (isUniqueViolation(err)) throw branchCodeAlreadyExists();
      throw err;
    }
  }

  /** Transacción: quita el flag a la sucursal por defecto y lo pone en `id`. */
  async setDefault(id: string, tenantId: string): Promise<Branch> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      await tx.query(
        `UPDATE branches SET is_default = false, updated_at = $1
		WHERE tenant_id = $2 AND is_default = true`,
        [now, tenantId],
      );

      const { rows } = await tx.query<BranchRow>(
        `UPDATE branches SET is_default = true, updated_at = $1
		WHERE id = $2 AND tenant_id = $3
		RETURNING ${BRANCH_COLUMNS}`,
        [now, id, tenantId],
      );
      // Lanzar dentro de la transacción la deshace: no queda sin sucursal por defecto.
      if (!rows[0]) throw branchNotFound();
      return toBranch(rows[0]);
    });
  }

  async delete(id: string, tenantId: string): Promise<void> {
    await this.db.query(
      `DELETE FROM branches WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
  }

  /** Cuenta los clientes que usan la sucursal (igual que el Go). */
  async countReferences(id: string, tenantId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM crm_clients WHERE branch_id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0].count;
  }
}

export function branchNotFound(): ApiError {
  return new ApiError(404, 'NOT_FOUND', 'La sucursal no existe');
}

export function branchCodeAlreadyExists(): ApiError {
  return new ApiError(
    409,
    'BRANCH_CODE_ALREADY_EXISTS',
    'Ya existe una sucursal con ese código',
  );
}
