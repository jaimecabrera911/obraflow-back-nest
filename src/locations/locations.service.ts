import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/http/api-error.js';
import { LocationsRepository } from './locations.repository.js';
import type { City, Department } from './locations.types.js';

@Injectable()
export class LocationsService {
  constructor(private readonly repo: LocationsRepository) {}

  listDepartments(): Promise<Department[]> {
    return this.repo.listDepartments();
  }

  listCities(departmentId: string): Promise<City[]> {
    return this.repo.listCities(departmentId);
  }

  async ensureCityBelongsToDepartment(
    departmentId: string | null | undefined,
    cityId: string | null | undefined,
  ): Promise<void> {
    if (departmentId == null && cityId == null) return;
    if (departmentId == null || cityId == null) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Debe seleccionar departamento y ciudad',
      );
    }
    if (!(await this.repo.cityBelongsToDepartment(cityId, departmentId))) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'La ciudad no pertenece al departamento seleccionado',
      );
    }
  }
}
