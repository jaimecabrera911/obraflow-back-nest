import { cleanCommentHtml } from '../../comments/comments.logic.js';
import type { CloseoutCertificateRow, CompanyIdentity } from '../documents.types.js';
import { dateLong, dateTime } from '../format.js';

const RASTER = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const SVG = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/]+={0,2})$/;
/** Exactamente lo que genera el panel de firma dibujada de la app: solo trazos, sin scripts ni referencias. */
const DRAWN_SVG =
  /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+" fill="none" stroke="#0F172A" stroke-width="2\.5" stroke-linecap="round" stroke-linejoin="round">(?:<path d="[ML\d .h-]+" \/>)+<\/svg>$/;

/** La firma se incrusta solo si es PNG/JPEG en data URI o la firma dibujada de la app. */
export function safeSignature(value: string | null): string | null {
  if (!value) return null;
  if (RASTER.test(value)) return value;
  const svg = SVG.exec(value);
  return svg && DRAWN_SVG.test(Buffer.from(svg[1], 'base64').toString('utf8')) ? value : null;
}

export function buildCloseoutView(row: CloseoutCertificateRow, company: CompanyIdentity) {
  const months = row.warranty_months;
  return {
    company,
    title: `Acta de entrega - ${row.project_name}`,
    kind: 'Acta de entrega',
    issuedAt: dateLong(row.delivered_at),
    projectName: row.project_name,
    projectCode: row.project_code,
    clientName: row.client_name?.trim() || 'Cliente',
    address: row.address?.trim() || 'Sin dirección registrada',
    deliveredAt: dateTime(row.delivered_at),
    // El HTML se vuelve a limpiar aquí porque la plantilla lo inserta sin escapar.
    deliveryHtml: row.delivery_notes.startsWith('<') ? cleanCommentHtml(row.delivery_notes) : '',
    deliveryNotes: row.delivery_notes.trim() || 'Sin observaciones.',
    warrantyTerm: months === 0 ? 'Sin garantía' : months === 1 ? '1 mes' : `${months} meses`,
    warrantyUntil: months === 0 ? 'No aplica' : dateLong(row.warranty_until),
    signerName: row.signer_name,
    signerId: row.signer_id_number,
    signature: safeSignature(row.client_signature),
  };
}
