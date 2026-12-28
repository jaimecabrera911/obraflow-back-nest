import type { DbTx } from '../../database/transaction.js';
import { Injectable } from '@nestjs/common';
import { MAX_CONTACTS, replaceContacts } from '../../common/contacts/replace-contacts.js';
import { ApiError, validationError } from '../../common/http/api-error.js';
import {
  escapeLike,
  isUniqueViolation,
  isoUtc,
} from '../../common/http/helpers.js';
import { DatabaseService } from '../../database/database.service.js';
import type {
  BranchStatus,
  ClientResponse,
  ContactInput,
  CreateClientInput,
  CrmContact,
  ListClientsQuery,
  UpdateClientInput,
} from './clients.types.js';

const TAX_ID_CONFLICT_MESSAGE =
  'Ya existe un cliente activo con ese identificador fiscal';

/** Fila de clientes con su sucursal (clientSelectSQL de Go). Alias para no chocar los "id". */
const CLIENT_SELECT_SQL = `
		SELECT c.id, c.branch_id, c.name, c.client_type, c.document_type, c.first_name, c.last_name, c.tax_id, c.email, c.phone, c.address, c.city, c.department_id, c.city_id, c.notes, c.status,
		       c.created_at, c.updated_at, b.id AS branch_ref_id, b.name AS branch_name, b.code AS branch_code,
		       (SELECT count(*)::int FROM crm_deals d WHERE d.client_id = c.id) AS deals_count
		FROM crm_clients c
		INNER JOIN branches b ON b.id = c.branch_id
	`;

interface ClientRow {
  id: string;
  branch_id: string;
  name: string;
  client_type: 'person' | 'company';
  document_type: string | null;
  first_name: string | null;
  last_name: string | null;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  department_id: string | null;
  city_id: string | null;
  notes: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  branch_ref_id: string;
  branch_name: string;
  branch_code: string;
  deals_count: number;
}

interface ContactRow {
  id: string;
  client_id: string;
  name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

function mapClient(row: ClientRow): ClientResponse {
  return {
    id: row.id,
    branchId: row.branch_id,
    branch: {
      id: row.branch_ref_id,
      name: row.branch_name,
      code: row.branch_code,
    },
    name: row.name,
    clientType: row.client_type,
    documentType: row.document_type,
    firstName: row.first_name,
    lastName: row.last_name,
    taxId: row.tax_id,
    email: row.email,
    phone: row.phone,
    address: row.address,
    city: row.city,
    departmentId: row.department_id,
    cityId: row.city_id,
    notes: row.notes,
    status: row.status,
    dealsCount: row.deals_count,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

function mapContact(row: ContactRow): CrmContact {
  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    jobTitle: row.job_title,
    email: row.email,
    phone: row.phone,
    address: row.address ?? null,
    isPrimary: row.is_primary,
    createdAt: isoUtc(row.created_at),
    updatedAt: isoUtc(row.updated_at),
  };
}

/** SQL de crm_clients y crm_contacts. Mismas consultas que PGClientsRepository de Go. */
@Injectable()
export class ClientsRepository {
  constructor(private readonly db: DatabaseService) {}

  async findBranchForTenant(
    branchId: string,
    tenantId: string,
  ): Promise<BranchStatus | null> {
    const { rows } = await this.db.query<BranchStatus>(
      'SELECT id, status FROM branches WHERE id = $1 AND tenant_id = $2',
      [branchId, tenantId],
    );
    return rows[0] ?? null;
  }

  async findDefaultBranch(tenantId: string): Promise<BranchStatus | null> {
    const { rows } = await this.db.query<BranchStatus>(
      'SELECT id, status FROM branches WHERE tenant_id = $1 AND is_default = true',
      [tenantId],
    );
    return rows[0] ?? null;
  }

  async listClients(
    tenantId: string,
    query: ListClientsQuery,
  ): Promise<{ clients: ClientResponse[]; total: number }> {
    const where = ['c.tenant_id = $1'];
    const args: unknown[] = [tenantId];
    let argIdx = 2;

    if (query.branchId) {
      where.push(`c.branch_id = $${argIdx}`);
      args.push(query.branchId);
      argIdx++;
    }
    if (query.status) {
      where.push(`c.status = $${argIdx}`);
      args.push(query.status);
      argIdx++;
    }
    if (query.search) {
      where.push(
        `(c.name ILIKE $${argIdx} OR c.tax_id ILIKE $${argIdx} OR c.email ILIKE $${argIdx})`,
      );
      args.push(`%${escapeLike(query.search)}%`);
      argIdx++;
    }
    const whereSql = where.join(' AND ');

    const count = await this.db.query<{ count: number }>(
      `SELECT count(*)::int FROM crm_clients c WHERE ${whereSql}`,
      args,
    );
    const total = count.rows[0]?.count ?? 0;

    const { rows } = await this.db.query<ClientRow>(
      `${CLIENT_SELECT_SQL} WHERE ${whereSql}
			ORDER BY c.name ASC, c.created_at DESC
			LIMIT $${argIdx} OFFSET $${argIdx + 1}`,
      [...args, query.limit, (query.page - 1) * query.limit],
    );
    return { clients: rows.map(mapClient), total };
  }

  async findClientById(
    id: string,
    tenantId: string,
  ): Promise<ClientResponse | null> {
    const { rows } = await this.db.query<ClientRow>(
      `${CLIENT_SELECT_SQL} WHERE c.id = $1 AND c.tenant_id = $2`,
      [id, tenantId],
    );
    return rows[0] ? mapClient(rows[0]) : null;
  }

  async findPrimaryContacts(clientIds: string[]): Promise<CrmContact[]> {
    if (clientIds.length === 0) return [];
    const { rows } = await this.db.query<ContactRow>(
      `SELECT id, client_id, name, job_title, email, phone, address, is_primary, created_at, updated_at
			FROM crm_contacts
			WHERE client_id = ANY($1::uuid[]) AND is_primary = true`,
      [clientIds],
    );
    return rows.map(mapContact);
  }

  async findContactsByClientId(clientId: string): Promise<CrmContact[]> {
    const { rows } = await this.db.query<ContactRow>(
      `SELECT id, client_id, name, job_title, email, phone, address, is_primary, created_at, updated_at
			FROM crm_contacts
			WHERE client_id = $1
			ORDER BY is_primary DESC, name ASC`,
      [clientId],
    );
    return rows.map(mapContact);
  }

  /** Cliente y contactos en una transacción. 409 TAX_ID_ALREADY_EXISTS si el taxId ya está en uso. */
  async createClient(
    tenantId: string,
    branchId: string,
    input: CreateClientInput,
    outer?: DbTx,
  ): Promise<string> {
    const run = async (tx: DbTx): Promise<string> => {
      let clientId: string;
      try {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO crm_clients (tenant_id, branch_id, name, client_type, first_name, last_name, tax_id, email, phone, address, city, department_id, city_id, notes, document_type)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
			RETURNING id`,
          [
            tenantId,
            branchId,
            input.name,
            input.clientType ?? 'person',
            input.firstName ?? null,
            input.lastName ?? null,
            input.taxId ?? null,
            input.email ?? null,
            input.phone ?? null,
            input.address ?? null,
            input.city ?? null,
            input.departmentId ?? null,
            input.cityId ?? null,
            input.notes ?? null,
            input.documentType ?? null,
          ],
        );
        clientId = rows[0].id;
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            'TAX_ID_ALREADY_EXISTS',
            TAX_ID_CONFLICT_MESSAGE,
          );
        }
        throw err;
      }

      for (const ct of input.contacts) {
        await tx.query(
          `INSERT INTO crm_contacts (client_id, name, job_title, email, phone, is_primary, address)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            clientId,
            ct.name,
            ct.jobTitle ?? null,
            ct.email ?? null,
            ct.phone ?? null,
            ct.isPrimary,
            ct.address ?? null,
          ],
        );
      }
      return clientId;
    };
    return outer ? run(outer) : this.db.transaction(run);
  }

  /** UPDATE solo de las columnas enviadas (undefined = no tocar). */
  async updateClient(
    id: string,
    tenantId: string,
    input: UpdateClientInput,
  ): Promise<void> {
    const sets = ['updated_at = $1'];
    const args: unknown[] = [new Date()];
    let argIdx = 2;
    const add = (column: string, value: unknown) => {
      sets.push(`${column} = $${argIdx}`);
      args.push(value);
      argIdx++;
    };

    if (input.branchId !== undefined) add('branch_id', input.branchId);
    if (input.name !== undefined) add('name', input.name);
    if (input.clientType !== undefined) add('client_type', input.clientType);
    if (input.documentType !== undefined) add('document_type', input.documentType);
    if (input.firstName !== undefined) add('first_name', input.firstName);
    if (input.lastName !== undefined) add('last_name', input.lastName);
    if (input.taxId !== undefined) add('tax_id', input.taxId);
    if (input.email !== undefined) add('email', input.email);
    if (input.phone !== undefined) add('phone', input.phone);
    if (input.address !== undefined) add('address', input.address);
    if (input.city !== undefined) add('city', input.city);
    if (input.departmentId !== undefined) add('department_id', input.departmentId);
    if (input.cityId !== undefined) add('city_id', input.cityId);
    if (input.notes !== undefined) add('notes', input.notes);

    args.push(id, tenantId);
    const sql = `UPDATE crm_clients SET ${sets.join(', ')} WHERE id = $${argIdx} AND tenant_id = $${argIdx + 1}`;
    const { contacts } = input;
    try {
      if (contacts === undefined) await this.db.query(sql, args);
      else
        await this.db.transaction(async (tx) => {
          const { rowCount } = await tx.query(sql, args);
          if (rowCount) await replaceContacts(tx, 'client', id, contacts);
        });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiError(
          409,
          'TAX_ID_ALREADY_EXISTS',
          TAX_ID_CONFLICT_MESSAGE,
        );
      }
      throw err;
    }
  }

  /** Si el contacto es principal, desmarca el anterior en la misma transacción. */
  async addContact(clientId: string, input: ContactInput): Promise<CrmContact> {
    return this.db.transaction(async (tx) => {
      if (input.isPrimary) {
        await tx.query(
          `UPDATE crm_contacts SET is_primary = false, updated_at = $1
			WHERE client_id = $2 AND is_primary = true`,
          [new Date(), clientId],
        );
      }

      const { rows } = await tx.query<ContactRow>(
        `INSERT INTO crm_contacts (client_id, name, job_title, email, phone, is_primary, address)
			SELECT $1::uuid, $2::text, $3::text, $4::citext, $5::text, $6::boolean, $7::text
			WHERE (SELECT count(*) FROM crm_contacts WHERE client_id = $1::uuid) < ${MAX_CONTACTS}
			RETURNING id, client_id, name, job_title, email, phone, address, is_primary, created_at, updated_at`,
        [
          clientId,
          input.name,
          input.jobTitle ?? null,
          input.email ?? null,
          input.phone ?? null,
          input.isPrimary,
          input.address ?? null,
        ],
      );
      if (!rows[0])
        throw validationError('Datos inválidos', [{ path: 'contacts', message: `Máximo ${MAX_CONTACTS} contactos` }]);
      return mapContact(rows[0]);
    });
  }

  async deleteContact(clientId: string, contactId: string): Promise<boolean> {
    const result = await this.db.query(
      'DELETE FROM crm_contacts WHERE id = $1 AND client_id = $2',
      [contactId, clientId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
