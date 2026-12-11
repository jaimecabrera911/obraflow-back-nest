import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig, loadConfig } from './config.js';

/** Expone APP_CONFIG en toda la aplicación. Lanza al arrancar si la configuración no es válida. */
@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): AppConfig => loadConfig((key) => process.env[key]),
    },
  ],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
