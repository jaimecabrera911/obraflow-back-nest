import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth } from '../security/decorators.js';
import { NotificationsService } from './notifications.service.js';

/** Bandeja del usuario autenticado: cada quien solo ve y marca las suyas. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  list(@CurrentAuth() auth: AuthContext) {
    return this.service.list(auth.tenantId, auth.userId);
  }

  @Post('read-all')
  @HttpCode(204)
  readAll(@CurrentAuth() auth: AuthContext): Promise<void> {
    return this.service.markAllRead(auth.tenantId, auth.userId);
  }

  @Post(':id/read')
  @HttpCode(204)
  read(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.service.markRead(auth.tenantId, auth.userId, parseUuid(id, 'El ID de la notificación debe ser un UUID válido'));
  }
}
