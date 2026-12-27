import { describe, expect, it, vi } from 'vitest';
import { PublicQuoteRepository } from './public-quote.repository.js';
import { PublicQuoteBody } from './public-quote.schemas.js';
import { PublicQuoteService } from './public-quote.service.js';

const branch = { id: 'br1', tenantId: 't1', companyName: 'Obras SAS', branchName: 'Norte' };

function setup(found: typeof branch | null = branch) {
  const tx = { query: vi.fn() };
  const repo = {
    findBranch: vi.fn().mockResolvedValue(found),
    markWebOrigin: vi.fn(),
    cityName: vi.fn(),
    hasRecentWebDeal: vi.fn().mockResolvedValue(false),
    transaction: vi.fn(async (_t: string, _b: string, _p: string, fn: (t: unknown) => Promise<unknown>) => fn(tx)),
  };
  const clients = { createClient: vi.fn().mockResolvedValue('c1') };
  const deals = { createDeal: vi.fn().mockResolvedValue('d1') };
  const locations = { ensureCityBelongsToDepartment: vi.fn() };
  const service = new PublicQuoteService(repo as never, clients as never, deals as never, locations as never);
  return { service, repo, clients, deals, tx };
}

const input = (extra = {}) =>
  PublicQuoteBody.parse({ name: 'Ana Ruiz', phone: '+57 300 123 4567', projectType: 'Cocina', ...extra });

describe('PublicQuoteService', () => {
  it('crea cliente y trato de origen web en la sucursal del enlace', async () => {
    const { service, repo, clients, deals, tx } = setup();
    await service.submit('br1', input({ estimatedBudget: 1000 }));
    expect(clients.createClient).toHaveBeenCalledWith('t1', 'br1', expect.objectContaining({ name: 'Ana Ruiz' }), tx);
    expect(deals.createDeal).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ clientId: 'c1' }),
      expect.objectContaining({ branchId: 'br1', estimatedValue: 100_000, currency: 'COP' }),
      tx,
    );
    expect(repo.markWebOrigin).toHaveBeenCalledWith(tx, 't1', 'd1');
    expect(repo.transaction).toHaveBeenCalledWith('t1', 'br1', '3001234567', expect.any(Function));
  });

  it('con el campo trampa lleno responde igual y no crea nada', async () => {
    const { service, clients } = setup();
    await expect(service.submit('br1', input({ website: 'spam' }))).resolves.toEqual({ received: true });
    expect(clients.createClient).not.toHaveBeenCalled();
  });

  it('el mismo teléfono en 24 h responde igual y no duplica', async () => {
    const { service, repo, clients, deals } = setup();
    repo.hasRecentWebDeal.mockResolvedValue(true);
    await expect(service.submit('br1', input())).resolves.toEqual({ received: true });
    expect(clients.createClient).not.toHaveBeenCalled();
    expect(deals.createDeal).not.toHaveBeenCalled();
  });

  it('404 si la sucursal no existe', async () => {
    await expect(setup(null).service.branch('X')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('un código repetido entre empresas no resuelve', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [{}, {}] }) };
    await expect(new PublicQuoteRepository(db as never).findBranch('MATRIZ')).resolves.toBeNull();
  });
});
