import { Controller, Get, Query } from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';
import type { AuthContext } from '../security/auth-context.js';
import { Public } from '../security/decorators.js';
import { LocationsService } from './locations.service.js';

@Controller('locations')
export class LocationsController {
  constructor(private readonly service: LocationsService) {}

  @Public()
  @Get('departments')
  listDepartments() {
    return this.service.listDepartments();
  }

  @Public()
  @Get('cities')
  listCities(@Query('departmentId') rawDepartmentId: string) {
    const departmentId = parseUuid(rawDepartmentId ?? '', 'El ID del departamento debe ser un UUID válido');
    return this.service.listCities(departmentId);
  }

  @Public()
  @Get('document-types')
  listDocumentTypes() {
    return this.service.listDocumentTypes();
  }
}
