import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { DATABASE_POOL } from '../database/database.js';
import { HealthController } from './health.controller.js';

async function controllerWith(query: () => Promise<unknown>): Promise<HealthController> {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: DATABASE_POOL, useValue: { query } }],
  }).compile();
  return moduleRef.get(HealthController);
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const controller = await controllerWith(() => Promise.resolve({ rows: [{ '?column?': 1 }] }));

    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up' },
    });
  });

  it('answers 503 when the database does not', async () => {
    const controller = await controllerWith(() => Promise.reject(new Error('ECONNREFUSED')));

    const error = await controller.check().catch((caught: unknown) => caught);
    if (!(error instanceof ServiceUnavailableException))
      throw new Error(`unexpected ${String(error)}`);
    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toEqual({
      status: 'unavailable',
      checks: { database: 'down' },
    });
  });
});
