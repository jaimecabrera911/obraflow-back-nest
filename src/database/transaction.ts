import type { Pool, QueryResult, QueryResultRow } from 'pg';

/** Lo que reciben las funciones dentro de una transacción (pool, cliente o transacción). */
export interface DbTx {
  query<R extends QueryResultRow = Record<string, any>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
}

/**
 * BEGIN / COMMIT / ROLLBACK sobre una conexión del pool. Si `fn` falla, intenta ROLLBACK
 * y relanza el error original. Usado por DatabaseService.transaction y por las CLI.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (tx: DbTx) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query('BEGIN');
    const tx: DbTx = { query: (text, values) => client.query(text, values) };
    const result = await fn(tx);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackErr: Error) => {
      releaseError = rollbackErr; // conexión dudosa: se destruye en vez de devolverla al pool
    });
    throw err;
  } finally {
    client.release(releaseError);
  }
}
