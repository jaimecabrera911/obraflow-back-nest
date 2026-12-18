import sanitizeHtml from 'sanitize-html';

export const MAX_COMMENT_HTML = 10_000;

/** Mismas etiquetas que permite el editor del móvil; todo lo demás se descarta (frontera de confianza). */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'a', 'span'],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  transformTags: { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }) },
};

export const cleanCommentHtml = (html: string): string => sanitizeHtml(html, OPTIONS).trim();

/** Un comentario sin texto visible (solo etiquetas vacías o espacios) no se guarda. */
export const hasVisibleText = (html: string): boolean =>
  sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).replace(/&nbsp;|\s/g, '') !== '';
