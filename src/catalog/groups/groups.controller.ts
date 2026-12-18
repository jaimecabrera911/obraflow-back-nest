import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { AuthContext } from '../../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../../security/decorators.js';
import {
  parseGroupId,
  SaveGroupBody,
  type SaveGroupBodyInput,
} from './groups.schemas.js';
import { GroupsService } from './groups.service.js';

/** Rutas bajo /api/v1/catalog/groups. Lista plana: el cliente arma el árbol con parentId. */
@Controller('catalog/groups')
export class GroupsController {
  constructor(private readonly service: GroupsService) {}

  @RequirePermissions('catalog.view')
  @Get()
  async list(@CurrentAuth() auth: AuthContext) {
    return { data: await this.service.list(auth.tenantId) };
  }

  @RequirePermissions('catalog.manage')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(SaveGroupBody)) body: SaveGroupBodyInput,
  ) {
    return this.service.create(auth.tenantId, body);
  }

  @RequirePermissions('catalog.manage')
  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(SaveGroupBody)) body: SaveGroupBodyInput,
  ) {
    return this.service.update(auth.tenantId, parseGroupId(id), body);
  }

  @RequirePermissions('catalog.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    await this.service.delete(auth.tenantId, parseGroupId(id));
  }
}
