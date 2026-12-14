import { z } from 'zod';
import { parseUuid, validateEmail } from '../common/http/helpers.js';
import { runeCount, validatePassword } from './passwords.js';

// Mensajes y paths idénticos a internal/auth/handler.go. Los issues salen en el mismo orden que en Go.

const EMAIL_INVALID = 'Email inválido';
const TOKEN_REQUIRED = 'El token es obligatorio';
const PASSWORD_REQUIRED = 'La contraseña es obligatoria';
const CURRENT_PASSWORD_REQUIRED = 'La contraseña actual es obligatoria';
const TENANT_ID_INVALID = 'ID de tenant inválido';
const UNKNOWN_FIELD = 'JSON inválido'; // Go: DisallowUnknownFields falla al decodificar

/** Email normalizado (trim + minúsculas). Si no es válido, issue con `message`. */
const emailField = (message = EMAIL_INVALID) =>
  z.string({ error: message }).transform((value, ctx) => {
    const email = validateEmail(value);
    if (email === null) {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return email;
  });

/** Token o refresh token: no vacío y como máximo 200 bytes (len() de Go). */
const tokenField = (message: string) =>
  z
    .string({ error: message })
    .refine(
      (value) => value !== '' && Buffer.byteLength(value, 'utf8') <= 200,
      message,
    );

/** Contraseña nueva (política de validatePassword). */
const newPasswordField = z
  .string({ error: 'La contraseña debe tener al menos 12 caracteres' })
  .superRefine((value, ctx) => {
    const message = validatePassword(value);
    if (message !== null) ctx.addIssue({ code: 'custom', message });
  });

/** Nombre de persona en registro: 2-120 caracteres tras trim (mismo mensaje para ambos límites, como en Go). */
const registerNameField = z
  .string({ error: 'El nombre debe tener al menos 2 caracteres' })
  .trim()
  .refine((value) => {
    const n = runeCount(value);
    return n >= 2 && n <= 120;
  }, 'El nombre debe tener al menos 2 caracteres');

const tenantNameField = z
  .string({ error: 'El nombre del tenant debe tener al menos 2 caracteres' })
  .trim()
  .refine((value) => {
    const n = runeCount(value);
    return n >= 2 && n <= 120;
  }, 'El nombre del tenant debe tener al menos 2 caracteres');

export const RegisterSchema = z.object({
  name: registerNameField,
  email: emailField(),
  password: newPasswordField,
  tenantName: tenantNameField,
});
export type RegisterBody = z.infer<typeof RegisterSchema>;

export const VerifyEmailSchema = z.object({
  token: tokenField(TOKEN_REQUIRED),
});
export type VerifyEmailBody = z.infer<typeof VerifyEmailSchema>;

export const ResendVerificationSchema = z.object({
  email: emailField(),
});
export type ResendVerificationBody = z.infer<typeof ResendVerificationSchema>;

export const LoginSchema = z
  .object({
    identifier: z
      .string({ error: 'Ingresa tu correo, documento o celular' })
      .trim()
      .min(2, 'Ingresa tu correo, documento o celular')
      .max(120, 'Identificador demasiado largo')
      .transform((v) => (v.includes('@') ? v.toLowerCase() : v))
      .optional(),
    email: emailField().optional(),
    password: z
      .string({ error: PASSWORD_REQUIRED })
      .refine(
        (value) => value !== '' && runeCount(value) <= 128,
        PASSWORD_REQUIRED,
      ),
  })
  .superRefine((data, ctx) => {
    if (!data.identifier && data.email === undefined) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: EMAIL_INVALID });
    }
  });
export type LoginBody = z.infer<typeof LoginSchema>;

export const RefreshSchema = z.object({
  refreshToken: tokenField('El refresh token es obligatorio'),
});
export type RefreshBody = z.infer<typeof RefreshSchema>;

export const LogoutSchema = RefreshSchema;
export type LogoutBody = RefreshBody;

export const SwitchTenantSchema = z.object({
  tenantId: z.string({ error: TENANT_ID_INVALID }).transform((value, ctx) => {
    try {
      return parseUuid(value, TENANT_ID_INVALID);
    } catch {
      ctx.addIssue({ code: 'custom', path: [], message: TENANT_ID_INVALID });
      return z.NEVER;
    }
  }),
});
export type SwitchTenantBody = z.infer<typeof SwitchTenantSchema>;

/** PATCH /me: solo `name`, objeto estricto (Go: DecodeJSON strict). */
export const UpdateProfileSchema = z.strictObject(
  {
    name: z
      .string({ error: 'El nombre debe tener al menos 2 caracteres' })
      .trim()
      .superRefine((value, ctx) => {
        const n = runeCount(value);
        if (n < 2)
          ctx.addIssue({
            code: 'custom',
            message: 'El nombre debe tener al menos 2 caracteres',
          });
        else if (n > 120)
          ctx.addIssue({
            code: 'custom',
            message: 'El nombre no puede superar 120 caracteres',
          });
      }),
  },
  { error: UNKNOWN_FIELD },
);
export type UpdateProfileBody = z.infer<typeof UpdateProfileSchema>;

const optProfileText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : null));

export const UpdateExtendedProfileSchema = z.object({
  primerNombre: z.string().trim().min(2, 'El primer nombre debe tener al menos 2 caracteres').max(60),
  segundoNombre: optProfileText(60),
  primerApellido: z.string().trim().min(2, 'El primer apellido debe tener al menos 2 caracteres').max(60),
  segundoApellido: optProfileText(60),
  tipoDocumento: optProfileText(20),
  numeroDocumento: optProfileText(30),
  razonSocial: optProfileText(150),
  telefono: optProfileText(30),
  matriculaProfesional: optProfileText(80),
  especialidad: optProfileText(120),
  departamentoId: optProfileText(64),
  ciudadId: optProfileText(64),
  direccion: optProfileText(200),
  firmaUrl: optProfileText(500),
});
export type UpdateExtendedProfileBody = z.infer<typeof UpdateExtendedProfileSchema>;

export const ChangePasswordSchema = z.object({
  currentPassword: z
    .string({ error: CURRENT_PASSWORD_REQUIRED })
    .refine(
      (value) => value !== '' && runeCount(value) <= 128,
      CURRENT_PASSWORD_REQUIRED,
    ),
  newPassword: newPasswordField,
});
export type ChangePasswordBody = z.infer<typeof ChangePasswordSchema>;

export const ForgotPasswordSchema = z.object({
  email: emailField(),
});
export type ForgotPasswordBody = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z.preprocess(
  (raw) => {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      if (obj.password === undefined && obj.newPassword !== undefined) {
        return { ...obj, password: obj.newPassword };
      }
    }
    return raw;
  },
  z.object({
    token: tokenField(TOKEN_REQUIRED),
    password: newPasswordField,
  }),
);
export type ResetPasswordBody = z.infer<typeof ResetPasswordSchema>;
