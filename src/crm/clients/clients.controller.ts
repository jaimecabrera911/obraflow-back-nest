import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { parseUuid } from '../../common/http/helpers.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import { UuidParamPipe } from '../shared/validation.js';
import {
  ContactSchema,
  CreateClientSchema,
  ListClientsQuerySchema,
  UpdateClientSchema,
} from './clients.schemas.js';
import type {
  ContactBody,
  CreateClientBody,
  ListClientsQueryInput,
  UpdateClientBody,
} from './clients.schemas.js';
import { ClientsService } from './clients.service.js';
import type {
  ClientDetailResponse,
  CrmContact,
  ListClientsResult,
} from './clients.types.js';

const CLIENT_ID_MESSAGE = 'El ID debe ser un UUID válido';
const CONTACT_ID_MESSAGE = 'El ID del contacto debe ser un UUID válido';

/** Rutas de clientes y contactos. Solo HTTP: las reglas están en ClientsService. */
@Controller('crm/clients')
export class ClientsController {
  constructor(private readonly service: ClientsService) {}

  @RequirePermissions('crm.clients.view')
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListClientsQuerySchema))
    query: ListClientsQueryInput,
  ): Promise<ListClientsResult> {
    return this.service.listClients(auth.tenantId, query);
  }

  @RequirePermissions('crm.clients.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateClientSchema)) body: CreateClientBody,
  ): Promise<ClientDetailResponse> {
    return this.service.createClient(auth.tenantId, body);
  }

  @RequirePermissions('crm.clients.view')
  @Get(':id')
  getById(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(CLIENT_ID_MESSAGE)) id: string,
  ): Promise<ClientDetailResponse> {
    return this.service.getClientById(auth.tenantId, id);
  }

  // Con cuerpo, el ID se valida dentro del handler: Nest ejecuta el pipe del @Body antes que el
  // del @Param, y Go responde primero el error del ID.
  @RequirePermissions('crm.clients.manage')
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') rawId: string,
    @Body() rawBody: unknown,
  ): Promise<ClientDetailResponse> {
    const id = parseUuid(rawId, CLIENT_ID_MESSAGE);
    const body = new ZodValidationPipe(UpdateClientSchema).transform(
      rawBody,
    ) as UpdateClientBody;
    return this.service.updateClient(auth.tenantId, id, body);
  }

  @RequirePermissions('crm.clients.manage')
  @Post(':id/contacts')
  addContact(
    @CurrentAuth() auth: AuthContext,
    @Param('id') rawId: string,
    @Body() rawBody: unknown,
  ): Promise<CrmContact> {
    const id = parseUuid(rawId, CLIENT_ID_MESSAGE);
    const body = new ZodValidationPipe(ContactSchema).transform(
      rawBody,
    ) as ContactBody;
    return this.service.addContact(auth.tenantId, id, body);
  }

  @RequirePermissions('crm.clients.manage')
  @Delete(':id/contacts/:contactId')
  @HttpCode(204)
  async deleteContact(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new UuidParamPipe(CLIENT_ID_MESSAGE)) id: string,
    @Param('contactId', new UuidParamPipe(CONTACT_ID_MESSAGE))
    contactId: string,
  ): Promise<void> {
    await this.service.deleteContact(auth.tenantId, id, contactId);
  }
}
