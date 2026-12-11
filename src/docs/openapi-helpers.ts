// Helpers de la especificación OpenAPI (port de internal/docs/openapi.go).
// Igual que en Go, un valor `null` equivale a `nil`: el campo se omite cuando el Go lo omite.

export type M = Record<string, any>;

export function errEx(
  status: number,
  code: string,
  message: string,
  ...extra: M[]
): M {
  const out: M = { statusCode: status, error: code, message };
  for (const e of extra) Object.assign(out, e);
  return out;
}

export const exValidation = errEx(400, 'VALIDATION_ERROR', 'Datos inválidos', {
  details: [{ path: 'field', message: 'Dato inválido' }],
});
export const exTokenInvalid = errEx(
  401,
  'TOKEN_INVALID',
  'Falta el access token',
);
export const exForbidden = errEx(
  403,
  'FORBIDDEN',
  'No tienes los permisos necesarios',
);
export const exSuspended = errEx(
  403,
  'TENANT_SUSPENDED',
  'El tenant está suspendido',
);
export const exRateLimited = errEx(429, 'RATE_LIMITED', 'Too Many Requests');

export function strProp(desc: string, example: unknown, ...extra: M[]): M {
  const p: M = { type: 'string', description: desc };
  if (example != null) p.example = example;
  for (const e of extra) Object.assign(p, e);
  return p;
}

export function intProp(desc: string, example: number, ...extra: M[]): M {
  const p: M = { type: 'integer', description: desc, example };
  for (const e of extra) Object.assign(p, e);
  return p;
}

export function boolProp(desc: string, example: boolean): M {
  return { type: 'boolean', description: desc, example };
}

export function arrProp(
  desc: string,
  items: M,
  example: unknown,
  ...extra: M[]
): M {
  const p: M = { type: 'array', description: desc, items };
  if (example != null) p.example = example;
  for (const e of extra) Object.assign(p, e);
  return p;
}

export function objSchema(
  props: M,
  required: string[] | null,
  example: unknown,
): M {
  const s: M = { type: 'object', properties: props };
  if (required && required.length > 0) s.required = required;
  if (example != null) s.example = example;
  return s;
}

export function pathUUID(name: string, desc: string, example: string): M {
  return {
    name,
    in: 'path',
    required: true,
    description: desc,
    schema: { type: 'string', format: 'uuid', example },
  };
}

export function queryParam(name: string, desc: string, schema: M): M {
  return { name, in: 'query', required: false, description: desc, schema };
}

export function pageQueryParams(): M[] {
  return [
    queryParam('page', 'Número de página a consultar', {
      type: 'integer',
      minimum: 1,
      default: 1,
      example: 1,
    }),
    queryParam('limit', 'Cantidad de elementos por página (máximo 100)', {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: 20,
      example: 20,
    }),
  ];
}

export function jsonBody(schema: M, required: boolean): M {
  return { required, content: { 'application/json': { schema } } };
}

export function resp(desc: string, example: unknown): M {
  const r: M = { description: desc };
  if (example != null) r.content = { 'application/json': { example } };
  return r;
}

export function respExamples(desc: string, namedExamples: M): M {
  return {
    description: desc,
    content: { 'application/json': { examples: { ...namedExamples } } },
  };
}

export function respNamed(summary: string, value: unknown): M {
  return { summary, value };
}

export function opSpec(
  tag: string,
  summary: string,
  desc: string,
  secured: boolean,
  params: M[] | null,
  body: M | null,
  responses: M,
): M {
  const entry: M = { tags: [tag], summary, description: desc, responses };
  if (secured) entry.security = [{ bearer: [] }];
  if (params && params.length > 0) entry.parameters = params;
  if (body != null) entry.requestBody = body;
  return entry;
}

export function mergePaths(...groups: M[]): M {
  const all: M = {};
  for (const g of groups) Object.assign(all, g);
  return all;
}
