import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { ClientsRepository } from '../crm/clients/clients.repository.js';
import { DealsRepository } from '../crm/deals/deals.repository.js';
import { LocationsService } from '../locations/locations.service.js';
import { PublicQuoteRepository, type QuoteBranch } from './public-quote.repository.js';
import type { PublicQuoteInput } from './public-quote.schemas.js';

@Injectable()
export class PublicQuoteService {
  constructor(
    private readonly repo: PublicQuoteRepository,
    private readonly clients: ClientsRepository,
    private readonly deals: DealsRepository,
    private readonly locations: LocationsService,
  ) {}

  async branch(identifier: string): Promise<{ companyName: string; branchName: string }> {
    const { companyName, branchName } = await this.requireBranch(identifier);
    return { companyName, branchName };
  }

  async submit(identifier: string, input: PublicQuoteInput): Promise<{ received: true }> {
    const branch = await this.requireBranch(identifier);
    // Un robot que llena el campo trampa recibe la misma respuesta y no crea nada.
    if (input.website?.trim()) return { received: true };

    await this.locations.ensureCityBelongsToDepartment(input.departmentId, input.cityId);
    const notes = [`Solicitud web · Tipo de proyecto: ${input.projectType}`, input.notes].filter(Boolean).join('\n');
    const city = input.cityId ? await this.repo.cityName(input.cityId) : null;
    const phone = input.phone.replace(/\D/g, '').slice(-10);
    await this.repo.transaction(branch.tenantId, branch.id, phone, async (tx) => {
      // Misma respuesta que la primera vez: no revela si el teléfono ya existía.
      if (await this.repo.hasRecentWebDeal(tx, branch.tenantId, branch.id, phone)) return;
      const clientId = await this.clients.createClient(
        branch.tenantId,
        branch.id,
        {
          name: input.name,
          clientType: 'person',
          phone: input.phone,
          email: input.email,
          address: input.address,
          city,
          departmentId: input.departmentId,
          cityId: input.cityId,
          notes,
          contacts: [],
        },
        tx,
      );
      const dealId = await this.deals.createDeal(
        branch.tenantId,
        { clientId, title: `${input.projectType} · ${input.name}`, notes },
        {
          branchId: branch.id,
          stage: 'prospecting',
          currency: 'COP',
          estimatedValue: Math.round((input.estimatedBudget ?? 0) * 100),
          lostReason: null,
        },
        tx,
      );
      await this.repo.markWebOrigin(tx, branch.tenantId, dealId);
    });
    return { received: true };
  }

  private async requireBranch(identifier: string): Promise<QuoteBranch> {
    const branch = identifier.length <= 64 ? await this.repo.findBranch(identifier) : null;
    if (!branch) throw new ApiError(404, 'NOT_FOUND', 'El enlace no existe o ya no está disponible');
    return branch;
  }
}
