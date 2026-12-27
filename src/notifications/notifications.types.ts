export type NotificationType =
  | 'proposal_opened'
  | 'proposal_signed'
  | 'proposal_changes_requested'
  | 'change_order_signed'
  | 'change_order_rejected'
  | 'change_order_requested'
  | 'expense_pending'
  | 'expense_approved'
  | 'expense_rejected'
  | 'expense_comment'
  | 'project_assigned';

/** Aviso a crear. Los textos van en español y nunca llevan importes. */
export interface NewNotification {
  type: NotificationType;
  title: string;
  body: string;
  entityType: 'budget' | 'project' | 'expense';
  entityId: string;
  /** Obra del gasto, para poder abrirlo; solo con entityType 'expense'. */
  projectId?: string;
}

export interface Notification extends NewNotification {
  id: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationRecipient {
  name: string;
  email: string;
}
