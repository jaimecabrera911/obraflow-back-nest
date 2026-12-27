import { Injectable, Logger } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsRepository } from './notifications.repository.js';
import type { NewNotification, NotificationRecipient, NotificationType } from './notifications.types.js';

/** Respuestas del cliente que además se avisan por correo. */
const EMAILED = new Set<NotificationType>(['proposal_signed', 'proposal_changes_requested']);

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly repo: NotificationsRepository,
    private readonly mail: MailService,
  ) {}

  /** Nunca lanza: un aviso que falla no deshace ni rompe la acción que lo originó. */
  async notify(tenantId: string, input: NewNotification): Promise<void> {
    try {
      const recipients = await this.repo.createForMarginViewers(tenantId, input);
      // Sin await: un SMTP lento no retrasa la respuesta.
      if (EMAILED.has(input.type)) void this.email(recipients, input);
    } catch (error) {
      this.logFailure(`aviso ${input.type}`, error);
    }
  }

  /** Aviso dirigido a usuarios concretos, tengan el rol que tengan. Tampoco lanza. */
  async notifyUsers(tenantId: string, userIds: string[], input: NewNotification): Promise<void> {
    if (userIds.length === 0) return;
    try {
      await this.repo.createForUsers(tenantId, userIds, input);
    } catch (error) {
      this.logFailure(`aviso ${input.type}`, error);
    }
  }

  list(tenantId: string, userId: string) {
    return this.repo.list(tenantId, userId);
  }

  async markRead(tenantId: string, userId: string, id: string): Promise<void> {
    if (!(await this.repo.markRead(tenantId, userId, id)))
      throw new ApiError(404, 'NOT_FOUND', 'Notificación no encontrada');
  }

  markAllRead(tenantId: string, userId: string): Promise<void> {
    return this.repo.markAllRead(tenantId, userId);
  }

  private async email(recipients: NotificationRecipient[], input: NewNotification): Promise<void> {
    for (const recipient of recipients) {
      try {
        await this.mail.send({
          toName: recipient.name,
          toEmail: recipient.email,
          subject: `${input.title} - ObraFlow`,
          template: 'notification',
          data: { Name: recipient.name, Title: input.title, Body: input.body },
        });
      } catch (error) {
        this.logFailure(`correo de ${input.type}`, error);
      }
    }
  }

  private logFailure(what: string, error: unknown): void {
    this.logger.error(`No se pudo enviar el ${what}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
