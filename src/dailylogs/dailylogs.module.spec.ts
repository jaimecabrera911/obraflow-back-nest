import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../database/database.service.js';
import { DailyLogsController } from './dailylogs.controller.js';
import { DailyLogsModule } from './dailylogs.module.js';
import { PublicDailyLogsController } from './public-dailylogs.controller.js';

describe('DailyLogsModule (arranque)', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('resolves its providers and controllers with DatabaseService replaced', async () => {
    const db = { query: vi.fn(), transaction: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      imports: [DailyLogsModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(db)
      .compile();

    expect(moduleRef.get(DailyLogsController)).toBeInstanceOf(
      DailyLogsController,
    );
    expect(moduleRef.get(PublicDailyLogsController)).toBeInstanceOf(
      PublicDailyLogsController,
    );
    app = moduleRef.createNestApplication();
    await app.init();
  });
});
