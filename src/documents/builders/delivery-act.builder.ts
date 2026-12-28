import { cleanCommentHtml } from '../../comments/comments.logic.js';
import type { CompanyIdentity, DeliveryActRow } from '../documents.types.js';
import { dateLong } from '../format.js';
import { safeSignature } from './closeout.builder.js';

const STATUS_LABEL = { ok: 'Cumple', observed: 'Con observación', na: 'No aplica' };

export function buildDeliveryActView(row: DeliveryActRow, company: CompanyIdentity) {
  const months = row.warranty_months;
  const kind = row.type === 'final' ? 'Acta de entrega final' : 'Acta de entrega parcial';
  return {
    company,
    title: `${kind} ${row.number}`,
    kind,
    issuedAt: `${row.number} · ${dateLong(row.delivery_date)}`,
    projectName: row.project_name,
    projectCode: row.project_code,
    clientName: row.client_name?.trim() || 'Cliente',
    address: row.address?.trim() || 'Sin dirección registrada',
    deliveryDate: dateLong(row.delivery_date),
    deliveredByName: row.delivered_by_name,
    receiverName: row.receiver_name,
    receiverId: row.receiver_id_number,
    receiverRole: row.receiver_role,
    warrantyTerm: months === 0 ? 'Sin garantía' : months === 1 ? '1 mes' : `${months} meses`,
    warrantyUntil: months === 0 ? 'No aplica' : dateLong(row.warranty_until),
    items: row.items.map((i) => ({ label: i.label, status: i.status ? STATUS_LABEL[i.status] : '—' })),
    // El HTML se vuelve a limpiar aquí porque la plantilla lo inserta sin escapar.
    observationsHtml: row.observations.startsWith('<') ? cleanCommentHtml(row.observations) : '',
    observations: row.observations.trim() || 'Sin observaciones.',
    remediationDate: row.remediation_date ? dateLong(row.remediation_date) : null,
    attachments: row.attachment_names,
    contractorSignature: safeSignature(row.contractor_signature),
    clientSignature: safeSignature(row.client_signature),
  };
}
