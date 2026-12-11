import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { JwtManager } from '../crypto/jwt.js';
import { SecurityRepository } from './security.repository.js';

/**
 * Piezas de seguridad. El guard global (SecurityGuard) lo registra AppModule como APP_GUARD
 * para fijar su orden. Sin @Global: los módulos que firman tokens importan este módulo.
 */
@Module({
  imports: [DatabaseModule],
  providers: [JwtManager, SecurityRepository],
  exports: [JwtManager, SecurityRepository],
})
export class SecurityModule {}
