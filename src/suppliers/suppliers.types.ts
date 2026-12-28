import type { ContactData } from '../common/contacts/replace-contacts.js';
export interface SupplierContact {
  id: string;
  name: string;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  isPrimary: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  /** Nombre comercial; `name` es la razón social. */
  tradeName: string | null;
  /** Código de la categoría (material, finish... o uno propio del tenant). */
  category: string;
  categoryId: string | null;
  categoryName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  cityId: string | null;
  cityName: string | null;
  address: string | null;
  documentType: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  bankInfo: string | null;
  notes: string | null;
  isActive: boolean;
  preferredPaymentMethodId: string | null;
  preferredPaymentMethodName: string | null;
  offeringsCount: number;
  contacts: SupplierContact[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveSupplierInput {
  /** Reemplaza la lista completa; undefined = no tocar. */
  contacts?: ContactData[];
  name: string;
  /** undefined al editar = conservar el valor actual. */
  tradeName?: string | null;
  /** Código histórico; se usa si no llega categoryId. */
  category?: string;
  categoryId?: string;
  departmentId: string | null;
  cityId: string | null;
  address: string | null;
  documentType: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  bankInfo: string | null;
  notes: string | null;
  /** undefined al editar = conservar el valor actual; al crear = true. */
  isActive?: boolean;
  /** undefined al editar = conservar el valor actual. */
  preferredPaymentMethodId?: string | null;
}

export interface SupplierListQuery {
  category: string;
  search: string;
  includeInactive: boolean;
}

export interface SupplierOffering {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string | null;
  supplierCategory: string;
  catalogItemId: string;
  itemName: string;
  itemCategory: string;
  itemUnit: string;
  unitPrice: number;
  supplierSku: string | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  minOrderQty: number | null;
  availability: 'in_stock' | 'on_request' | 'out_of_stock';
  stockQuantity: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveOfferingInput {
  catalogItemId: string;
  unitPrice: number;
  supplierSku: string | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  minOrderQty: number | null;
  availability: 'in_stock' | 'on_request' | 'out_of_stock';
  stockQuantity: number | null;
  notes: string | null;
}

export interface SupplierExpenseItem {
  id: string;
  projectId: string;
  projectName: string;
  concept: string;
  category: string;
  amount: number;
  expenseDate: string;
  receiptUrl: string;
}

export interface SupplierExpenseSummary {
  supplierId: string;
  totalSpent: number;
  expenseCount: number;
  expenses: SupplierExpenseItem[];
}
