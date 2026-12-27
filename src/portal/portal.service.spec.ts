import { describe, expect, it, vi } from 'vitest';
import { PortalService } from './portal.service.js';
import { hashPortalToken, newPortalToken } from './portal.tokens.js';
import { PortalSignatureBody } from './portal.schemas.js';

const budgetRow = {
  id: 'b1',
  code: 'PRE000001',
  proposal_code: 'PRO000001',
  title: 'Cocina',
  client_name: 'Ana',
  status: 'sent',
  tax_scheme: 'iva',
  admin_percentage: 10,
  contingency_percentage: 5,
  utility_percentage: 5,
  vat_percentage: 19,
  chapters: [
    { name: 'Obra', items: [{ description: 'Muro', unit: 'm2', quantity: 2, unitCostInternal: 100, marginPercentage: 50 }] },
  ],
  payment_agreements: [{ id: 'a', description: 'Anticipo', percentage: 50, due_mode: 'signing' }],
  signature: null,
};
const project = {
  id: 'p1',
  name: 'Cocina',
  address: 'Calle 1',
  status: 'active',
  client_name: 'Ana',
  budget_id: 'b1',
  progress_pct: 30,
};
const evidence = { signerName: 'Ana', signerIdNumber: '123', signaturePng: 'data:image/png;base64,AAAA', ip: '1', userAgent: 'x' };

function setup(link: { budgetId: string | null; projectId: string | null } | null) {
  const repo = {
    findActiveLink: vi.fn().mockResolvedValue(link && { tenantId: 't1', companyName: 'Obras SAS', ...link }),
    findBudget: vi.fn().mockResolvedValue(budgetRow),
    findProject: vi.fn().mockResolvedValue(project),
    markOpened: vi.fn().mockResolvedValue(false),
    findCloseout: vi.fn().mockResolvedValue(null),
    requestChanges: vi.fn().mockResolvedValue(true),
    rejectChangeOrder: vi.fn().mockResolvedValue('rejected'),
    listChangeOrders: vi.fn().mockResolvedValue([]),
    listVisibleLogs: vi
      .fn()
      .mockResolvedValue([{ id: 'l1', date: '2026-12-01', weather: 'sunny', notes: 'ok', photos: [{ id: 'ph1', caption: '' }] }]),
    signProposal: vi.fn().mockResolvedValue(true),
    signChangeOrder: vi.fn().mockResolvedValue('not_found'),
    createLink: vi.fn().mockResolvedValue({ expiresAt: '2027-02-24T00:00:00Z' }),
  };
  const budgets = {
    findById: vi.fn().mockResolvedValue({ id: 'b1', status: 'approved' }),
    ensureProjectForApprovedBudget: vi.fn(),
    markSent: vi.fn(),
    startNewVersionIfChangesRequested: vi.fn(),
  };
  const payments = {
    findBudget: vi.fn().mockResolvedValue(null),
    listPayments: vi.fn().mockResolvedValue([]),
    approvedChangeOrderTotals: vi.fn().mockResolvedValue(new Map()),
  };
  const notifications = { notify: vi.fn() };
  const service = new PortalService(repo as never, budgets as never, payments as never, notifications as never);
  return { service, repo, budgets, payments, notifications };
}

describe('PortalService', () => {
  const token = newPortalToken();

  it('expone precios de venta, nunca costos ni márgenes, y marca la apertura', async () => {
    const { service, repo, payments } = setup({ budgetId: 'b1', projectId: null });
    const view = await service.view(token);

    expect(view.proposal?.chapters[0].items[0]).toEqual({ description: 'Muro', unit: 'm2', quantity: 2, unitPrice: 150, total: 300 });
    expect(view.proposal).toMatchObject({ code: 'PRO000001', subtotal: 300, taxAmount: 57, total: 357 });
    expect(view.proposal?.paymentAgreements).toEqual([{ description: 'Anticipo', percentage: 50, amount: 178.5 }]);
    expect(JSON.stringify(view)).not.toMatch(/unitCost|margin|adminPercentage|contingency/i);
    expect(view.dailyLogs[0].photos[0].url).toBe(`/public/portal/${token}/photos/ph1`);
    expect(view.balance).toBeNull();
    expect(payments.listPayments).not.toHaveBeenCalled();
    expect(repo.markOpened).toHaveBeenCalledWith('t1', 'b1');
    expect(repo.findActiveLink).toHaveBeenCalledWith(hashPortalToken(token));
  });

  it('un enlace de obra incluye el saldo', async () => {
    const { service } = setup({ budgetId: null, projectId: 'p1' });
    expect((await service.view(token)).balance).toEqual({ contractTotal: 0, paidTotal: 0, pendingTotal: 0, payments: [] });
  });

  it('responde el mismo 404 a un token mal formado y a uno inactivo', async () => {
    const { service, repo } = setup(null);
    const malformed = await service.view('abc').catch((e) => e);
    const inactive = await service.view(token).catch((e) => e);
    expect([malformed.status, malformed.code, malformed.message]).toEqual([inactive.status, inactive.code, inactive.message]);
    expect(repo.findActiveLink).toHaveBeenCalledTimes(1);
  });

  it('firmar la propuesta crea la obra igual que la aprobación interna', async () => {
    const { service, budgets } = setup({ budgetId: 'b1', projectId: null });
    await service.signProposal(token, evidence);
    expect(budgets.ensureProjectForApprovedBudget).toHaveBeenCalledWith('t1', { id: 'b1', status: 'approved' });
  });

  it('no permite firmar dos veces', async () => {
    const { service, repo, budgets } = setup({ budgetId: 'b1', projectId: null });
    repo.signProposal.mockResolvedValue(false);
    await expect(service.signProposal(token, evidence)).rejects.toMatchObject({ status: 409, code: 'ALREADY_SIGNED' });
    expect(budgets.ensureProjectForApprovedBudget).not.toHaveBeenCalled();
  });

  it('una orden de cambio ajena a la obra del enlace es 404', async () => {
    const { service, repo } = setup({ budgetId: null, projectId: 'p1' });
    await expect(service.signChangeOrder(token, 'co', evidence)).rejects.toMatchObject({ status: 404 });
    expect(repo.signChangeOrder).toHaveBeenCalledWith('t1', 'p1', 'co', evidence);
  });

  it('compartir un presupuesto lo marca como enviado y solo guarda el hash', async () => {
    const { service, repo, budgets } = setup(null);
    const link = await service.createBudgetLink('t1', 'u1', 'b1');
    expect(repo.createLink).toHaveBeenCalledWith('t1', 'budget', 'b1', hashPortalToken(link.token), 'u1', false);
    expect(budgets.markSent).toHaveBeenCalledWith('t1', 'b1');
  });

  it('la firma exige términos aceptados, data URI y tamaño limitado', () => {
    const ok = { signerName: 'Ana', signerIdNumber: '123', signaturePng: 'data:image/png;base64,AAAA', termsAccepted: true };
    expect(PortalSignatureBody.safeParse(ok).success).toBe(true);
    expect(PortalSignatureBody.safeParse({ ...ok, termsAccepted: false }).success).toBe(false);
    expect(PortalSignatureBody.safeParse({ ...ok, signaturePng: 'https://x/y.png' }).success).toBe(false);
    expect(PortalSignatureBody.safeParse({ ...ok, signaturePng: `data:image/png;base64,${'A'.repeat(600_000)}` }).success).toBe(false);
    expect(PortalSignatureBody.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it('el enlace de presupuesto muestra el saldo solo si quien lo creó ve cobros', async () => {
    const { service, repo } = setup({ budgetId: 'b1', projectId: null });
    repo.findActiveLink.mockResolvedValue({ tenantId: 't1', companyName: 'x', budgetId: 'b1', projectId: null, includeBalance: true });
    expect((await service.view(token)).balance).not.toBeNull();
  });

  it('avisa la primera apertura y la solicitud de cambios, sin importes', async () => {
    const { service, repo, notifications } = setup({ budgetId: 'b1', projectId: null });
    repo.markOpened.mockResolvedValueOnce(true);
    await service.requestChanges(token, { name: 'Ana', comment: 'Cambiar 500.000' });
    expect(notifications.notify.mock.calls.map((c) => c[1].type)).toEqual(['proposal_changes_requested', 'proposal_opened']);
    expect(JSON.stringify(notifications.notify.mock.calls)).not.toMatch(/500/);
  });

  it('no se piden cambios a una propuesta firmada y un borrador de orden no existe', async () => {
    const { service, repo } = setup({ budgetId: 'b1', projectId: null });
    repo.requestChanges.mockResolvedValue(false);
    await expect(service.requestChanges(token, { name: 'Ana', comment: 'abc' })).rejects.toMatchObject({ code: 'ALREADY_SIGNED' });
    repo.rejectChangeOrder.mockResolvedValue('not_found');
    await expect(service.rejectChangeOrder(token, 'co', { name: 'Ana', comment: 'abc' })).rejects.toMatchObject({ status: 404 });
  });
});
