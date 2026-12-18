import type { TaxRate } from '../taxes/taxes.types.js';
import type {
  CatalogCategory,
  CatalogKind,
  OfferAvailability,
} from './catalog.schemas.js';

/** Oferta de un proveedor para el insumo, tal como la muestra la comparativa del catálogo. */
export interface CatalogOffer {
  offeringId: string;
  supplierId: string;
  supplierName: string;
  supplierSku: string | null;
  leadTimeDays: number | null;
  minOrderQty: number | null;
  availability: OfferAvailability;
  stockQuantity: number | null;
  unitPrice: number;
  isPreferred: boolean;
  isBestPrice: boolean;
  notes: string | null;
}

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
  kind: CatalogKind;
  groupId: string | null;
  /** Grupo raíz. */
  groupName: string | null;
  /** Resto de la ruta bajo el grupo raíz ("Estructura" o "A / B"). */
  subgroup: string | null;
  groupPath: string | null;
  brand: string | null;
  color: string | null;
  finish: string | null;
  swatchHex: string | null;
  offers: CatalogOffer[];
  priceMin: number | null;
  priceMax: number | null;
  /** Precio para presupuestos en pesos y de dónde sale (principal, mejor oferta o referencia). */
  suggestedPrice: number | null;
  priceSource: 'preferred' | 'best' | 'reference' | null;
  priceIncludesTax: boolean;
  taxes: TaxRate[];
  unitCostBeforeTax: number;
  unitCostWithTax: number;
  taxPercentage: number;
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
  /** Opcional: sin ella el insumo no cambia sus impuestos al editar (create: ninguno). */
  taxIds?: string[];
  priceIncludesTax?: boolean;
  /** undefined = conservar al editar; null = borrar. kind por defecto: insumo. */
  kind?: CatalogKind;
  /** Preferido: id de un nodo de catalog_groups. groupName/subgroup siguen aceptándose (buscan o crean). */
  groupId?: string | null;
  groupName?: string | null;
  subgroup?: string | null;
  brand?: string | null;
  color?: string | null;
  finish?: string | null;
  swatchHex?: string | null;
}

export interface CatalogListQuery {
  category: string;
  search: string;
  kind?: string;
  /** Incluye subgrupos. */
  groupId?: string;
  supplierId?: string;
  availability?: string;
}
