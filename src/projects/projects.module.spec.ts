import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../database/database.service.js';
import { MailService } from '../mail/mail.service.js';
import { DealConversionController } from './deal-conversion.controller.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsModule } from './projects.module.js';

describe('ProjectsModule (arranque)', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('resolves its providers and controllers with DatabaseService replaced', async () => {
    const db = { query: vi.fn(), transaction: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      imports: [ProjectsModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(db)
      .overrideProvider(MailService)
      .useValue({ send: vi.fn() })
      .compile();

    expect(moduleRef.get(ProjectsController)).toBeInstanceOf(
      ProjectsController,
    );
    expect(moduleRef.get(DealConversionController)).toBeInstanceOf(
      DealConversionController,
    );
    app = moduleRef.createNestApplication();
    await app.init();
  }, 30_000);
});
