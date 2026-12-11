import './config/load-env.js'; // debe ser el primer import (ver load-env.ts)
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from '@nestjs/common';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureHttpApp } from './common/http/configure-http.js';
import { AppConfig, invalidKeys, loadConfig } from './config/config.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const HEADER_READ_TIMEOUT_MS = 10_000;

async function bootstrap(): Promise<void> {
  let config: AppConfig;
  try {
    config = loadConfig((key) => process.env[key]);
  } catch (err) {
    // Solo las claves inválidas, nunca los valores.
    new Logger('Bootstrap').error('invalid configuration', {
      keys: invalidKeys(err),
    });
    process.exitCode = 1;
    return;
  }

  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false, // el parser JSON lo configura configureHttpApp
    rawBody: true, // req.rawBody: permite distinguir cuerpo vacío
  });
  configureHttpApp(app);

  await app.listen(config.port);
  app.getHttpServer().headersTimeout = HEADER_READ_TIMEOUT_MS;
  logger.log(
    `ObraFlow API listening (port=${config.port}, env=${config.nodeEnv})`,
  );

  // Cierre ordenado: como srv.Shutdown de Go, con tope de 10 s.
  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`${signal} received, shutting down`);
    const timeout = new Promise<void>((resolve) =>
      setTimeout(resolve, SHUTDOWN_TIMEOUT_MS).unref(),
    );
    await Promise.race([app.close(), timeout]);
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err: unknown) => {
  new Logger('Bootstrap').error('startup failed', {
    detail: err instanceof Error ? err.message : String(err),
  });
  // Observe mantiene vivo el event loop: salimos explícitamente tras vaciar la salida.
  process.stdout.write('', () =>
    process.stderr.write('', () => process.exit(1)),
  );
});
