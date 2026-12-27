import { describe, expect, it, vi } from 'vitest';
import { SYSTEM_ROLES } from '../auth/permissions.js';
import { CatalogController } from '../catalog/catalog.controller.js';
import { CostingController } from '../costing/costing.controller.js';
import { QuotesController } from '../crm/quotes/quotes.controller.js';
import { DealsController } from '../crm/deals/deals.controller.js';
import { redactKanban, redactQuote } from '../crm/shared/redaction.js';
import { DocumentsController } from '../documents/documents.controller.js';
import { redactDesign, restoreDesignCosts } from '../designs/designs.redaction.js';
import { LegacyProjectPaymentsController } from '../payments/payments-legacy.controller.js';
import { ProjectsController } from '../projects/projects.controller.js';
import { redactProjectBudget } from '../projects/projects.redaction.js';
import { AuthContext } from './auth-context.js';
import { SECURITY_REQUIREMENT_KEY, type SecurityRequirement } from './decorators.js';

const ID = '11111111-1111-4111-8111-111111111111';
const member = SYSTEM_ROLES.find((r) => r.name === 'member')!;
const resident = new AuthContext('u1', 't1', 's1', 'r1', new Set(member.permissions));
const owner = new AuthContext('u1', 't1', 's1', 'r1', new Set(['budgets.margins.view']));

const costing = {
  projectId: ID,
  chapters: [
    { id: 'c', name: 'C', orderIndex: 1, baseCost: 900, changeOrdersCost: 100, currentBudget: 1000,
      actualSpent: 950, variance: 50, utilizationPct: 95, status: 'warning' },
  ],
  expenses: [{ id: 'e', amount: 950 }],
  changeOrders: [{ id: 'co', costAmount: 100, saleAmount: 180 }],
  summary: { totalBudget: 1000, totalSpent: 950, remaining: 50, utilizationPct: 95 },
};

describe('RN-001: el residente no recibe costos, márgenes ni precios de venta', () => {
  it('Costos: oculta presupuesto y órdenes de cambio; conserva los gastos', async () => {
    const controller = new CostingController({ getProjectCosting: vi.fn().mockResolvedValue(costing) } as never);
    const out = await controller.getCosting(resident, ID);
    expect(out.chapters[0]).toMatchObject({
      baseCost: 0, changeOrdersCost: 0, currentBudget: 0, variance: 0, utilizationPct: 0,
      actualSpent: 950, status: 'normal',
    });
    expect(out.changeOrders[0]).toMatchObject({ costAmount: 0, saleAmount: 0 });
    expect(out.summary).toEqual({ totalBudget: 0, totalSpent: 950, remaining: 0, utilizationPct: 0 });
    expect(out.expenses[0].amount).toBe(950);
    expect(await controller.getCosting(owner, ID)).toBe(costing);
  });

  it('Obras: valor de la obra y precios de sus partidas en 0', async () => {
    const service = { getProject: vi.fn().mockResolvedValue({ id: ID, initialBudget: 5000 }) };
    const controller = new ProjectsController(service as never);
    expect((await controller.get(resident, ID)).initialBudget).toBe(0);
    expect((await controller.get(owner, ID)).initialBudget).toBe(5000);
    expect(
      redactProjectBudget({ projectId: ID, code: 'x', currency: 'COP', initialBudget: 5,
        budgetItems: [{ id: 'i', unitPrice: 3, totalPrice: 6, quantity: 2 } as never] }),
    ).toMatchObject({ initialBudget: 0, budgetItems: [{ unitPrice: 0, totalPrice: 0, quantity: 2 }] });
  });

  it('Obras: un PATCH sin ver márgenes no pisa el valor con el 0 redactado', async () => {
    const updateProject = vi.fn().mockResolvedValue({ id: ID, initialBudget: 5000 });
    const controller = new ProjectsController({ updateProject } as never);
    await controller.update(resident, ID, { initialBudget: 0, name: 'N' } as never);
    expect(updateProject.mock.calls[0][2].initialBudget).toBeUndefined();
  });

  it('CRM: valor estimado y cotizaciones en 0; no reescribe precios', async () => {
    const deal = { id: ID, estimatedValue: 700 };
    const deals = new DealsController({ getDealById: vi.fn().mockResolvedValue(deal) } as never);
    expect((await deals.getById(resident, ID)).estimatedValue).toBe(0);
    expect(
      redactKanban({ stages: [{ key: 'won', name: 'w', count: 1, totalEstimatedValue: 700, deals: [deal as never] }] })
        .stages[0],
    ).toMatchObject({ totalEstimatedValue: 0, deals: [{ estimatedValue: 0 }] });
    expect(
      redactQuote({ subtotal: 1, taxAmount: 1, total: 2, items: [{ unitPrice: 1, totalPrice: 1 }] } as never),
    ).toMatchObject({ subtotal: 0, taxAmount: 0, total: 0, items: [{ unitPrice: 0, totalPrice: 0 }] });
    const quotes = new QuotesController({ updateQuote: vi.fn() } as never);
    await expect(quotes.updateQuote(ID, resident, { items: [] } as never)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('Catálogo: costo en 0 y al guardar se conserva el real', async () => {
    const item = { id: ID, unitCost: 80, unitCostBeforeTax: 80, unitCostWithTax: 95, priceIncludesTax: false,
      offers: [], suggestedPrice: null, priceMin: null };
    const update = vi.fn().mockResolvedValue(item);
    const controller = new CatalogController({
      list: vi.fn().mockResolvedValue([item]),
      get: vi.fn().mockResolvedValue(item),
      update,
    } as never);
    const zeros = { unitCost: 0, unitCostBeforeTax: 0, unitCostWithTax: 0 };
    expect((await controller.list(resident, {} as never)).data[0]).toMatchObject(zeros);
    expect(await controller.update(resident, ID, { unitCost: 0 } as never)).toMatchObject(zeros);
    expect(update.mock.calls[0][2].unitCost).toBe(80);
  });

  it('Diseños: omite costos estimados y los restaura al guardar', () => {
    const design = { versions: [{ id: 'v', spaces: [{ modules: [{ id: 'm', estimatedUnitCost: 9, widthMm: 1 }] }] }] };
    const redacted = redactDesign(design as never);
    expect(JSON.stringify(redacted)).not.toContain('estimatedUnitCost');
    expect(restoreDesignCosts(design as never, redacted)).toEqual(design);
  });

  it('cobros legacy y propuesta con precios exigen permisos que el residente no tiene', () => {
    for (const [handler, permission] of [
      [LegacyProjectPaymentsController.prototype.list, 'payments.view'],
      [DocumentsController.prototype.proposal, 'budgets.margins.view'],
    ] as const) {
      const requirement = Reflect.getMetadata(SECURITY_REQUIREMENT_KEY, handler) as SecurityRequirement;
      expect(requirement.permissions).toContain(permission);
      expect(resident.hasPermission(permission)).toBe(false);
    }
  });
});
