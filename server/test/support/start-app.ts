import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { App } from 'supertest/types.js';

import { configureApp } from '../../src/app.setup.js';
import { CLOCK, type Clock } from '../../src/common/clock.js';

/** A clock the test moves by hand. */
export class FakeClock implements Clock {
  constructor(private current = new Date('2026-12-10T20:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  advanceHours(hours: number): void {
    this.current = new Date(this.current.getTime() + hours * 3_600_000);
  }
}

export interface RunningApp {
  app: INestApplication<App>;
  /** Where the app listens, on a free port: for clients that need a real socket (Socket.IO). */
  url: string;
  database: StartedPostgreSqlContainer;
  clock: FakeClock;
  close(): Promise<void>;
}

/**
 * The real app on its own PostgreSQL (the same major as docker-compose.yml), with a fake clock.
 * One per test file: files run in parallel and never share a database or rate-limit counts.
 */
export async function startApp({
  env = {},
  rateLimits = true,
}: { env?: Record<string, string>; rateLimits?: boolean } = {}): Promise<RunningApp> {
  const database = await new PostgreSqlContainer('postgres:18-alpine').start();
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: database.getConnectionUri(),
    ...env,
  });
  // Imported only now: ConfigModule.forRoot validates the environment when the module loads.
  const { AppModule } = await import('../../src/app.module.js');

  const clock = new FakeClock();
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CLOCK)
    .useValue(clock);
  if (!rateLimits) {
    builder = builder.overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true });
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.listen(0, '127.0.0.1');

  return {
    app,
    url: await app.getUrl(),
    database,
    clock,
    async close() {
      await app.close();
      await database.stop();
    },
  };
}
