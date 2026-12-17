import { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { runeCount, validatePassword } from '../auth/passwords.js';
import { parseUuid, validateEmail } from '../common/http/helpers.js';
import { AREA_MESSAGE, MEMBER_AREAS } from '../members/members.schemas.js';

// Mensajes y paths idénticos a internal/invitations/invitations.go. Los issues salen en el mismo orden.

const EMAIL_INVALID = 'Email inválido';
const ROLE_ID_INVALID = 'El ID del rol debe ser un UUID válido';
const TOKEN_REQUIRED = 'El token es obligatorio';
const NAME_LENGTH = 'El nombre debe tener al menos 2 caracteres';
const JSON_INVALID = 'JSON inválido'; // Go: tipo de campo incorrecto en DecodeJSON

/** POST /members/invitations. Objeto no estricto (Go: DecodeJSON strict = false). */
export const CreateInvitationBody = z.object({
  email: z.string({ error: EMAIL_INVALID }).transform((value, ctx) => {
    const email = validateEmail(value);
    if (email === null) {
      ctx.addIssue({ code: 'custom', message: EMAIL_INVALID });
      return z.NEVER;
    }
    return email;
  }),
  roleId: z.string({ error: ROLE_ID_INVALID }).transform((value, ctx) => {
    try {
      return parseUuid(value, ROLE_ID_INVALID);
    } catch {
      ctx.addIssue({ code: 'custom', message: ROLE_ID_INVALID });
      return z.NEVER;
    }
  }),
  area: z
    .enum(MEMBER_AREAS, { error: AREA_MESSAGE })
    .nullish()
    .transform((v) => v ?? null),
});
export type CreateInvitationBodyInput = z.infer<typeof CreateInvitationBody>;

/** Token: no vacío y como máximo 200 bytes (len() de Go). */
const tokenField = z
  .string({ error: TOKEN_REQUIRED })
  .refine(
    (value) => value !== '' && Buffer.byteLength(value, 'utf8') <= 200,
    TOKEN_REQUIRED,
  );

/** Nombre opcional: se recorta; si viene, 2-120 caracteres (Go ignora null). */
const nameField = z
  .string({ error: NAME_LENGTH })
  .trim()
  .refine((value) => {
    const n = runeCount(value);
    return n >= 2 && n <= 120;
  }, NAME_LENGTH)
  .nullable()
  .optional();

/** Contraseña opcional: si viene, la política de auth (12-128, no común). */
const passwordField = z
  .string({ error: JSON_INVALID })
  .superRefine((value, ctx) => {
    const message = validatePassword(value);
    if (message !== null) ctx.addIssue({ code: 'custom', message });
  })
  .nullable()
  .optional();

const optText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) =>
      v === undefined ? undefined : v && v.length > 0 ? v : null,
    );

/** POST /invitations/accept (público). */
export const AcceptInvitationBody = z.object({
  token: tokenField,
  name: nameField,
  password: passwordField,
  primerNombre: optText(60),
  segundoNombre: optText(60),
  primerApellido: optText(60),
  segundoApellido: optText(60),
  tipoDocumento: optText(20),
  numeroDocumento: optText(30),
  razonSocial: optText(150),
  telefono: optText(30),
  matriculaProfesional: optText(80),
  especialidad: optText(120),
  departamentoId: optText(64),
  ciudadId: optText(64),
  direccion: optText(200),
  firmaUrl: optText(500),
});
export type AcceptInvitationBodyInput = z.infer<typeof AcceptInvitationBody>;

/** Param :id como UUID (400 VALIDATION_ERROR, path "id"), como httpx.ParseUUID de Go. */
export class UuidParamPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}
