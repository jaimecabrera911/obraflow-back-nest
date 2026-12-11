import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';

const sendMail = vi.fn();
const closeTransport = vi.fn();
const createTransport = vi.fn(() => ({ sendMail, close: closeTransport }));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: (...args: unknown[]) => createTransport(...(args as [])),
  },
}));

const { MailService } = await import('./mail.service.js');
const {
  FileMailTransport,
  SmtpMailTransport,
  createMailTransport,
  parseSmtpUrl,
} = await import('./transports.js');

const config = {
  mailTransport: 'file',
  smtpUrl: undefined,
  smtpTlsInsecure: false,
  mailFrom: 'ObraFlow <no-reply@obraflow.local>',
  appUrl: 'http://localhost:3000',
} as unknown as AppConfig;

describe('FileMailTransport (mailer_test.go)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mail-test-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('escribe un único JSON con el HTML escapado y el destinatario', async () => {
    const transport = new FileMailTransport(
      dir,
      'ObraFlow <no-reply@obraflow.local>',
    );
    await transport.send({
      toName: 'Ana <script>',
      toEmail: 'ana@acme.com',
      subject: 'Verifica tu email en ObraFlow',
      template: 'verify-email',
      data: {
        Name: 'Ana <script>',
        URL: 'http://localhost:3000/verificar-email?token=abc',
      },
    });

    const entries = await readdir(dir);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatch(/^\d+-verify-email-ana_at_acme\.com\.json$/);

    const record = JSON.parse(
      await readFile(path.join(dir, entries[0]), 'utf8'),
    ) as Record<string, string>;
    expect(record.from).toBe('ObraFlow <no-reply@obraflow.local>');
    expect(record.to).toBe('ana@acme.com');
    expect(record.toName).toBe('Ana <script>');
    expect(record.subject).toBe('Verifica tu email en ObraFlow');
    expect(record.html).toContain('Verificar mi email');
    expect(record.html).toContain('<p>Hola Ana &lt;script&gt;,</p>');
    expect(record.sentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('escapa <, >, & en el JSON como hace encoding/json de Go', async () => {
    const transport = new FileMailTransport(dir, 'x@y.z');
    await transport.send({
      toEmail: 'a@b.c',
      subject: 'Asunto & <x>',
      template: 'verify-email',
      data: { Name: 'n', URL: 'http://u/?a=1&b=2' },
    });
    const [name] = await readdir(dir);
    const raw = await readFile(path.join(dir, name), 'utf8');
    expect(raw).toContain('"subject": "Asunto \\u0026 \\u003cx\\u003e"');
    expect(raw).not.toContain('toName');
  });
});

describe('createMailTransport (NewMailer de Go)', () => {
  it('elige SMTP solo con transport "smtp"', () => {
    expect(
      createMailTransport('smtp', 'smtp://h', 'x@y.z', false),
    ).toBeInstanceOf(SmtpMailTransport);
    expect(
      createMailTransport('file', undefined, 'x@y.z', false),
    ).toBeInstanceOf(FileMailTransport);
  });
});

describe('parseSmtpUrl (SMTPMailer de Go)', () => {
  it('usa 587 por defecto y 465 para smtps', () => {
    expect(parseSmtpUrl('smtp://mail.acme.com')).toEqual({
      secure: false,
      host: 'mail.acme.com',
      port: 587,
    });
    expect(parseSmtpUrl('smtps://mail.acme.com')).toEqual({
      secure: true,
      host: 'mail.acme.com',
      port: 465,
    });
  });

  it('respeta el puerto explícito y decodifica user:pass', () => {
    expect(parseSmtpUrl('smtp://us%40er:p%23ss@localhost:2525')).toEqual({
      secure: false,
      host: 'localhost',
      port: 2525,
      auth: { user: 'us@er', pass: 'p#ss' },
    });
  });

  it('quita los corchetes de IPv6', () => {
    expect(parseSmtpUrl('smtp://[::1]:1025').host).toBe('::1');
  });

  it('rechaza una URL inválida', () => {
    expect(() => parseSmtpUrl('not a url')).toThrow(/^invalid SMTP_URL/);
  });
});

describe('SmtpMailTransport (nodemailer)', () => {
  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({});
    createTransport.mockClear();
    closeTransport.mockReset();
  });

  it('smtps usa TLS directo en el puerto 465 y envía el sobre como en Go', async () => {
    const transport = new SmtpMailTransport(
      'smtps://user:pw@mail.acme.com',
      'ObraFlow <no-reply@obraflow.local>',
      false,
    );
    await transport.send({
      toName: 'Ana',
      toEmail: 'ana@acme.com',
      subject: 'Asunto',
      template: 'reset-password',
      data: { Name: 'Ana', URL: 'http://u' },
    });

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'mail.acme.com',
        port: 465,
        secure: true,
        requireTLS: false,
        auth: { user: 'user', pass: 'pw' },
        tls: { servername: 'mail.acme.com', rejectUnauthorized: true },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'ObraFlow <no-reply@obraflow.local>',
        to: { name: 'Ana', address: 'ana@acme.com' },
        envelope: { from: 'no-reply@obraflow.local', to: 'ana@acme.com' },
        subject: 'Asunto',
      }),
    );
    expect(closeTransport).toHaveBeenCalled();
  });

  it('exige STARTTLS cuando hay credenciales fuera de localhost, y TLS inseguro solo si se pide', async () => {
    const transport = new SmtpMailTransport(
      'smtp://user:pw@mail.acme.com',
      'x@y.z',
      true,
    );
    await transport.send({
      toEmail: 'a@b.c',
      subject: 's',
      template: 'invitation',
      data: { TenantName: 't', RoleName: 'r', URL: 'http://u' },
    });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        port: 587,
        secure: false,
        requireTLS: true,
        tls: { servername: 'mail.acme.com', rejectUnauthorized: false },
      }),
    );
  });

  it('propaga el error de SMTP y cierra la conexión', async () => {
    sendMail.mockRejectedValueOnce(new Error('550 rejected'));
    const transport = new SmtpMailTransport('smtp://localhost', 'x@y.z', false);
    await expect(
      transport.send({
        toEmail: 'a@b.c',
        subject: 's',
        template: 'invitation',
        data: { TenantName: 't', RoleName: 'r', URL: 'http://u' },
      }),
    ).rejects.toThrow('550 rejected');
    expect(closeTransport).toHaveBeenCalled();
  });
});

describe('MailService', () => {
  let send: ReturnType<typeof vi.spyOn>;
  let logError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    send = vi
      .spyOn(FileMailTransport.prototype, 'send')
      .mockResolvedValue(undefined);
    logError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sendVerificationEmail construye el enlace con APP_URL y el asunto de Go', async () => {
    const service = new MailService(config);
    await service.sendVerificationEmail(
      { name: 'Ana', email: 'ana@acme.com' },
      'abc',
    );

    expect(send).toHaveBeenCalledWith({
      toName: 'Ana',
      toEmail: 'ana@acme.com',
      subject: 'Verifica tu email en ObraFlow',
      template: 'verify-email',
      data: {
        Name: 'Ana',
        URL: 'http://localhost:3000/verificar-email?token=abc',
      },
    });
  });

  it('sendPasswordResetEmail usa restablecer-password y su asunto', async () => {
    const service = new MailService(config);
    await service.sendPasswordResetEmail(
      { name: 'Ana', email: 'ana@acme.com' },
      'tok',
    );

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Restablece tu contraseña en ObraFlow',
        template: 'reset-password',
        data: {
          Name: 'Ana',
          URL: 'http://localhost:3000/restablecer-password?token=tok',
        },
      }),
    );
  });

  it('sendInvitationEmail no pone nombre de destinatario y usa invitaciones/<token>', async () => {
    const service = new MailService(config);
    await service.sendInvitationEmail({
      email: 'ana@acme.com',
      tenantName: 'Acme',
      roleName: 'owner',
      token: 'tok',
    });

    expect(send).toHaveBeenCalledWith({
      toEmail: 'ana@acme.com',
      subject: 'Invitación a unirte a Acme en ObraFlow',
      template: 'invitation',
      data: {
        TenantName: 'Acme',
        RoleName: 'owner',
        URL: 'http://localhost:3000/invitaciones/tok',
      },
    });
  });

  it('si el envío falla, registra con el mensaje de Go y no propaga', async () => {
    send.mockRejectedValueOnce(new Error('smtp down'));
    const service = new MailService(config);

    await expect(
      service.sendVerificationEmail(
        { name: 'Ana', email: 'ana@acme.com' },
        'abc',
      ),
    ).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining(
        'No se pudo enviar la verificación email=ana@acme.com error=smtp down',
      ),
      expect.any(String),
    );
  });

  it('send (bajo nivel) sí propaga el error', async () => {
    send.mockRejectedValueOnce(new Error('smtp down'));
    const service = new MailService(config);
    await expect(
      service.send({
        toEmail: 'a@b.c',
        subject: 's',
        template: 'invitation',
        data: { TenantName: 't', RoleName: 'r', URL: 'u' },
      }),
    ).rejects.toThrow('smtp down');
  });
});
