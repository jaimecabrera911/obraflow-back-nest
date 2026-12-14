import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { City, Department, DocumentTypeItem } from './locations.types.js';

@Injectable()
export class LocationsRepository {
  constructor(private readonly db: DatabaseService) {}

  async listDepartments(): Promise<Department[]> {
    const { rows } = await this.db.query<Department>(
      'SELECT id, name FROM departments ORDER BY name ASC',
    );
    return rows;
  }

  async listCities(departmentId: string): Promise<City[]> {
    const { rows } = await this.db.query<{
      id: string;
      department_id: string;
      name: string;
    }>(
      'SELECT id, department_id, name FROM cities WHERE department_id = $1 ORDER BY name ASC',
      [departmentId],
    );
    return rows.map((row) => ({
      id: row.id,
      departmentId: row.department_id,
      name: row.name,
    }));
  }

  async cityBelongsToDepartment(cityId: string, departmentId: string): Promise<boolean> {
    const result = await this.db.query(
      'SELECT 1 FROM cities WHERE id = $1 AND department_id = $2',
      [cityId, departmentId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listDocumentTypes(): Promise<DocumentTypeItem[]> {
    const { rows } = await this.db.query<DocumentTypeItem>(
      'SELECT code, name FROM document_type WHERE is_active = true ORDER BY name ASC',
    );
    return rows;
  }
}
