import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { renderMail } from './html-template.js';
import type { MailTemplateName } from './templates.js';

/** Mensaje saliente: equivale a mail.Message de Go. */
export interface MailMessage {
  toName?: string;
  toEmail: string;
  subject: string;
  template: MailTemplateName;
  data: Record<string, unknown>;
}

/** Equivale a la interfaz Mailer de Go. */
export interface MailTransport {
  send(message: MailMessage): Promise<void>;
}

/** Transporte "file" (desarrollo/test): escribe un JSON por correo en var/mail. */
export class FileMailTransport implements MailTransport {
  private lastUnixNano = 0n;

  constructor(
    private readonly directory: string,
    private readonly from: string,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const html = renderMail(message.template, message.data);
    await mkdir(this.directory, { recursive: true, mode: 0o755 });
    const record = {
      from: this.from,
      to: message.toEmail,
      ...(message.toName ? { toName: message.toName } : {}),
      subject: message.subject,
      html,
      sentAt: new Date().toISOString(),
    };
    const raw = goJsonEncode(record);
    const safeTo = message.toEmail
      .replace(/@/g, '_at_')
      .replace(/[/\\:]/g, '_');
    const filename = `${this.nextUnixNano()}-${message.template}-${safeTo}.json`;
    await writeFile(path.join(this.directory, filename), raw, { mode: 0o600 });
  }

  /** time.Now().UnixNano() con desempate monótono para que dos envíos seguidos no colisionen. */
  private nextUnixNano(): string {
    const now = BigInt(Date.now()) * 1_000_000n;
    this.lastUnixNano = now > this.lastUnixNano ? now : this.lastUnixNano + 1n;
    return this.lastUnixNano.toString();
  }
}

/**
 * json.MarshalIndent de Go: sangría de 2 espacios y escapado HTML (<, >, & y U+2028/2029 como \uXXXX).
 * JSON.stringify ya escapa el resto igual que encoding/json.
 */
function goJsonEncode(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(
    /[<>&\u2028\u2029]/g,
    (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

export interface SmtpEndpoint {
  /** true para smtps: TLS desde el primer byte. false: STARTTLS oportunista. */
  secure: boolean;
  host: string;
  port: number;
  auth?: { user: string; pass: string };
}

const LOCALHOST_NAMES = new Set(['localhost', '127.0.0.1', '::1']);

/** Parsea SMTP_URL igual que SMTPMailer de Go: puerto por defecto 465 (smtps) o 587; user:pass en la URL. */
export function parseSmtpUrl(raw: string): SmtpEndpoint {
  let url: URL;
  try {
    url = new URL(raw);
  } catch (error) {
    throw new Error(`invalid SMTP_URL: ${(error as Error).message}`);
  }
  const secure = url.protocol === 'smtps:';
  // URL.hostname conserva los corchetes de IPv6; Go (Hostname()) no.
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const port = url.port !== '' ? Number(url.port) : secure ? 465 : 587;
  const endpoint: SmtpEndpoint = { secure, host, port };
  if (url.username !== '' || url.password !== '') {
    endpoint.auth = {
      user: decodeURIComponent(url.username),
      pass: decodeURIComponent(url.password),
    };
  }
  return endpoint;
}

/** Transporte "smtp": una conexión por envío, como en Go. */
export class SmtpMailTransport implements MailTransport {
  constructor(
    private readonly smtpUrl: string,
    private readonly from: string,
    private readonly tlsInsecure: boolean,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const html = renderMail(message.template, message.data);
    const endpoint = parseSmtpUrl(this.smtpUrl);
    const fromAddress = parseFromAddress(this.from);
    const isLocalhost = LOCALHOST_NAMES.has(endpoint.host);
    // Go (smtp.PlainAuth) no envía credenciales sin TLS salvo en localhost: exigimos STARTTLS.
    const requireTLS =
      endpoint.auth !== undefined && !endpoint.secure && !isLocalhost;

    const transporter = nodemailer.createTransport({
      host: endpoint.host,
      port: endpoint.port,
      secure: endpoint.secure,
      requireTLS,
      auth: endpoint.auth,
      tls: {
        servername: endpoint.host,
        rejectUnauthorized: !this.tlsInsecure,
      },
    });
    try {
      await transporter.sendMail({
        from: this.from,
        to: message.toName
          ? { name: message.toName, address: message.toEmail }
          : message.toEmail,
        // Sobre SMTP como en Go: MAIL FROM con la dirección de MAIL_FROM, RCPT TO con el destinatario.
        envelope: { from: fromAddress, to: message.toEmail },
        subject: message.subject,
        html,
      });
    } finally {
      transporter.close();
    }
  }
}

/** Equivale a mail.ParseAddress de Go: exige exactamente una dirección y devuelve la parte addr-spec. */
function parseFromAddress(raw: string): string {
  const match = /<([^<>\s]+)>\s*$/.exec(raw) ?? /^\s*([^<>\s]+)\s*$/.exec(raw);
  const address = match?.[1];
  if (!address || !address.includes('@')) {
    throw new Error(
      `invalid MAIL_FROM: mail: no address in ${JSON.stringify(raw)}`,
    );
  }
  return address;
}

/** Equivale a NewMailer de Go: "smtp" -> SmtpMailTransport; cualquier otro valor -> file. */
export function createMailTransport(
  transport: string,
  smtpUrl: string | undefined,
  mailFrom: string,
  smtpTlsInsecure: boolean,
): MailTransport {
  if (transport === 'smtp') {
    return new SmtpMailTransport(smtpUrl ?? '', mailFrom, smtpTlsInsecure);
  }
  return new FileMailTransport(path.join('var', 'mail'), mailFrom);
}
