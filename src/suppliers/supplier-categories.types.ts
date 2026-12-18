export interface SupplierCategoryRow {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** Proveedores que usan la categoría. */
  supplierCount: number;
}

export interface SaveSupplierCategoryInput {
  name: string;
  isActive: boolean;
}
