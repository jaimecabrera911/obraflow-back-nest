import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';

/**
 * Correo saliente (file o smtp según MAIL_TRANSPORT). Sin @Global(): los módulos que envían
 * correo lo importan. MailService necesita APP_CONFIG en el contexto del módulo.
 */
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
