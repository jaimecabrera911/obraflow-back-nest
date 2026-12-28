import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { cleanCommentHtml, hasVisibleText, MAX_COMMENT_HTML } from '../comments/comments.logic.js';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { InternalApprovalBody } from '../portal/portal.schemas.js';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { clientIp } from '../ratelimit/client-key.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { canViewMargins } from '../security/margin-redaction.js';
import { type Closeout, CloseoutService } from './closeout.service.js';

export const CloseoutBody = InternalApprovalBody.extend({
  // Texto plano o HTML del editor enriquecido; el HTML se limpia con las mismas reglas de los comentarios.
  deliveryNotes: z
    .string()
    .trim()
    .max(MAX_COMMENT_HTML, 'El acta es demasiado larga')
    .transform((notes) => {
      if (!notes.startsWith('<')) return notes;
      const html = cleanCommentHtml(notes);
      return hasVisibleText(html) ? html : '';
    })
    .default(''),
  warrantyMonths: z.number().int().min(0).max(120),
});

const PROJECT_ID_MESSAGE = 'El ID del proyecto debe ser un UUID válido';

/** RN-001: sin márgenes la liquidación viaja en 0. */
function view(auth: AuthContext, closeout: Closeout | null) {
  if (!closeout || canViewMargins(auth)) return { closeout };
  return { closeout: { ...closeout, settlement: { contractTotal: 0, paidTotal: 0, pendingTotal: 0 } } };
}

/** Acta de entrega y cierre de la obra. */
@UseGuards(ProjectScopeGuard)
@Controller('crm/projects/:id/closeout')
export class CloseoutController {
  constructor(private readonly service: CloseoutService) {}

  @RequirePermissions('projects.view')
  @Get()
  async get(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    const projectId = parseUuid(id, PROJECT_ID_MESSAGE);
    const closeout = await this.service.get(auth.tenantId, projectId);
    const checklist = await this.service.checklist(auth.tenantId, projectId, canViewMargins(auth));
    return { ...view(auth, closeout), checklist };
  }

  @RequirePermissions('projects.manage')
  @Post()
  async close(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CloseoutBody)) body: z.infer<typeof CloseoutBody>,
    @Req() req: Request,
  ) {
    const closeout = await this.service.close(auth.tenantId, parseUuid(id, PROJECT_ID_MESSAGE), auth.userId, {
      ...body,
      ip: clientIp(req).slice(0, 64),
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 500),
    });
    return view(auth, closeout);
  }
}
