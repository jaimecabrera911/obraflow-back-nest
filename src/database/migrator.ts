import { readdir, readFile } from 'node:fs/promises';
import type { Pool } from 'pg';

/** Carpeta `migrations/` de la raíz. Funciona igual desde src/database y desde dist/database. */
export const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

/**
 * Aplica los .sql de `dir` en orden lexicográfico, cada uno en su transacción, y registra
 * el nombre en schema_migrations. Devuelve los nombres aplicados en esta ejecución.
 * Equivalente a db.Migrate de Go.
 */
export async function migrate(
  pool: Pool,
  dir: URL = MIGRATIONS_DIR,
): Promise<string[]> {
  await pool.query(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			filename text PRIMARY KEY,
			applied_at timestamp with time zone NOT NULL DEFAULT now()
		)
	`);

  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith('.sql'))
    .map((e) => e.name)
    .sort();

  const applied: string[] = [];
  for (const name of files) {
    const { rows } = await pool.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE filename = $1) AS exists',
      [name],
    );
    if (rows[0].exists) continue;

    const sql = await readFile(new URL(name, dir), 'utf8');
    const client = await pool.connect();
    let step = 'begin';
    try {
      await client.query('BEGIN');
      step = 'execute';
      await client.query(sql);
      step = 'record';
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [name],
      );
      step = 'commit';
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`${step} migration ${name}: ${message}`, { cause: err });
    } finally {
      client.release();
    }
    applied.push(name);
  }
  return applied;
}
