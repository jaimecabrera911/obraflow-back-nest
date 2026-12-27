import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { RateLimit } from '../ratelimit/rate-limit.decorator.js';
import { Public } from '../security/decorators.js';
import { PublicQuoteBody, type PublicQuoteInput } from './public-quote.schemas.js';
import { PublicQuoteService } from './public-quote.service.js';

/** Formulario público de cotización de una sucursal. */
@Controller('public/quote/:branchCode')
export class PublicQuoteController {
  constructor(private readonly service: PublicQuoteService) {}

  @Public()
  @RateLimit({ scope: 'quote_view', limit: 60, windowMs: 60_000, key: 'ip' })
  @Get()
  branch(@Param('branchCode') branchCode: string) {
    return this.service.branch(branchCode);
  }

  @Public()
  @RateLimit({ scope: 'quote_submit', limit: 5, windowMs: 10 * 60_000, key: 'ip' })
  @Post()
  submit(@Param('branchCode') branchCode: string, @Body(new ZodValidationPipe(PublicQuoteBody)) body: PublicQuoteInput) {
    return this.service.submit(branchCode, body);
  }
}
