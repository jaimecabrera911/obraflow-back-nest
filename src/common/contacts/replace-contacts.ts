import type { DbTx } from '../../database/transaction.js';
import { validationError } from '../http/api-error.js';

export const MAX_CONTACTS = 20;

export interface ContactData {
  /** Presente = contacto existente del mismo dueño; ausente = nuevo. */
  id?: string;
  name: string;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  isPrimary: boolean;
}

const OWNERS = {
  client: { table: 'crm_contacts', column: 'client_id' },
  supplier: { table: 'supplier_contacts', column: 'supplier_id' },
} as const;

/**
 * Deja al dueño exactamente con estos contactos. Debe correr en la transacción que ya escribió (y por
 * tanto bloqueó) la fila del dueño, verificada como del tenant.
 */
export async function replaceContacts(
  tx: DbTx,
  owner: keyof typeof OWNERS,
  ownerId: string,
  contacts: ContactData[],
): Promise<void> {
  const { table, column } = OWNERS[owner];
  const current = await tx.query<{ id: string }>(`SELECT id FROM ${table} WHERE ${column} = $1 FOR UPDATE`, [ownerId]);
  const known = new Set(current.rows.map((row) => row.id));
  const kept: string[] = [];
  for (const { id } of contacts) {
    if (id === undefined) continue;
    if (!known.has(id) || kept.includes(id))
      throw validationError('Datos inválidos', [
        { path: 'contacts', message: 'Hay un contacto que no pertenece a este registro o está repetido' },
      ]);
    kept.push(id);
  }

  await tx.query(`DELETE FROM ${table} WHERE ${column} = $1 AND id <> ALL($2::uuid[])`, [ownerId, kept]);
  // Primero se suelta el principal: así cambiarlo de persona no choca con el índice único.
  await tx.query(`UPDATE ${table} SET is_primary = false WHERE ${column} = $1`, [ownerId]);
  for (const c of contacts) {
    const values = [c.name, c.jobTitle ?? null, c.email ?? null, c.phone ?? null, c.address ?? null, c.isPrimary];
    if (c.id === undefined)
      await tx.query(
        `INSERT INTO ${table} (${column}, name, job_title, email, phone, address, is_primary) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [ownerId, ...values],
      );
    else
      await tx.query(
        `UPDATE ${table} SET name = $3, job_title = $4, email = $5, phone = $6, address = $7, is_primary = $8, updated_at = now()
         WHERE id = $2 AND ${column} = $1`,
        [ownerId, c.id, ...values],
      );
  }
}
