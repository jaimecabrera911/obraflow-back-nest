import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { TimeclockRepository } from './timeclock.repository.js';

const EVERY_MS = 10 * 60_000;

/**
 * Cierra turnos olvidados (más de AUTO_CLOSE_HOURS abiertos) cada 10 min. El UPDATE es idempotente, así que
 * varias instancias no se estorban. Se desactiva en pruebas con TIMECLOCK_SWEEPER=off.
 */
@Injectable()
export class TimeclockSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(TimeclockSweeper.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly repo: TimeclockRepository) {}

  onModuleInit(): void {
    if (process.env.TIMECLOCK_SWEEPER === 'off' || process.env.VITEST) return;
    this.timer = setInterval(() => {
      this.repo.closeExpired().catch((err: Error) => this.log.warn(`barrido de turnos falló: ${err.message}`));
    }, EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }
}
