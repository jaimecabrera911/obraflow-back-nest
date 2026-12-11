import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SecurityModule } from '../security/security.module.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsRepository } from './invitations.repository.js';
import { InvitationsService } from './invitations.service.js';

/**
 * Invitaciones (HU-008, HU-009). Importa DatabaseModule, MailModule y SecurityModule (JwtManager
 * para la sesión al aceptar). Sin @Global. No exporta nada.
 */
@Module({
  imports: [DatabaseModule, MailModule, SecurityModule],
  controllers: [InvitationsController],
  providers: [InvitationsService, InvitationsRepository],
})
export class InvitationsModule {}
