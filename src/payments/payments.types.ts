/** Tipos del módulo de Cobros (proyectos enlazados a presupuesto y abonos del cliente). */

export interface PaymentsProjectRow {
  id: string;
  code: string;
  name: string;
  address: string;
  client_name: string;
  status: string;
  currency: string;
  budget_id: string | null;
}

export interface PaymentsBudgetRow {
  id: string;
  title: string;
  status: string;
  tax_scheme: string;
  admin_percentage: number;
  contingency_percentage: number;
  utility_percentage: number;
  vat_percentage: number;
  chapters: unknown[] | null;
  payment_agreements: unknown[] | null;
  signature: Record<string, unknown> | null;
}

export interface PaymentRow {
  id: string;
  project_id: string;
  amount: number | string;
  method: string;
  paid_on: string;
  reference: string | null;
  bank_id: string | null;
  bank_name: string | null;
  bank_account_id: string | null;
  created_at: string | Date;
  voided_at: string | Date | null;
  void_reason: string | null;
  updated_at: string | Date;
}

export interface PaymentDto {
  id: string;
  projectId: string;
  amount: number;
  method: string;
  date: string;
  reference: string | null;
  bankId: string | null;
  bankName: string | null;
  bankAccountId: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export type MilestoneStatus = 'pending' | 'partial' | 'overdue' | 'collected';

export interface MilestoneView {
  id: string;
  description: string;
  percentage: number;
  expectedAmount: number;
  paidAmount: number;
  balance: number;
  dueDate: string | null;
  dueMode: 'none' | 'signing' | 'date' | 'calendar_days';
  status: MilestoneStatus;
  order: number;
}

export interface PaymentsOverviewProject {
  id: string;
  code: string;
  name: string;
  address: string;
  clientName: string;
  status: string;
  currency: string;
  hasBudget: boolean;
  hasAgreements: boolean;
}

export interface PaymentsOverviewItem {
  project: PaymentsOverviewProject;
  contractTotal: number;
  /** Venta de órdenes de cambio aprobadas, ya incluida en contractTotal. */
  changeOrdersTotal: number;
  totalPaid: number;
  pendingBalance: number;
  overdueAmount: number;
  creditBalance: number;
  progressPercentage: number;
  overdueCount: number;
  nextDueDate: string | null;
  paymentCount: number;
}

export interface PaymentsOverviewResponse {
  items: PaymentsOverviewItem[];
}

export interface PaymentsProjectDetail {
  project: PaymentsOverviewProject;
  contractTotal: number;
  /** Venta de órdenes de cambio aprobadas, ya incluida en contractTotal. */
  changeOrdersTotal: number;
  totalPaid: number;
  pendingBalance: number;
  overdueAmount: number;
  creditBalance: number;
  progressPercentage: number;
  milestones: MilestoneView[];
  payments: PaymentDto[];
}

export interface CreatePaymentInput {
  amount: number;
  method: string;
  date?: string;
  reference?: string | null;
  bankId?: string | null;
  bankAccountId?: string | null;
}

export interface UpdatePaymentInput {
  amount?: number;
  method?: string;
  date?: string;
  reference?: string | null;
  bankId?: string | null;
  bankAccountId?: string | null;
}

export interface PaymentForCalc {
  id: string;
  amount: number;
  date: string;
  createdAt?: string;
  voidedAt?: string | null;
}

export interface PaymentsCalcResult {
  contractTotal: number;
  /** Venta de órdenes de cambio aprobadas, ya incluida en contractTotal. */
  changeOrdersTotal: number;
  totalPaid: number;
  pendingBalance: number;
  overdueAmount: number;
  creditBalance: number;
  progressPercentage: number;
  milestones: MilestoneView[];
  nextDueDate: string | null;
  overdueCount: number;
  hasBudget: boolean;
  usedDefaults: boolean;
  todayIso: string;
}
