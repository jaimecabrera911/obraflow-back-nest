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
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListDealsQuerySchema)) query: ListDealsQuery,
  ) {
    return this.deals.listDeals(auth.tenantId, query);
  }

  @RequirePermissions('crm.deals.view')
  @Get('kanban')
  kanban(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(KanbanQuerySchema)) query: KanbanQuery,
  ) {
    return this.deals.kanban(auth.tenantId, query.branchId);
  }

  @RequirePermissions('crm.deals.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(
      new JsonBodyTypesPipe(CREATE_DEAL_JSON_TYPES),
      new ZodValidationPipe(CreateDealBodySchema),
    )
    body: CreateDealBody,
  ) {
    return this.deals.createDeal(auth.tenantId, body);
  }

  @RequirePermissions('crm.deals.view')
  @Get(':id')
  getById(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
  ) {
    return this.deals.getDealById(auth.tenantId, id);
  }

  @RequirePermissions('crm.deals.manage')
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
    @Body(
      new JsonBodyTypesPipe(UPDATE_DEAL_JSON_TYPES),
      new ZodValidationPipe(UpdateDealBodySchema),
    )
    body: UpdateDealBody,
  ) {
    return this.deals.updateDeal(auth.tenantId, id, body);
  }

  @RequirePermissions('crm.deals.manage')
  @HttpCode(200)
  @Post(':id/stage')
  moveStage(
    @CurrentAuth() auth: AuthContext,
    @Param('id', DealIdPipe) id: string,
    @Body(
      new JsonBodyTypesPipe(MOVE_STAGE_JSON_TYPES),
      new ZodValidationPipe(MoveStageBodySchema),
    )
    body: MoveStageBody,
  ) {
    return this.deals.moveStage(auth.tenantId, id, body.stage, body.lostReason);
  }
}
