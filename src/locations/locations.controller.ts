import { Controller, Get, Query } from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import type { AuthContext } from '../security/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../security/decorators.js';
import { LocationsService } from './locations.service.js';

@Controller('locations')
export class LocationsController {
  constructor(private readonly service: LocationsService) {}

  @RequirePermissions('crm.clients.view')
  @Get('departments')
  listDepartments(@CurrentAuth() _auth: AuthContext) {
    return this.service.listDepartments();
  }

  @RequirePermissions('crm.clients.view')
  @Get('cities')
  listCities(
    @CurrentAuth() _auth: AuthContext,
    @Query('departmentId') rawDepartmentId: string,
  ) {
    const departmentId = parseUuid(rawDepartmentId ?? '', 'El ID del departamento debe ser un UUID válido');
    return this.service.listCities(departmentId);
  }
}
