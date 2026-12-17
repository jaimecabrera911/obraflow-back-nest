import { z } from 'zod';

export const MAX_LOGO_BYTES = 1024 * 1024;
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** Texto opcional: "" o null borra el valor; ausente (undefined) lo deja igual. */
const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} debe ser texto` })
    .trim()
    .max(max, `${label} no puede superar ${max} caracteres`)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v));

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** PATCH /tenants/current/profile. Todo opcional; solo se actualizan las claves presentes. */
export const UpdateTenantProfileSchema = z
  .object({
    legalName: optionalText('La razón social', 160),
    taxId: optionalText('El NIT', 40),
    phone: optionalText('El teléfono', 40).refine((v) => !v || /^[0-9+()\-\s.]{6,40}$/.test(v), 'El teléfono no es válido'),
    email: optionalText('El correo', 160).refine(
      (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
      'El correo no es válido',
    ),
    website: optionalText('El sitio web', 200)
      .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
      .refine((v) => {
        if (!v) return true;
        try {
          return ['http:', 'https:'].includes(new URL(v).protocol);
        } catch {
          return false;
        }
      }, 'El sitio web no es válido'),
    address: optionalText('La dirección', 240),
    department: optionalText('El departamento', 80),
    city: optionalText('La ciudad', 80),
    tagline: optionalText('El eslogan', 120),
    brandColor: optionalText('El color', 7).refine((v) => !v || HEX_COLOR.test(v), 'El color debe ser hexadecimal (#RRGGBB)'),
    documentFooter: optionalText('El pie de documento', 300),
  })
  .strict();

export type UpdateTenantProfileBody = Partial<z.output<typeof UpdateTenantProfileSchema>>;

/** PUT /tenants/current/logo: imagen en base64 (máx. 1 MB ya decodificada). */
export const UploadLogoSchema = z
  .object({
    contentType: z.enum(LOGO_MIME_TYPES, { error: 'Formato no válido; permitidos: PNG, JPG y WebP' }),
    dataBase64: z.string({ error: 'La imagen es obligatoria' }).min(1, 'La imagen es obligatoria'),
  })
  .strict();

export type UploadLogoBody = z.output<typeof UploadLogoSchema>;

/** Comprueba que el binario coincide con el tipo declarado (no se confía en contentType). */
export function sniffLogoMime(data: Buffer): (typeof LOGO_MIME_TYPES)[number] | null {
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length > 12 && data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
