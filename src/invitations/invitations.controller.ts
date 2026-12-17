import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { RateLimit } from '../ratelimit/rate-limit.decorator.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import {
  CurrentAuth,
  Public,
  RequirePermissions,
} from '../security/decorators.js';
import {
  AcceptInvitationBody,
  type AcceptInvitationBodyInput,
  CreateInvitationBody,
  type CreateInvitationBodyInput,
  UuidParamPipe,
} from './invitations.schemas.js';
import { InvitationsService } from './invitations.service.js';

const INVITATION_ID_MESSAGE = 'El ID de la invitación debe ser un UUID válido';

/**
 * Rutas de invitaciones. Se declaran con la ruta completa (como RegisterRoutes de Go)
 * porque /members/invitations y /invitations/accept no comparten prefijo de controlador.
 */
@Controller()
export class InvitationsController {
  constructor(private readonly service: InvitationsService) {}

  @RateLimit({
    scope: 'tenant-invitations',
    limit: 20,
    windowMs: 60 * 60_000,
    key: 'tenantOrIp',
  })
  @RequirePermissions('members.invite')
  @Post('members/invitations')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateInvitationBody))
    body: CreateInvitationBodyInput,
  ) {
    return this.service.createInvitation(
      auth,
      body.email,
      body.roleId,
      body.area,
    );
  }

  @RequirePermissions('members.view')
  @Get('members/invitations')
  async list(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.listInvitations(auth.tenantId) };
  }

  @HttpCode(204)
  @RequirePermissions('members.invite')
  @Delete('members/invitations/:id')
  async cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(INVITATION_ID_MESSAGE)) id: string,
  ): Promise<void> {
    await this.service.cancelInvitation(auth.tenantId, id);
  }

  /**
   * Público. 201 con la sesión (cuenta nueva) o 200 con el tenant (cuenta existente).
   * Se usa @Res() porque Nest fija el status antes del handler y lo aplicaría al responder.
   */
  @Public()
  @Post('invitations/accept')
  async accept(
    @Body(new ZodValidationPipe(AcceptInvitationBody))
    body: AcceptInvitationBodyInput,
    @Res() res: Response,
  ): Promise<void> {
    const computedName =
      body.name ??
      ([
        body.primerNombre,
        body.segundoNombre,
        body.primerApellido,
        body.segundoApellido,
      ]
        .filter((v): v is string => Boolean(v))
        .join(' ') ||
        null);
    const result = await this.service.acceptInvitation(
      body.token,
      computedName,
      body.password,
      body,
    );
    if (result.status === 'created') {
      res.status(201).json(result.session);
      return;
    }
    res.status(200).json(result.tenant);
  }
}
