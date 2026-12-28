import { z } from 'zod';
import { validateEmail } from '../../common/http/helpers.js';
import { MAX_CONTACTS } from '../../common/contacts/replace-contacts.js';
import { limitQuery, pageQuery, queryText } from '../shared/pagination.js';
import { runeLength, uuidOrNull } from '../shared/validation.js';

/** Mensaje de Go (DecodeJSON) cuando el tipo JSON no encaja con el campo. */
const INVALID_JSON = 'JSON inválido';

const BRANCH_ID_MESSAGE = 'El ID de la sucursal debe ser un UUID válido';
const SOLO_UN_PRINCIPAL = 'Solo un contacto puede ser principal';
const SIN_CAMPOS = 'Debe enviar al menos un campo para actualizar';
const STATUS_MESSAGE = "El estado debe ser 'active' o 'archived'";

/** Optional[string] de Go: undefined = no tocar, null = NULL, valor = trim + límite en runas. */
function optionalText(max: number, message: string) {
  return z
    .string({ error: INVALID_JSON })
    .nullable()
    .optional()
    .transform((value) => (value == null ? value : value.trim()))
    .refine((value) => value == null || runeLength(value) <= max, {
      error: message,
    });
}

/** Optional[string] del correo: vacío = NULL, si no, normalizado (trim + minúsculas) y validado. */
const optionalEmail = z
  .string({ error: INVALID_JSON })
  .nullable()
  .optional()
  .transform((value, ctx) => {
    if (value == null) return value;
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (runeLength(trimmed) > 255) {
      ctx.addIssue({
        code: 'custom',
        message: 'El correo electrónico no puede superar 255 caracteres',
      });
      return z.NEVER;
    }
    const normalized = validateEmail(trimmed);
    if (normalized === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'El correo electrónico no es válido',
      });
      return z.NEVER;
    }
    return normalized;
  });

/** string sin puntero en Go (create): null o ausente cuenta como "" y falla la longitud. */
function requiredName(min: number, max: number, message: string) {
  return z
    .string({ error: INVALID_JSON })
    .nullish()
    .transform((value) => (value ?? '').trim())
    .refine((value) => runeLength(value) >= min && runeLength(value) <= max, {
      error: message,
    });
}

/** *string en PATCH: null o ausente = no tocar. */
function optionalName(min: number, max: number, message: string) {
  return z
    .string({ error: INVALID_JSON })
    .nullish()
    .transform((value) => (value == null ? undefined : value.trim()))
    .refine(
      (value) =>
        value === undefined ||
        (runeLength(value) >= min && runeLength(value) <= max),
      { error: message },
    );
}

/** *string de branchId: null o ausente = no enviado; si viene, debe ser un UUID. */
function optionalUuid(message: string) {
  return z
    .string({ error: INVALID_JSON })
    .nullish()
    .transform((value, ctx) => {
      if (value == null) return value;
      const id = uuidOrNull(value);
      if (id === null) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }
      return id;
    });
}

const optionalBranchId = optionalUuid(BRANCH_ID_MESSAGE).transform(
  (value) => value ?? undefined,
);
/** persona | empresa; ausente o null = no enviado. */
const documentTypeField = z
  .enum(['CC', 'CE', 'NIT', 'PA', 'OTRO'], { error: 'El tipo de documento no es válido' })
  .nullish()
  .transform((value) => value ?? undefined);
const clientTypeField = z
  .enum(['person', 'company'], { error: 'El tipo de cliente debe ser person o company' })
  .nullish()
  .transform((value) => value ?? undefined);
const optionalDepartmentId = optionalUuid('El ID del departamento debe ser un UUID válido');
const optionalCityId = optionalUuid('El ID de la ciudad debe ser un UUID válido');

/** Contacto (crm_contacts). Sirve para POST /clients (dentro de contacts) y POST /clients/:id/contacts. */
export const ContactSchema = z.object(
  {
    /** Solo para reemplazar la lista: contacto existente. */
    id: z.uuid('El ID del contacto debe ser un UUID válido').nullish().transform((value) => value ?? undefined),
    name: requiredName(
      2,
      120,
      'El nombre del contacto debe tener entre 2 y 120 caracteres',
    ),
    jobTitle: optionalText(120, 'El cargo no puede superar 120 caracteres'),
    email: optionalEmail,
    phone: optionalText(30, 'El teléfono no puede superar 30 caracteres'),
    address: optionalText(255, 'La dirección no puede superar 255 caracteres'),
    isPrimary: z
      .boolean({ error: INVALID_JSON })
      .nullish()
      .transform((value) => value ?? false),
  },
  { error: INVALID_JSON },
);

export type ContactBody = z.output<typeof ContactSchema>;

/** Lista completa de contactos de un cliente o proveedor: máximo 20 y un solo principal. */
export const ContactListSchema = z
  .array(ContactSchema, { error: INVALID_JSON })
  .max(MAX_CONTACTS, `Máximo ${MAX_CONTACTS} contactos`)
  .nullish()
  .superRefine((list, ctx) => {
    if (list && list.filter((c) => c.isPrimary).length > 1) {
      ctx.addIssue({ code: 'custom', message: SOLO_UN_PRINCIPAL });
    }
  });

/** POST /crm/clients. Los campos siguen el orden de issues de Go. */
export const CreateClientSchema = z.object(
  {
    branchId: optionalBranchId,
    name: requiredName(2, 150, 'El nombre debe tener entre 2 y 150 caracteres'),
    clientType: clientTypeField,
    documentType: documentTypeField,
    firstName: optionalText(100, 'Los nombres no pueden superar 100 caracteres'),
    lastName: optionalText(100, 'Los apellidos no pueden superar 100 caracteres'),
    taxId: optionalText(
      30,
      'El identificador fiscal no puede superar 30 caracteres',
    ),
    email: optionalEmail,
    phone: optionalText(30, 'El teléfono no puede superar 30 caracteres'),
    address: optionalText(255, 'La dirección no puede superar 255 caracteres'),
    city: optionalText(100, 'La ciudad no puede superar 100 caracteres'),
    departmentId: optionalDepartmentId,
    cityId: optionalCityId,
    notes: optionalText(2000, 'Las notas no pueden superar 2000 caracteres'),
    contacts: ContactListSchema.transform((list) => list ?? []),
  },
  { error: INVALID_JSON },
);

export type CreateClientBody = z.output<typeof CreateClientSchema>;

const UpdateClientObject = z.object(
  {
    branchId: optionalBranchId,
    name: optionalName(2, 150, 'El nombre debe tener entre 2 y 150 caracteres'),
    clientType: clientTypeField,
    documentType: documentTypeField,
    firstName: optionalText(100, 'Los nombres no pueden superar 100 caracteres'),
    lastName: optionalText(100, 'Los apellidos no pueden superar 100 caracteres'),
    taxId: optionalText(
      30,
      'El identificador fiscal no puede superar 30 caracteres',
    ),
    email: optionalEmail,
    phone: optionalText(30, 'El teléfono no puede superar 30 caracteres'),
    address: optionalText(255, 'La dirección no puede superar 255 caracteres'),
    city: optionalText(100, 'La ciudad no puede superar 100 caracteres'),
    departmentId: optionalDepartmentId,
    cityId: optionalCityId,
    notes: optionalText(2000, 'Las notas no pueden superar 2000 caracteres'),
    /** Reemplaza la lista completa; omitido o null = no tocar. */
    contacts: ContactListSchema.transform((list) => list ?? undefined),
  },
  { error: INVALID_JSON },
);

const OPTIONAL_UPDATE_KEYS = [
  'taxId',
  'email',
  'phone',
  'address',
  'city',
  'departmentId',
  'cityId',
  'clientType',
  'documentType',
  'firstName',
  'lastName',
  'notes',
] as const;

/**
 * PATCH /crm/clients/:id. El error "al menos un campo" se comprueba antes que los campos
 * (como en Go): si no llega ningún campo, es el único issue. Se calcula sobre el cuerpo crudo
 * porque branchId/name con null cuentan como ausentes, y taxId/email/... con null cuentan como enviados.
 */
export const UpdateClientSchema = z.preprocess((raw, ctx) => {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const body = raw as Record<string, unknown>;
    const provided =
      body.branchId != null ||
      body.name != null ||
      body.contacts != null ||
      OPTIONAL_UPDATE_KEYS.some((key) => key in body);
    if (!provided) ctx.addIssue({ code: 'custom', message: SIN_CAMPOS });
  }
  return raw;
}, UpdateClientObject);

export type UpdateClientBody = z.output<typeof UpdateClientObject>;

/** GET /crm/clients: branchId, status, search, page, limit (mismo orden de issues que Go). */
export const ListClientsQuerySchema = z.object({
  branchId: z.preprocess(
    queryText,
    z
      .string({ error: BRANCH_ID_MESSAGE })
      .optional()
      .transform((value, ctx) => {
        if (value === undefined) return undefined;
        const id = uuidOrNull(value);
        if (id === null) {
          ctx.addIssue({ code: 'custom', message: BRANCH_ID_MESSAGE });
          return z.NEVER;
        }
        return id;
      }),
  ),
  status: z.preprocess(
    queryText,
    z
      .string({ error: STATUS_MESSAGE })
      .optional()
      .transform((value, ctx) => {
        if (value === undefined) return undefined;
        if (value === 'active' || value === 'archived') return value;
        ctx.addIssue({ code: 'custom', message: STATUS_MESSAGE });
        return z.NEVER;
      }),
  ),
  search: z.preprocess(
    (raw) => queryText(raw)?.trim() ?? '',
    z.string().refine((value) => runeLength(value) <= 100, {
      error: 'El término de búsqueda no puede superar 100 caracteres',
    }),
  ),
  page: pageQuery,
  limit: limitQuery,
});

export type ListClientsQueryInput = z.output<typeof ListClientsQuerySchema>;
