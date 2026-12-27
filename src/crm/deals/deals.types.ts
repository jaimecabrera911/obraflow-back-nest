import type { PaginationMeta } from '../../common/http/helpers.js';

/** Etapas del pipeline en el mismo orden que DealStages de Go. */
export const DEAL_STAGES = [
  'prospecting',
  'site_visit',
  'budgeting',
  'proposal_sent',
  'negotiation',
  'won',
  'lost',
] as const;

export type DealStage = (typeof DEAL_STAGES)[number];

/** Nombres de etapa tal cual en Go (dealStageNames). */
export const DEAL_STAGE_NAMES: Record<DealStage, string> = {
  prospecting: 'Prospección',
  site_visit: 'Visita a terreno',
  budgeting: 'Elaboración de presupuesto',
  proposal_sent: 'Propuesta económica enviada',
  negotiation: 'Negociación',
  won: 'Ganada / Adjudicada',
  lost: 'Perdida / Descartada',
};

export interface ClientSummary {
  id: string;
  name: string;
}

export interface BranchSummary {
  id: string;
  name: string;
  code: string;
}

/** Forma JSON de un trato (DealResponse de Go). */
export interface DealResponse {
  id: string;
  code?: string;
  clientId: string;
  client: ClientSummary;
  branchId: string;
  branch: BranchSummary;
  title: string;
  projectId: string | null;
  stage: string;
  currency: string;
  estimatedValue: number;
  expectedCloseDate: string | null;
  assignedUserId: string | null;
  lostReason: string | null;
  notes: string | null;
  origin?: string;
  /** Estado del último presupuesto del trato; sin importes. */
  proposalStatus: 'draft' | 'sent' | 'opened' | 'approved' | null;
  visitDate: string | null;
  visitPhotosCount: number;
  coverSurveyPhotoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanStage {
  key: DealStage;
  name: string;
  count: number;
  totalEstimatedValue: number;
  deals: DealResponse[];
}

export interface KanbanResponse {
  stages: KanbanStage[];
}

export interface ListDealsResult {
  data: DealResponse[];
  meta: PaginationMeta;
}

/** Entrada de creación ya validada (CreateDealInput de Go). undefined = no enviado; null = NULL donde aplica. */
export interface CreateDealInput {
  clientId: string;
  branchId?: string;
  title: string;
  stage?: string;
  currency?: string;
  estimatedValue?: number;
  expectedCloseDate?: string | null;
  assignedUserId?: string | null;
  lostReason?: string;
  notes?: string | null;
}

/** Entrada de PATCH ya validada (UpdateDealInput de Go). undefined = no tocar; null = NULL en los Optional. */
export interface UpdateDealInput {
  clientId?: string;
  branchId?: string;
  title?: string;
  stage?: string;
  currency?: string;
  estimatedValue?: number;
  expectedCloseDate?: string | null;
  assignedUserId?: string | null;
  lostReason?: string;
  notes?: string | null;
}

/** Estado de una sucursal relevante para tratos (BranchStatus de Go). */
export interface BranchRef {
  id: string;
  status: string;
}

/** Cliente referenciado al crear o mover un trato (ClientBranchRef de Go). */
export interface ClientRef {
  id: string;
  branchId: string;
}
