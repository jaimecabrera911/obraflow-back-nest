import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { writePhotoFile } from '../dailylogs/dailylogs.controller.js';
import { clientIp } from '../ratelimit/client-key.js';
import { RateLimit } from '../ratelimit/rate-limit.decorator.js';
import { Public } from '../security/decorators.js';
import type { SignatureEvidence } from './portal.repository.js';
import {
  PortalFeedbackBody,
  type PortalFeedbackInput,
  PortalSignatureBody,
  type PortalSignatureInput,
} from './portal.schemas.js';
import { PortalService } from './portal.service.js';

const SIGN_LIMIT = { scope: 'portal_sign', limit: 10, windowMs: 10 * 60_000, key: 'ip' } as const;

const FEEDBACK_LIMIT = { scope: 'portal_feedback', limit: 10, windowMs: 10 * 60_000, key: 'ip' } as const;

const evidenceOf = (req: Request, body: PortalSignatureInput): SignatureEvidence => ({
  signerName: body.signerName,
  signerIdNumber: body.signerIdNumber,
  signaturePng: body.signaturePng,
  ip: clientIp(req).slice(0, 64),
  userAgent: String(req.headers['user-agent'] ?? '').slice(0, 500),
});

/** Portal del cliente: sin autenticación, acotado por el token del enlace. */
@Controller('public/portal/:token')
export class PortalPublicController {
  constructor(private readonly service: PortalService) {}

  @Public()
  @RateLimit({ scope: 'portal_view', limit: 60, windowMs: 60_000, key: 'ip', replacesGlobal: true })
  @Get()
  view(@Param('token') token: string) {
    return this.service.view(token);
  }

  @Public()
  @RateLimit({ scope: 'portal_photo', limit: 600, windowMs: 60_000, key: 'ip', replacesGlobal: true })
  @Get('photos/:photoId')
  async photo(@Param('token') token: string, @Param('photoId') photoId: string, @Res() res: Response): Promise<void> {
    const id = parseUuid(photoId, 'El ID de la foto debe ser un UUID válido');
    writePhotoFile(res, await this.service.photo(token, id));
  }

  @Public()
  @RateLimit(SIGN_LIMIT)
  @Post('sign-proposal')
  @HttpCode(200)
  signProposal(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(PortalSignatureBody)) body: PortalSignatureInput,
    @Req() req: Request,
  ) {
    return this.service.signProposal(token, evidenceOf(req, body));
  }

  @Public()
  @RateLimit(SIGN_LIMIT)
  @Post('change-orders/:changeOrderId/sign')
  @HttpCode(200)
  signChangeOrder(
    @Param('token') token: string,
    @Param('changeOrderId') changeOrderId: string,
    @Body(new ZodValidationPipe(PortalSignatureBody)) body: PortalSignatureInput,
    @Req() req: Request,
  ) {
    const id = parseUuid(changeOrderId, 'El ID de la orden de cambio debe ser un UUID válido');
    return this.service.signChangeOrder(token, id, evidenceOf(req, body));
  }

  @Public()
  @RateLimit(FEEDBACK_LIMIT)
  @Post('request-changes')
  @HttpCode(200)
  requestChanges(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(PortalFeedbackBody)) body: PortalFeedbackInput,
  ) {
    return this.service.requestChanges(token, body);
  }

  @Public()
  @RateLimit(FEEDBACK_LIMIT)
  @Post('change-orders/:changeOrderId/reject')
  @HttpCode(200)
  rejectChangeOrder(
    @Param('token') token: string,
    @Param('changeOrderId') changeOrderId: string,
    @Body(new ZodValidationPipe(PortalFeedbackBody)) body: PortalFeedbackInput,
  ) {
    const id = parseUuid(changeOrderId, 'El ID de la orden de cambio debe ser un UUID válido');
    return this.service.rejectChangeOrder(token, id, body);
  }
}
