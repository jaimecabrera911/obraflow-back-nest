import '../config/load-env.js';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createDisk } from '../storage/app-storage.module.js';
import { FileStore } from '../storage/file-store.service.js';

/**
 * Traslada los binarios guardados en la base (bytea) al almacenamiento S3 y deja solo la clave.
 * Idempotente y reanudable: procesa filas con image_data y sin storage_key, de a una, y vacía
 * image_data solo después de subir el archivo. Uso: `npm run migrate:files` (requiere la migración 0033).
 */
const SOURCES = [
  { table: 'design_photos', folder: 'designs', scope: 'design_id' },
  { table: 'crm_deal_survey_photos', folder: 'surveys', scope: 'deal_id' },
  { table: 'project_expense_receipts', folder: 'receipts', scope: 'project_id' },
  { table: 'project_daily_log_photos', folder: 'daily-logs', scope: 'project_id' },
] as const;

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const store = new FileStore(createDisk());
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  let total = 0;
  try {
    for (const s of SOURCES) {
      let moved = 0;
      for (;;) {
        const { rows } = await pool.query<{ id: string; tenant_id: string; scope: string; content_type: string; image_data: Buffer }>(
          `SELECT id, tenant_id, ${s.scope} AS scope, content_type, image_data FROM ${s.table}
           WHERE image_data IS NOT NULL AND storage_key IS NULL ORDER BY created_at LIMIT 20`,
        );
        if (rows.length === 0) break;
        for (const r of rows) {
          const key = `${r.tenant_id}/${s.folder}/${r.scope}/${randomUUID()}`;
          await store.save(key, r.image_data, r.content_type);
          await pool.query(`UPDATE ${s.table} SET storage_key = $1, image_data = NULL WHERE id = $2`, [key, r.id]);
          moved++;
        }
      }
      process.stdout.write(`${s.table}: ${moved} archivos trasladados\n`);
      total += moved;
    }

    for (;;) {
      const { rows } = await pool.query<{ id: string; content_type: string; logo_data: Buffer }>(
        `SELECT id, logo_content_type AS content_type, logo_data FROM tenants WHERE logo_data IS NOT NULL AND logo_key IS NULL LIMIT 20`,
      );
      if (rows.length === 0) break;
      for (const r of rows) {
        const key = `${r.id}/logo/${randomUUID()}`;
        await store.save(key, r.logo_data, r.content_type);
        await pool.query('UPDATE tenants SET logo_key = $1, logo_data = NULL WHERE id = $2', [key, r.id]);
        total++;
      }
    }
    process.stdout.write(`Total: ${total} archivos en almacenamiento.\n`);
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`migrate:files failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
