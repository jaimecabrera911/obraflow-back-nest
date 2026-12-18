import type { CatalogKind } from '../catalog.schemas.js';

export const MAX_GROUP_DEPTH = 3;

export interface CatalogGroup {
  id: string;
  parentId: string | null;
  name: string;
  /** null = aplica a insumos y acabados. */
  kind: CatalogKind | null;
  sortOrder: number;
  isActive: boolean;
  /** Ítems asignados directamente a este nodo. */
  itemCount: number;
}

export interface SaveGroupInput {
  name: string;
  parentId?: string | null;
  kind?: CatalogKind | null;
  sortOrder?: number;
  isActive?: boolean;
}
