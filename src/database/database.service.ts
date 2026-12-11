import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import pg, { Pool, QueryResult, QueryResultRow } from 'pg';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';
import { DbTx, withTransaction } from './transaction.js';

const { types } = pg;

// int8 (COUNT, bigint) -> number, como en el Go (int/int64 en JSON).
types.setTypeParser(20, (value: string) => Number(value));
// timestamptz (1184), timestamp (1114) y date (1082): texto crudo; lo convierte isoUtc().
for (const oid of [1184, 1114, 1082])
  types.setTypeParser(oid, (value: string) => value);

/** Pool de PostgreSQL con los parsers globales. Se crea con DATABASE_URL y se cierra al destruir el módulo. */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool({ connectionString: config.databaseUrl });
    // Error en una conexión ociosa: se registra en vez de tumbar el proceso.
    this.pool.on('error', (err) =>
      this.logger.error('idle database client error', { detail: err.message }),
    );
  }

  /** Ping al arrancar: si la base no responde, el arranque falla (como db.Connect en Go). */
  async onModuleInit(): Promise<void> {
    try {
      await this.pool.query('SELECT 1');
    } catch (err) {
      this.logger.error('database connection failed', {
        detail: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  /** Ejecuta una consulta. Usa `rows[0] ?? null` para "QueryRow con ErrNoRows". */
  query<R extends QueryResultRow = Record<string, any>>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>> {
    return this.pool.query<R>(text, values);
  }

  /** BEGIN / COMMIT, con ROLLBACK si `fn` lanza (se relanza el error original). */
  transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
    return withTransaction(this.pool, fn);
  }
}
