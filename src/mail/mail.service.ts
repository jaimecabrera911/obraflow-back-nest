import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import {
  createMailTransport,
  type MailMessage,
  type MailTransport,
} from './transports.js';

export interface MailRecipient {
  name: string;
  email: string;
}

export interface InvitationEmailInput {
  email: string;
  tenantName: string;
  roleName: string;
  /** Token en claro de la invitación. El enlace se construye con APP_URL. */
  token: string;
}

/**
 * Correo de la aplicación. Los métodos sendX replican el comportamiento de los servicios Go:
 * se espera el envío y, si falla, se registra con el mismo mensaje y NO se propaga el error.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: MailTransport;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.transport = createMailTransport(
      config.mailTransport,
      config.smtpUrl,
      config.mailFrom,
      config.smtpTlsInsecure,
    );
  }

  /** Envío bajo nivel (equivale a Mailer.Send de Go). Lanza si falla. */
  send(message: MailMessage): Promise<void> {
    return this.transport.send(message);
  }

  /** Verificación de email tras crear empresa. Enlace: APP_URL/verificar-email?token=... */
  async sendVerificationEmail(
    recipient: MailRecipient,
    token: string,
  ): Promise<void> {
    await this.deliver('No se pudo enviar la verificación', recipient.email, {
      toName: recipient.name,
      toEmail: recipient.email,
      subject: 'Verifica tu email en ObraFlow',
      template: 'verify-email',
      data: {
        Name: recipient.name,
        URL: `${this.config.appUrl}/verificar-email?token=${token}`,
      },
    });
  }

  /** Recuperación de contraseña. Enlace: APP_URL/restablecer-password?token=... */
  async sendPasswordResetEmail(
    recipient: MailRecipient,
    token: string,
  ): Promise<void> {
    await this.sendPasswordResetEmailWithStatus(recipient, token);
  }

  /** Igual que sendPasswordResetEmail, devolviendo si el envío SMTP tuvo éxito y la URL generada. */
  async sendPasswordResetEmailWithStatus(
    recipient: MailRecipient,
    token: string,
  ): Promise<{ sent: boolean; url: string }> {
    const url = `${this.config.appUrl}/restablecer-password?token=${token}`;
    const sent = await this.deliver(
      'No se pudo enviar la recuperación',
      recipient.email,
      {
        toName: recipient.name,
        toEmail: recipient.email,
        subject: 'Restablece tu contraseña en ObraFlow',
        template: 'reset-password',
        data: {
          Name: recipient.name,
          URL: url,
        },
      },
    );
    return { sent: sent && this.config.mailTransport === 'smtp', url };
  }

  /** Invitación a una empresa. Enlace: APP_URL/invitaciones/<token>. Sin nombre de destinatario. */
  async sendInvitationEmail(input: InvitationEmailInput): Promise<void> {
    await this.sendInvitationEmailWithStatus(input);
  }

  /** Igual que sendInvitationEmail, devolviendo si el envío tuvo éxito y la URL generada. */
  async sendInvitationEmailWithStatus(
    input: InvitationEmailInput,
  ): Promise<{ sent: boolean; url: string }> {
    const url = `${this.config.appUrl}/invitaciones/${input.token}`;
    const sent = await this.deliver(
      'No se pudo enviar correo de invitación',
      input.email,
      {
        toEmail: input.email,
        subject: `Invitación a unirte a ${input.tenantName} en ObraFlow`,
        template: 'invitation',
        data: {
          TenantName: input.tenantName,
          RoleName: input.roleName,
          URL: url,
        },
      },
    );
    return { sent: sent && this.config.mailTransport === 'smtp', url };
  }

  private async deliver(
    failure: string,
    email: string,
    message: MailMessage,
  ): Promise<boolean> {
    try {
      await this.transport.send(message);
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `${failure} email=${email} error=${reason}`,
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    }
  }
}
