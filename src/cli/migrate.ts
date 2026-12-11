import '../config/load-env.js';
import pg from 'pg';
import { migrate } from '../database/migrator.js';

/** Equivalente a cmd/migrate/main.go. Solo necesita DATABASE_URL. */
async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    process.stderr.write('DATABASE_URL is required\n');
    process.exitCode = 1;
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    try {
      await pool.query('SELECT 1');
    } catch (err) {
      process.stderr.write(`connect database: ${(err as Error).message}\n`);
      process.exitCode = 1;
      return;
    }

    let applied: string[];
    try {
      applied = await migrate(pool);
    } catch (err) {
      process.stderr.write(`migrate failed: ${(err as Error).message}\n`);
      process.exitCode = 1;
      return;
    }

    if (applied.length === 0) {
      process.stdout.write('No pending migrations.\n');
      return;
    }
    for (const name of applied)
      process.stdout.write(`Applied migration: ${name}\n`);
  } finally {
    await pool.end();
  }
}

await main();
