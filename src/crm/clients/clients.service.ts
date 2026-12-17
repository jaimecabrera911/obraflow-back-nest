import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { paginationMeta } from '../../common/http/helpers.js';
import { LocationsService } from '../../locations/locations.service.js';
import { ClientsRepository } from './clients.repository.js';
import { resolveIdentity } from './clients.identity.js';
import type {
  BranchStatus,
  ClientDetailResponse,
  ClientResponse,
  ContactInput,
  CreateClientInput,
  CrmContact,
  ListClientsQuery,
  ListClientsResult,
  UpdateClientInput,
} from './clients.types.js';

/** Reglas de clientes y contactos (ClientsService de Go). Sin HTTP. */
@Injectable()
export class ClientsService {
  constructor(
    private readonly repo: ClientsRepository,
    private readonly locations: LocationsService,
  ) {}

  async listClients(
    tenantId: string,
    query: ListClientsQuery,
  ): Promise<ListClientsResult> {
    const { clients, total } = await this.repo.listClients(tenantId, query);
    const primaries = await this.repo.findPrimaryContacts(
      clients.map((c) => c.id),
    );
    const primaryByClient = new Map(primaries.map((c) => [c.clientId, c]));

    return {
      data: clients.map((c) => ({
        ...c,
        primaryContact: primaryByClient.get(c.id) ?? null,
      })),
      meta: paginationMeta(query.page, query.limit, total),
    };
  }

  async getClientById(
    tenantId: string,
    id: string,
  ): Promise<ClientDetailResponse> {
    const client = await this.findClientOrFail(tenantId, id);
    const contacts = await this.repo.findContactsByClientId(id);
    return { ...client, contacts };
  }

  async createClient(
    tenantId: string,
    input: CreateClientInput,
  ): Promise<ClientDetailResponse> {
    const branch = await this.resolveActiveBranch(tenantId, input.branchId);
    await this.locations.ensureCityBelongsToDepartment(
      input.departmentId,
      input.cityId,
    );
    const id = await this.repo.createClient(tenantId, branch.id, { ...input, ...resolveIdentity(input) });
    return this.getClientById(tenantId, id);
  }

  async updateClient(
    tenantId: string,
    id: string,
    input: UpdateClientInput,
  ): Promise<ClientDetailResponse> {
    const current = await this.findClientOrFail(tenantId, id);
    let branchId = input.branchId;
    if (branchId !== undefined) {
      const branch = await this.resolveActiveBranch(tenantId, branchId);
      branchId = branch.id;
    }
    await this.locations.ensureCityBelongsToDepartment(
      input.departmentId === undefined ? current.departmentId : input.departmentId,
      input.cityId === undefined ? current.cityId : input.cityId,
    );
    const touchesIdentity =
      input.name !== undefined || input.clientType !== undefined || input.firstName !== undefined || input.lastName !== undefined;
    const identity = touchesIdentity ? resolveIdentity(input, current) : {};
    await this.repo.updateClient(id, tenantId, { ...input, ...identity, branchId });
    return this.getClientById(tenantId, id);
  }

  async addContact(
    tenantId: string,
    clientId: string,
    input: ContactInput,
  ): Promise<CrmContact> {
    await this.findClientOrFail(tenantId, clientId);
    return this.repo.addContact(clientId, input);
  }

  async deleteContact(
    tenantId: string,
    clientId: string,
    contactId: string,
  ): Promise<void> {
    await this.findClientOrFail(tenantId, clientId);
    const deleted = await this.repo.deleteContact(clientId, contactId);
    if (!deleted) {
      throw new ApiError(404, 'NOT_FOUND', 'El contacto no existe');
    }
  }

  private async findClientOrFail(
    tenantId: string,
    id: string,
  ): Promise<ClientResponse> {
    const client = await this.repo.findClientById(id, tenantId);
    if (!client) throw new ApiError(404, 'NOT_FOUND', 'El cliente no existe');
    return client;
  }

  /** Sin branchId: la sucursal por defecto. Con branchId: debe ser del tenant y estar activa. */
  private async resolveActiveBranch(
    tenantId: string,
    branchId: string | undefined,
  ): Promise<BranchStatus> {
    const branch =
      branchId !== undefined
        ? await this.repo.findBranchForTenant(branchId, tenantId)
        : await this.repo.findDefaultBranch(tenantId);
    if (!branch) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'La sucursal no existe');
    }
    if (branch.status !== 'active') {
      throw new ApiError(400, 'BRANCH_INACTIVE', 'La sucursal está inactiva');
    }
    return branch;
  }
}
