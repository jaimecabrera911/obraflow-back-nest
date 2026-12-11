import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SecurityModule } from '../security/security.module.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';

/** Dominio auth (/auth/*). Importa DatabaseModule, SecurityModule (JwtManager) y MailModule. Sin @Global. */
@Module({
  imports: [DatabaseModule, SecurityModule, MailModule],
  controllers: [AuthController],
  providers: [AuthService, AuthRepository],
})
export class AuthModule {}
