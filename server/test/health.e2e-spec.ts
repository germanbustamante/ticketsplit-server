import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';

/** The real app on a real PostgreSQL, the same major as docker-compose.yml. */
describe('Server (e2e)', () => {
  let database: StartedPostgreSqlContainer;
  let app: INestApplication<App>;

  beforeAll(async () => {
    database = await new PostgreSqlContainer('postgres:18-alpine').start();
    process.env.DATABASE_URL = database.getConnectionUri();
    process.env.NODE_ENV = 'test';
    // Imported only now: ConfigModule.forRoot validates the environment when the module loads.
    const { AppModule } = await import('../src/app.module.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await database?.stop();
  });

  it('applies the migrations at boot', async () => {
    const client = new Client({ connectionString: database.getConnectionUri() });
    await client.connect();
    try {
      const { rows } = await client.query<{ count: string }>(
        'select count(*) from drizzle.__drizzle_migrations',
      );
      expect(Number(rows[0]?.count)).toBeGreaterThanOrEqual(1);
    } finally {
      await client.end();
    }
  });

  it('GET /health answers 200 while the database is up', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', checks: { database: 'up' } });
  });

  it('answers 404 to a route that does not exist', async () => {
    await request(app.getHttpServer()).get('/nope').expect(404);
  });

  // Last: it stops the database.
  it('GET /health answers 503 once the database is gone', async () => {
    await database.stop();

    await request(app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect({ status: 'unavailable', checks: { database: 'down' } });
  });
});
