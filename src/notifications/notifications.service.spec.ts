import { describe, expect, it, vi } from 'vitest';
import { renderMail } from '../mail/html-template.js';
import { NotificationsService } from './notifications.service.js';
import type { NewNotification } from './notifications.types.js';

const recipients = [
  { name: 'Ana', email: 'ana@x.co' },
  { name: 'Leo', email: 'leo@x.co' },
];
const input: NewNotification = {
  type: 'proposal_signed',
  title: 'Propuesta firmada',
  body: 'El cliente Mariana firmó la propuesta "Cocina".',
  entityType: 'budget',
  entityId: 'b1',
};

function setup() {
  const repo = { createForMarginViewers: vi.fn().mockResolvedValue(recipients), markRead: vi.fn().mockResolvedValue(false) };
  const mail = { send: vi.fn().mockResolvedValue(undefined) };
  return { service: new NotificationsService(repo as never, mail as never), repo, mail };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('NotificationsService', () => {
  it('las respuestas del cliente también salen por correo; las demás no', async () => {
    const { service, mail } = setup();
    await service.notify('t1', input);
    await flush();
    expect(mail.send).toHaveBeenCalledTimes(2);

    mail.send.mockClear();
    await service.notify('t1', { ...input, type: 'proposal_opened' });
    await flush();
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('un fallo de base de datos o de correo no se propaga', async () => {
    const { service, repo, mail } = setup();
    mail.send.mockRejectedValue(new Error('smtp'));
    await expect(service.notify('t1', input)).resolves.toBeUndefined();
    await flush();
    expect(mail.send).toHaveBeenCalledTimes(2);
    repo.createForMarginViewers.mockRejectedValue(new Error('db'));
    await expect(service.notify('t1', input)).resolves.toBeUndefined();
  });

  it('marcar una notificación ajena es 404', async () => {
    const { service } = setup();
    await expect(service.markRead('t1', 'u1', 'n1')).rejects.toMatchObject({ status: 404 });
  });

  it('la plantilla de correo escapa el contenido', () => {
    const html = renderMail('notification', { Name: 'Ana', Title: 'T', Body: '<script>' });
    expect(html).toContain('&lt;script&gt;');
  });
});
