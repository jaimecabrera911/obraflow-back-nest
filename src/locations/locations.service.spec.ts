import { describe, expect, it, vi } from 'vitest';
import { LocationsRepository } from './locations.repository.js';
import { LocationsService } from './locations.service.js';

describe('LocationsService', () => {
  it('rejects a city outside its selected department', async () => {
    const repo = {
      cityBelongsToDepartment: vi.fn().mockResolvedValue(false),
    } as unknown as LocationsRepository;
    const service = new LocationsService(repo);

    await expect(
      service.ensureCityBelongsToDepartment('department-id', 'city-id'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'La ciudad no pertenece al departamento seleccionado',
    });
  });
});
