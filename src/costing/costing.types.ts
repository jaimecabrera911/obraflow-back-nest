export type ExpenseApprovalStatus = 'approved' | 'pending' | 'rejected';

/** Categorías válidas de gasto (validExpenseCategories en Go). */
export const EXPENSE_CATEGORIES = [
  'material',
  'labor',
  'equipment',
  'subcontract',
] as const;

/** Tope del comprobante: 2 MiB (maxExpenseReceiptBytes en Go). */
export const EXPENSE_RECEIPT_MAX_BYTES = 2 << 20;

export interface CostingChapter {
  id: string;
  name: string;
  orderIndex: number;
  baseCost: number;
  changeOrdersCost: number;
  currentBudget: number;
  actualSpent: number;
  variance: number;
  utilizationPct: number;
  status: string;
}

export interface Expense {
  approvalStatus: ExpenseApprovalStatus;
  id: string;
  projectId: string;
  chapterId: string | null;
  /** Partida del presupuesto vinculado (los ids de partida del presupuesto son texto). */
  budgetItemId?: string;
  concept: string;
  category: string;
  registeredBy: string;
  amount: number;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxPercentage: number;
  receiptUrl: string;
  /** Ausente cuando no hay proveedor del directorio. */
  supplierId?: string;
  vendor: string;
  date: string;
  /** Ausente cuando es null (`omitempty` en Go). */
  notes?: string;
  createdAt: string;
}

export interface ChangeOrder {
  /** Motivo del rechazo del cliente; se omite si no hay. */
  rejectionComment?: string;
  id: string;
  projectId: string;
  chapterId: string | null;
  title: string;
  description: string;
  costAmount: number;
  saleAmount: number;
  status: string;
  requestedBy: string;
  /** Ausentes cuando son null (`omitempty` en Go). */
  approvedAt?: string;
  clientSignature?: string;
  createdAt: string;
}

export interface ExpenseReceipt {
  id: string;
  projectId: string;
  url: string;
  contentType: string;
  fileSize: number;
  createdAt: string;
}

export interface ExpenseReceiptFile {
  contentType: string;
  data: Buffer;
}

export interface CostingSummary {
  totalBudget: number;
  totalSpent: number;
  /** Gastos por aprobar; no cuentan en totalSpent. */
  pendingSpent: number;
  remaining: number;
  utilizationPct: number;
}

export interface ProjectCosting {
  projectId: string;
  chapters: CostingChapter[];
  expenses: Expense[];
  changeOrders: ChangeOrder[];
  summary: CostingSummary;
}

export interface CreateChapterInput {
  name: string;
  baseCost: number;
  orderIndex: number | null;
}

export interface CreateExpenseInput {
  chapterId: string | null;
  budgetItemId?: string | null;
  concept: string;
  category: string;
  registeredBy: string;
  amount: number;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  taxPercentage?: number;
  receiptUrl: string;
  supplierId?: string | null;
  vendor: string;
  date: string;
  notes: string | null;
  clientRequestId?: string | null;
}

/** Evidencia de la firma del cliente en una orden de cambio. */
export interface ChangeOrderSignature {
  signerName: string;
  signerIdNumber: string;
  signaturePng: string;
  ip: string;
  userAgent: string;
}

export interface CreateChangeOrderInput {
  chapterId: string | null;
  title: string;
  description: string;
  costAmount: number;
  saleAmount: number;
  requestedBy: string;
}
