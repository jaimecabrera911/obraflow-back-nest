import {
  LAYOUT_TEMPLATE,
  MAIL_TEMPLATES,
  type MailTemplateName,
} from './templates.js';

// Motor mínimo que replica html/template de Go para lo que usan las plantillas de correo:
// solo {{.Campo}}, en contexto de texto o de atributo href/src. Escapado igual que Go.

/** Contenido ya HTML (equivale a template.HTML en Go): no se escapa. */
export class SafeHtml {
  constructor(readonly value: string) {}
}

// htmlReplacementTable de Go: NUL -> U+FFFD, y " & ' + < > con sus entidades.
const HTML_ESCAPES: Record<string, string> = {
  '\0': '�',
  '"': '&#34;',
  '&': '&amp;',
  "'": '&#39;',
  '+': '&#43;',
  '<': '&lt;',
  '>': '&gt;',
};

/** Escapa texto de nodo o valor de atributo, igual que htmlEscaper/attrEscaper de Go. */
export function escapeHtml(value: string): string {
  return value.replace(/[\0"&'+<>]/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** urlFilter de Go: esquemas distintos de http, https y mailto se sustituyen por #ZgotmplZ. */
export function filterUrl(value: string): string {
  const colon = value.indexOf(':');
  if (colon >= 0) {
    const protocol = value.slice(0, colon);
    if (!protocol.includes('/')) {
      const lower = protocol.toLowerCase();
      if (lower !== 'http' && lower !== 'https' && lower !== 'mailto') {
        return '#ZgotmplZ';
      }
    }
  }
  return value;
}

// Bytes que urlNormalizer deja pasar tal cual: RFC 3986 no reservados y reservados (modo norm).
const URL_KEEP_UNRESERVED = /[A-Za-z0-9\-._~]/;
const URL_KEEP_RESERVED = new Set(
  Array.from('!#$&*+,/:;=?@[]', (c) => c.charCodeAt(0)),
);

function isHexByte(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) || // 0-9
    (code >= 0x41 && code <= 0x46) || // A-F
    (code >= 0x61 && code <= 0x66) // a-f
  );
}

/**
 * urlNormalizer de Go (urlProcessor con norm=true). Trabaja sobre bytes UTF-8 y
 * codifica en %xx minúscula lo que no esté permitido. No codifica '&' (eso lo hace escapeHtml).
 */
export function normalizeUrl(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const code = bytes[i];
    const char = String.fromCharCode(code);
    if (code < 0x80 && URL_KEEP_UNRESERVED.test(char)) {
      out += char;
    } else if (code < 0x80 && URL_KEEP_RESERVED.has(code)) {
      out += char;
    } else if (
      code === 0x25 && // '%' seguido de dos hex: se conserva el escape existente
      i + 2 < bytes.length &&
      isHexByte(bytes[i + 1]) &&
      isHexByte(bytes[i + 2])
    ) {
      out += '%';
    } else {
      out += '%' + code.toString(16).padStart(2, '0');
    }
  }
  return out;
}

const PLACEHOLDER = /\{\{\.([A-Za-z_]\w*)\}\}/g;
const URL_ATTRIBUTE_BEFORE = /\s(?:href|src)="$/i;

/**
 * Renderiza una plantilla con {{.Campo}}. Si el texto previo termina en href="/src=",
 * aplica el pipeline de URL de html/template (filtro, normalizador, escapado de atributo).
 * Si el valor es SafeHtml se inserta sin escapar. Campo inexistente lanza error, como en Go.
 */
export function renderTemplate(
  template: string,
  data: Record<string, unknown>,
): string {
  return template.replace(
    PLACEHOLDER,
    (_match, field: string, offset: number) => {
      if (!(field in data)) {
        throw new Error(`can't evaluate field ${field}`);
      }
      const value = data[field];
      if (value instanceof SafeHtml) {
        return value.value;
      }
      const text = String(value);
      if (URL_ATTRIBUTE_BEFORE.test(template.slice(0, offset))) {
        return escapeHtml(normalizeUrl(filterUrl(text)));
      }
      return escapeHtml(text);
    },
  );
}

/** Renderiza la plantilla del correo dentro de layout, igual que Renderer.Render de Go. */
export function renderMail(
  templateName: MailTemplateName,
  data: Record<string, unknown>,
): string {
  const template = MAIL_TEMPLATES[templateName] as string | undefined;
  if (template === undefined) {
    throw new Error(`unknown mail template: ${templateName}`);
  }
  const body = renderTemplate(template, data);
  return renderTemplate(LAYOUT_TEMPLATE, { Body: new SafeHtml(body) });
}
