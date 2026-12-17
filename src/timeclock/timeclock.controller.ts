import { Body, Controller, Get, Header, Param, Post, Put, Patch, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ProjectScopeGuard } from '../projects/project-scope.guard.js';
import { UuidParamPipe } from '../projects/projects.validation.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import type { AuthContext } from '../security/auth-context.js';
import { TimeclockService } from './timeclock.service.js';

const lat = z.number().min(-90).max(90).optional();
const lng = z.number().min(-180).max(180).optional();
const deviceAt = z.string().datetime({ offset: true }).optional();
// ~1 MB decodificado en base64; el servicio valida tipo real y tamaño.
const photoBase64 = z.string().max(1_450_000).optional();

const ClockInBody = z.object({ projectId: z.uuid('El projectId debe ser un UUID válido'), lat, lng, deviceAt, photoBase64 }).strict();
const ClockOutBody = z.object({ lat, lng, deviceAt, photoBase64 }).strict();
const AdjustBody = z
  .object({
    clockInAt: z.string().datetime({ offset: true }).optional(),
    clockOutAt: z.string().datetime({ offset: true }).optional(),
    breakMinutes: z.number().int().min(0).max(600).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const RateBody = z.object({ hourlyCost: z.number().min(0).max(1e9).nullable() }).strict();
const RangeQuery = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  status: z.enum(['open', 'pending', 'approved']).optional(),
  userId: z.uuid().optional(),
});

const PROJECT_MSG = 'El ID del proyecto debe ser un UUID válido';
const ENTRY_MSG = 'El ID del registro debe ser un UUID válido';

@Controller('timeclock')
export class TimeclockController {
  constructor(private readonly service: TimeclockService) {}

  @RequirePermissions('timeclock.clock')
  @Post('clock-in')
  clockIn(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(ClockInBody)) b: z.infer<typeof ClockInBody>) {
    return this.service.clockIn(auth, b.projectId, b);
  }

  @RequirePermissions('timeclock.clock')
  @Post('clock-out')
  clockOut(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(ClockOutBody)) b: z.infer<typeof ClockOutBody>) {
    return this.service.clockOut(auth, b);
  }

  @RequirePermissions('timeclock.clock')
  @Get('open')
  open(@CurrentAuth() auth: AuthContext) {
    return this.service.open(auth);
  }

  @RequirePermissions('timeclock.clock')
  @Get('mine')
  mine(@CurrentAuth() auth: AuthContext, @Query(new ZodValidationPipe(RangeQuery)) q: z.infer<typeof RangeQuery>) {
    return this.service.mine(auth, q);
  }

  @RequirePermissions('timeclock.approve')
  @UseGuards(ProjectScopeGuard)
  @Get('projects/:id/entries')
  byProject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_MSG)) id: string,
    @Query(new ZodValidationPipe(RangeQuery)) q: z.infer<typeof RangeQuery>,
  ) {
    return this.service.byProject(auth, id, q);
  }

  @RequirePermissions('timeclock.approve')
  @UseGuards(ProjectScopeGuard)
  @Get('projects/:id/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="horas.csv"')
  exportCsv(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(PROJECT_MSG)) id: string,
    @Query(new ZodValidationPipe(RangeQuery)) q: z.infer<typeof RangeQuery>,
  ) {
    return this.service.csv(auth, id, q);
  }

  @RequirePermissions('timeclock.costs.view')
  @UseGuards(ProjectScopeGuard)
  @Get('projects/:id/cost')
  cost(@CurrentAuth() auth: AuthContext, @Param('id', new UuidParamPipe(PROJECT_MSG)) id: string) {
    return this.service.cost(auth, id);
  }

  @RequirePermissions('timeclock.approve')
  @Patch('entries/:entryId')
  adjust(
    @CurrentAuth() auth: AuthContext,
    @Param('entryId', new UuidParamPipe(ENTRY_MSG)) entryId: string,
    @Body(new ZodValidationPipe(AdjustBody)) b: z.infer<typeof AdjustBody>,
  ) {
    return this.service.adjust(auth, entryId, {
      clockInAt: b.clockInAt ? new Date(b.clockInAt) : undefined,
      clockOutAt: b.clockOutAt ? new Date(b.clockOutAt) : undefined,
      breakMinutes: b.breakMinutes,
      note: b.note,
    });
  }

  @RequirePermissions('timeclock.approve')
  @Get('entries/:entryId/photo/:kind')
  async photo(
    @CurrentAuth() auth: AuthContext,
    @Param('entryId', new UuidParamPipe(ENTRY_MSG)) entryId: string,
    @Param('kind') kind: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.service.photo(auth, entryId, kind === 'out' ? 'out' : 'in');
    res.set({ 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(file.data, { type: file.contentType });
  }

  @RequirePermissions('timeclock.approve')
  @Post('entries/:entryId/approve')
  approve(@CurrentAuth() auth: AuthContext, @Param('entryId', new UuidParamPipe(ENTRY_MSG)) entryId: string) {
    return this.service.approve(auth, entryId);
  }

  @RequirePermissions('timeclock.costs.view')
  @Get('rates')
  rates(@CurrentAuth() auth: AuthContext) {
    return this.service.rates(auth);
  }

  @RequirePermissions('timeclock.costs.view')
  @Put('rates/:userId')
  setRate(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', new UuidParamPipe('El ID del usuario debe ser un UUID válido')) userId: string,
    @Body(new ZodValidationPipe(RateBody)) b: z.infer<typeof RateBody>,
  ) {
    return this.service.setRate(auth, userId, b.hourlyCost);
  }
}
