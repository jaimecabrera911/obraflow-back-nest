import { Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { APP_CONFIG } from '../../config/config.js';
import type { AppConfig } from '../../config/config.js';
import { CRM_ASSIGNEE_AREAS } from '../../members/members.schemas.js';
import { DealsRepository } from './deals.repository.js';
import type { ListDealsQuery } from './deals.schemas.js';
import {
  DEAL_STAGE_NAMES,
  DEAL_STAGES,
  type CreateDealInput,
  type DealResponse,
  type KanbanResponse,
  type ListDealsResult,
  type UpdateDealInput,
} from './deals.types.js';

/** Fallback de Go (DefaultCurrency) cuando la configuración viene vacía. */
const FALLBACK_CURRENCY = 'COP';

function assertLostReason(
  stage: string,
  lostReason: string | null | undefined,
): void {
  if (
    stage === 'lost' &&
    (lostReason === null ||
      lostReason === undefined ||
      lostReason.trim() === '')
  ) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'El motivo de pérdida es obligatorio para la etapa lost',
    );
  }
}

@Injectable()
export class DealsService {
  constructor(
    private readonly repo: DealsRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get defaultCurrency(): string {
    return this.config.defaultCurrency || FALLBACK_CURRENCY;
  }

  listDeals(tenantId: string, query: ListDealsQuery): Promise<ListDealsResult> {
    return this.repo.listDeals(tenantId, query);
  }

  getDealById(tenantId: string, id: string): Promise<DealResponse> {
    return this.findDealOrFail(id, tenantId);
  }

  private async assertAssignable(
    tenantId: string,
    userId: string | null | undefined,
  ): Promise<void> {
    if (!userId) return;
    const area = await this.repo.findMemberArea(tenantId, userId);
    if (area === undefined) {
      throw new ApiError(404, 'NOT_FOUND', 'El responsable no es miembro de la empresa');
    }
    if (area === null || !(CRM_ASSIGNEE_AREAS as readonly string[]).includes(area)) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'El responsable debe pertenecer al área de ventas o administrativa',
      );
    }
  }

  async createDeal(
    tenantId: string,
    input: CreateDealInput,
  ): Promise<DealResponse> {
    const client = await this.repo.findClientForTenant(
      input.clientId,
      tenantId,
    );
    if (!client) {
      throw new ApiError(404, 'NOT_FOUND', 'El cliente no existe');
    }

    // Sin branchId, hereda la sucursal del cliente; en ambos casos debe estar activa.
    const branch = await this.resolveActiveBranch(
      tenantId,
      input.branchId ?? client.branchId,
    );

    const stage = input.stage ?? 'prospecting';
    assertLostReason(stage, input.lostReason);
    await this.assertAssignable(tenantId, input.assignedUserId);

    const id = await this.repo.createDeal(tenantId, input, {
      branchId: branch.id,
      stage,
      currency: input.currency ?? this.defaultCurrency,
      estimatedValue: input.estimatedValue ?? 0,
      lostReason: stage === 'lost' ? (input.lostReason ?? null) : null,
    });
    return this.getDealById(tenantId, id);
  }

  async updateDeal(
    tenantId: string,
    id: string,
    input: UpdateDealInput,
  ): Promise<DealResponse> {
    const current = await this.findDealOrFail(id, tenantId);

    if (input.clientId !== undefined) {
      const client = await this.repo.findClientForTenant(
        input.clientId,
        tenantId,
      );
      if (!client) {
        throw new ApiError(404, 'NOT_FOUND', 'El cliente no existe');
      }
    }
    if (input.branchId !== undefined) {
      await this.resolveActiveBranch(tenantId, input.branchId);
    }
    if (input.assignedUserId !== undefined) {
      await this.assertAssignable(tenantId, input.assignedUserId);
    }
    if (input.stage !== undefined) {
      // Si el PATCH no envía lostReason, se usa el motivo ya guardado.
      assertLostReason(input.stage, input.lostReason ?? current.lostReason);
    }

    await this.repo.updateDeal(id, tenantId, input);
    return this.getDealById(tenantId, id);
  }

  async moveStage(
    tenantId: string,
    id: string,
    stage: string,
    lostReason?: string,
  ): Promise<DealResponse> {
    await this.findDealOrFail(id, tenantId);
    assertLostReason(stage, lostReason);
    await this.repo.moveDealStage(
      id,
      tenantId,
      stage,
      stage === 'lost' ? (lostReason ?? null) : null,
    );
    return this.getDealById(tenantId, id);
  }

  /** Tratos agrupados por etapa con conteo y suma del valor estimado (siempre las 7 etapas, en orden). */
  async kanban(tenantId: string, branchId?: string): Promise<KanbanResponse> {
    const deals = await this.repo.listAllDealsForKanban(tenantId, branchId);
    const byStage = new Map<string, DealResponse[]>(
      DEAL_STAGES.map((stage) => [stage, []]),
    );
    for (const deal of deals) {
      // Una etapa desconocida no entra en el tablero (como en Go).
      byStage.get(deal.stage)?.push(deal);
    }

    return {
      stages: DEAL_STAGES.map((key) => {
        const list = byStage.get(key) ?? [];
        return {
          key,
          name: DEAL_STAGE_NAMES[key],
          count: list.length,
          totalEstimatedValue: list.reduce(
            (sum, d) => sum + d.estimatedValue,
            0,
          ),
          deals: list,
        };
      }),
    };
  }

  private async findDealOrFail(
    id: string,
    tenantId: string,
  ): Promise<DealResponse> {
    const deal = await this.repo.findDealById(id, tenantId);
    if (!deal) {
      throw new ApiError(404, 'NOT_FOUND', 'El trato no existe');
    }
    return deal;
  }

  private async resolveActiveBranch(tenantId: string, branchId: string) {
    const branch = await this.repo.findBranchForTenant(branchId, tenantId);
    if (!branch) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'La sucursal no existe');
    }
    if (branch.status !== 'active') {
      throw new ApiError(400, 'BRANCH_INACTIVE', 'La sucursal está inactiva');
    }
    return branch;
  }
}
