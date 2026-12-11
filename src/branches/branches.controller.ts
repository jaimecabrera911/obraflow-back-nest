import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  PipeTransform,
  Post,
  Query,
} from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { BranchesService } from './branches.service.js';
import {
  CreateBranchBody,
  type CreateBranchBodyInput,
  ListBranchesQuery,
  type ListBranchesQueryInput,
  UpdateBranchBody,
  type UpdateBranchBodyInput,
} from './branches.schemas.js';

const ID_MESSAGE = 'El ID debe ser un UUID válido';

/** Valida el :id como UUID (400 VALIDATION_ERROR, path "id"), como httpx.ParseUUID de Go. */
class BranchIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    return parseUuid(value, ID_MESSAGE);
  }
}

/** Rutas bajo /api/v1/branches. El prefijo lo pone configureHttpApp. */
@Controller('branches')
export class BranchesController {
  constructor(private readonly service: BranchesService) {}

  @RequirePermissions('branches.view')
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListBranchesQuery))
    query: ListBranchesQueryInput,
  ) {
    return this.service.list(auth.tenantId, {
      status: query.status,
      search: query.search,
      page: query.page,
      limit: query.limit,
    });
  }

  @RequirePermissions('branches.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(CreateBranchBody)) body: CreateBranchBodyInput,
  ) {
    return this.service.create(auth.tenantId, {
      name: body.name,
      code: body.code,
      address: body.address ?? null,
      city: body.city ?? null,
      phone: body.phone ?? null,
      email: body.email ?? null,
    });
  }

  @RequirePermissions('branches.view')
  @Get(':id')
  getById(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new BranchIdPipe()) id: string,
  ) {
    return this.service.getById(auth.tenantId, id);
  }

  @RequirePermissions('branches.manage')
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new BranchIdPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateBranchBody)) body: UpdateBranchBodyInput,
  ) {
    return this.service.update(auth.tenantId, id, body);
  }

  @RequirePermissions('branches.manage')
  @Post(':id/set-default')
  @HttpCode(200)
  setDefault(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new BranchIdPipe()) id: string,
  ) {
    return this.service.setDefault(auth.tenantId, id);
  }

  @RequirePermissions('branches.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new BranchIdPipe()) id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, id);
  }
}
