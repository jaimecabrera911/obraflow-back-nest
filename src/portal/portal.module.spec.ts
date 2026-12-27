import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { BudgetTemplatesController } from '../budgets/budget-templates.controller.js';
import { BudgetsModule } from '../budgets/budgets.module.js';
import { DatabaseService } from '../database/database.service.js';
import { MailService } from '../mail/mail.service.js';
import { PublicQuoteController } from '../public-quote/public-quote.controller.js';
import { PublicQuoteModule } from '../public-quote/public-quote.module.js';
import { PortalModule } from './portal.module.js';
import { PortalPublicController } from './portal-public.controller.js';

describe('PortalModule, PublicQuoteModule y plantillas (arranque)', () => {
  it('resuelve sus proveedores con la base de datos simulada', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PortalModule, PublicQuoteModule, BudgetsModule] })
      .overrideProvider(DatabaseService)
      .useValue({ query: vi.fn(), transaction: vi.fn() })
      .overrideProvider(MailService)
      .useValue({ send: vi.fn() })
      .compile();

    expect(moduleRef.get(PortalPublicController)).toBeInstanceOf(PortalPublicController);
    expect(moduleRef.get(PublicQuoteController)).toBeInstanceOf(PublicQuoteController);
    expect(moduleRef.get(BudgetTemplatesController)).toBeInstanceOf(BudgetTemplatesController);
    await moduleRef.close();
  });
});
