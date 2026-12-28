export interface CompanyIdentity {
  name: string;
  taxId: string | null;
  tagline: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  /** Dirección y ciudad ya unidas, listas para imprimir. */
  location: string | null;
  /** #RRGGBB validado en el perfil; null usa el color de ObraFlow. */
  brandColor: string | null;
  /** data URI del logo (el render no tiene red). */
  logo: string | null;
  footerNote: string | null;
}

export interface TenantProfileRow {
  name: string;
  legal_name: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  department: string | null;
  tagline: string | null;
  brand_color: string | null;
  document_footer: string | null;
  image_data: Buffer | null;
  storage_key: string | null;
  content_type: string | null;
}

export interface BudgetRow {
  id: string;
  client_name: string;
  title: string;
  version: number;
  status: string;
  tax_scheme: string;
  admin_percentage: number;
  contingency_percentage: number;
  utility_percentage: number;
  vat_percentage: number;
  seller_name: string | null;
  chapters: unknown[] | null;
  payment_agreements: unknown[] | null;
  signature: Record<string, unknown> | null;
  created_at: string;
}

export interface DesignRow {
  id: string;
  project_name: string;
  client_name: string;
  client_address: string;
  active_version_id: string;
  versions: unknown[] | null;
}

export interface StatementPayment {
  date: string;
  method: string;
  amount: number;
}

export interface RenderedDocument {
  template: string;
  data: Record<string, unknown>;
  fileName: string;
  footerLabel: string;
}

export interface CloseoutCertificateRow {
  project_name: string;
  project_code: string;
  client_name: string | null;
  address: string | null;
  delivered_at: string | Date;
  delivery_notes: string;
  warranty_months: number;
  warranty_until: string | Date;
  signer_name: string;
  signer_id_number: string;
  client_signature: string | null;
}

export interface DeliveryActRow {
  number: string;
  type: 'partial' | 'final';
  delivery_date: string;
  warranty_months: number;
  warranty_until: string;
  delivered_by_name: string;
  receiver_name: string;
  receiver_id_number: string;
  receiver_role: string;
  items: { label: string; status: 'ok' | 'observed' | 'na' | null }[];
  observations: string;
  remediation_date: string | null;
  contractor_signature: string | null;
  client_signature: string | null;
  project_name: string;
  project_code: string;
  client_name: string | null;
  address: string | null;
  attachment_names: string[];
}
