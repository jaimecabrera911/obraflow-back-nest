/** Forma JSON de un proyecto (ProjectResponse de Go). `budgetId` solo aparece cuando hay valor (omitempty). */
export interface ProjectResponse {
  id: string;
  branchId: string;
  clientId: string;
  dealId: string | null;
  budgetId?: string;
  code: string;
  name: string;
  address: string;
  clientName: string;
  clientPhone: string;
  department: string;
  city: string;
  projectType: string;
  assignedUserId: string | null;
  notes: string;
  initialSpaces: string[];
  status: string;
  currency: string;
  initialBudget: number;
  /** Valor de venta del presupuesto aprobado (con AIU/IVA); 0 sin presupuesto aprobado. */
  contractValue: number;
  /** Tiene presupuesto vinculado aprobado o congelado. */
  hasContract: boolean;
  /** Solo en el listado: asignados sin projects.view_all. */
  teamCount?: number;
  budgetItemsCount: number;
  startDate: string | null;
  estimatedEndDate: string | null;
  createdAt: string;
}

export interface BudgetItemResponse {
  id: string;
  position: number;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ProjectBudgetResponse {
  projectId: string;
  code: string;
  currency: string;
  initialBudget: number;
  budgetItems: BudgetItemResponse[];
}

export interface ConvertedProjectResponse {
  project: ProjectResponse;
  deal: { id: string; stage: string; projectId: string };
}

/** Fila de `projects` tal como la devuelve el SELECT/RETURNING de Go. */
export interface ProjectRow {
  team_count?: number;
  id: string;
  branch_id: string;
  client_id: string;
  deal_id: string | null;
  budget_id?: string | null;
  code: string;
  name: string;
  address: string;
  client_name: string;
  client_phone?: string | null;
  department?: string | null;
  city?: string | null;
  project_type?: string | null;
  assigned_user_id?: string | null;
  notes?: string | null;
  initial_spaces?: string[] | null;
  status: string;
  currency: string;
  initial_budget: number;
  start_date: string | null;
  estimated_end_date: string | null;
  created_at: string;
}

/** Entrada de `POST /crm/projects` ya normalizada por el servicio (como CreateDirectProjectInput de Go). */
export interface CreateDirectProjectInput {
  name: string;
  address: string;
  clientName: string;
  dealId: string | null;
  budgetId: string | null;
  code: string | null;
  status: string | null;
  currency: string | null;
  initialBudget: number | null;
  clientPhone: string;
  department: string;
  city: string;
  projectType: string;
  assignedUserId: string | null;
  estimatedEndDate: Date | null;
  notes: string;
  initialSpaces: string[];
}

export interface UpdateProjectInput {
  clientId?: string | null;
  name?: string;
  address?: string;
  clientName?: string;
  clientPhone?: string;
  department?: string;
  city?: string;
  projectType?: string;
  assignedUserId?: string | null;
  status?: string;
  initialBudget?: number;
  estimatedEndDate?: Date | null;
  notes?: string;
}

/** Entrada de la conversión ya validada (como ConvertDealInput de Go). */
export interface ConvertDealInput {
  projectCode: string;
  projectName: string | null;
  startDate: Date | null;
  estimatedEndDate: Date | null;
}

export interface DealRecord {
  id: string;
  branchId: string;
  clientId: string;
  title: string;
  projectId: string | null;
}

export interface ApprovedQuoteItem {
  id: string;
  position: number;
  category: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ApprovedQuote {
  currency: string;
  total: number;
  items: ApprovedQuoteItem[];
}
