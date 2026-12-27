import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  type PipeTransform,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { parseUuid } from '../../common/http/helpers.js';
import type { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import {
  CREATE_DEAL_JSON_TYPES,
  CreateDealBodySchema,
  JsonBodyTypesPipe,
  KanbanQuerySchema,
  ListDealsQuerySchema,
  MOVE_STAGE_JSON_TYPES,
  MoveStageBodySchema,
  UPDATE_DEAL_JSON_TYPES,
  UpdateDealBodySchema,
  DEAL_MESSAGES,
  type CreateDealBody,
  type KanbanQuery,
  type ListDealsQuery,
  type MoveStageBody,
  type UpdateDealBody,
} from './deals.schemas.js';
import { DealsService } from './deals.service.js';
import { canViewMargins, forViewer } from '../../security/margin-redaction.js';
import { redactDeal, redactDealList, redactKanban } from '../shared/redaction.js';

/** Valida el :id como lo hace httpx.ParseUUID en Go (400 VALIDATION_ERROR, path "id"). */
class DealIdPipe implements PipeTransform<string, string> {
  transform(raw: string): string {
    return parseUuid(raw, DEAL_MESSAGES.dealId);
  }
}

/**
 * Rutas del pipeline de tratos. Las estáticas (`kanban`) van antes que `:id` (Express).
 * Permisos: GET -> crm.deals.view; POST/PATCH -> crm.deals.manage.
 */
@Controller('crm/deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @RequirePermissions('crm.deals.view')
  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListDealsQuerySchema)) query: ListDealsQuery,
  ) {
    return forViewer(auth, await this.deals.listDeals(auth.tenantId, query), redactDealList);
  }

  @RequirePermissions('crm.deals.view')
  @Get('kanban')
  async kanban(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(KanbanQuerySchema)) query: KanbanQuery,
  ) {
    return forViewer(auth, await this.deals.kanban(auth.tenantId, query.branchId), redactKanban);
  }

  @RequirePermissions('crm.deals.manage')
  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(
      new JsonBodyTypesPipe(CREATE_DEAL_JSON_TYPES),
      new ZodValidationPipe(CreateDealBodySchema),
    )
    body: CreateDealBody,
  ) {
    return forViewer(auth, await this.deals.createDeal(auth.tenantId, body), redactDeal);
  }

  @RequirePermissions('crm.deals.view')
  @Get(':id')
  async getById(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
  ) {
    return forViewer(auth, await this.deals.getDealById(auth.tenantId, id), redactDeal);
  }

  @RequirePermissions('crm.deals.manage')
  @Patch(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
    @Body(
      new JsonBodyTypesPipe(UPDATE_DEAL_JSON_TYPES),
      new ZodValidationPipe(UpdateDealBodySchema),
    )
    body: UpdateDealBody,
  ) {
    // RN-001: sin ver el valor estimado tampoco se cambia (llegaría el 0 redactado).
    const changes = canViewMargins(auth) ? body : { ...body, estimatedValue: undefined };
    return forViewer(auth, await this.deals.updateDeal(auth.tenantId, id, changes), redactDeal);
  }

  @RequirePermissions('crm.deals.manage')
  @HttpCode(200)
  @Post(':id/stage')
  async moveStage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
    @Body(
      new JsonBodyTypesPipe(MOVE_STAGE_JSON_TYPES),
      new ZodValidationPipe(MoveStageBodySchema),
    )
    body: MoveStageBody,
  ) {
    const deal = await this.deals.moveStage(auth.tenantId, id, body.stage, body.lostReason);
    return forViewer(auth, deal, redactDeal);
  }
}
