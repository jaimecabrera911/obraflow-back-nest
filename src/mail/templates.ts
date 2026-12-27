// Plantillas de correo. Copia literal de internal/mail/templates/*.html del origen Go.
// Se usan como constantes (no como archivos .html) para que tsc/dist no dependan de copiar assets.
// Sintaxis {{.Campo}} igual que html/template de Go; la renderiza html-template.ts.
// Diferencia conocida: los finales de línea son LF (política eol=lf del repo), no CRLF.

export const LAYOUT_TEMPLATE = `<!DOCTYPE html>
<html lang="es">
<body style="font-family: system-ui, sans-serif; line-height: 1.5; color: #1f2937">
{{.Body}}
<p style="color: #6b7280; font-size: 13px">ObraFlow</p>
</body>
</html>
`;

export const VERIFY_EMAIL_TEMPLATE = `<p>Hola {{.Name}},</p>
<p>Gracias por crear tu empresa en ObraFlow. Confirma tu email para poder iniciar sesión:</p>
<p><a href="{{.URL}}">Verificar mi email</a></p>
<p>El enlace caduca en 24 horas. Si no creaste esta cuenta, ignora este mensaje.</p>
`;

export const RESET_PASSWORD_TEMPLATE = `<p>Hola {{.Name}},</p>
<p>Recibimos una solicitud para restablecer tu contraseña en ObraFlow. Haz clic en el siguiente enlace:</p>
<p><a href="{{.URL}}">Restablecer mi contraseña</a></p>
<p>El enlace caduca en 1 hora. Si no solicitaste este cambio, puedes ignorar este mensaje.</p>
`;

export const INVITATION_TEMPLATE = `<p>Hola,</p>
<p>Has sido invitado a unirte a <strong>{{.TenantName}}</strong> en ObraFlow con el rol de <strong>{{.RoleName}}</strong>.</p>
<p><a href="{{.URL}}">Aceptar invitación</a></p>
<p>Este enlace es válido durante 7 días. Si no esperabas esta invitación, puedes ignorar este mensaje.</p>
`;

export const NOTIFICATION_TEMPLATE = `<p>Hola {{.Name}},</p>
<p><strong>{{.Title}}</strong></p>
<p>{{.Body}}</p>
<p>Ingresa a ObraFlow para ver el detalle.</p>
`;

export const MAIL_TEMPLATES = {
  'verify-email': VERIFY_EMAIL_TEMPLATE,
  'reset-password': RESET_PASSWORD_TEMPLATE,
  invitation: INVITATION_TEMPLATE,
  notification: NOTIFICATION_TEMPLATE,
} as const;

export type MailTemplateName = keyof typeof MAIL_TEMPLATES;
