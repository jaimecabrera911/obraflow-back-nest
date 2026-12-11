import type { CatalogCategory } from './catalog.schemas.js';

/** Equivalente a CatalogItemResponse de Go. code/suggestedSupplier/notes son NULL o texto. */
export interface CatalogItem {
  id: string;
  code: string | null;
  name: string;
  category: CatalogCategory;
  unit: string;
  unitCost: number;
  suggestedSupplier: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Equivalente a SaveCatalogItemInput de Go. `id` solo al crear. */
export interface SaveCatalogItemInput {
  id?: string;
  code: string | null;
  name: string;
  category: CatalogCategory;
  unit: string;
  unitCost: number;
  suggestedSupplier: string | null;
  notes: string | null;
}

export interface CatalogListQuery {
  category: string;
  search: string;
}
