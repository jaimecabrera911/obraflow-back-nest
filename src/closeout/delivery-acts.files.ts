import { detectReceiptMime, exceedsImageLimit } from '../costing/expense-receipt.js';

export const ACT_DOCUMENT_MAX_BYTES = 15 << 20;
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Nombres de las entradas de un ZIP según su directorio central; [] si no es un ZIP válido. */
function zipEntries(data: Buffer): string[] {
  if (data.length < 22 || data.readUInt32LE(0) !== 0x04034b50) return [];
  let end = data.length - 22;
  const lowest = Math.max(0, end - 0xffff);
  while (end >= lowest && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < lowest) return [];

  const names: string[] = [];
  let offset = data.readUInt32LE(end + 16);
  for (let left = data.readUInt16LE(end + 10); left > 0; left--) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) return [];
    const nameLength = data.readUInt16LE(offset + 28);
    names.push(data.toString('utf8', offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
  }
  return names;
}

/** Imagen o PDF como en los gastos, o un Word (.docx) sin macros. */
export function detectActFileMime(data: Buffer): string | null {
  const mime = detectReceiptMime(data);
  if (mime) return mime;
  const entries = zipEntries(data);
  const isWord = entries.some((name) => name.startsWith('word/')) && !entries.includes('word/vbaProject.bin');
  return isWord ? DOCX_MIME : null;
}

/** Las imágenes conservan el tope de los gastos; PDF y Word llegan hasta 15 MB (lo corta multer). */
export const exceedsActImageLimit = (mime: string, size: number): boolean =>
  mime.startsWith('image/') && exceedsImageLimit(mime as 'image/jpeg', size);
