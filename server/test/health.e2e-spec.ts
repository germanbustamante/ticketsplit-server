import { Client } from 'pg';
import request from 'supertest';

import { startApp, type RunningApp } from './support/start-app.js';

describe('Server (e2e)', () => {
  let server: RunningApp;

  beforeAll(async () => {
    server = await startApp();
  });

  afterAll(async () => {
    // The last test stops the database itself; Testcontainers reaps it if that test never ran.
    await server?.app.close();
  });

  it('applies the migrations at boot', async () => {
    const client = new Client({ connectionString: server.database.getConnectionUri() });
    await client.connect();
    try {
      const { rows } = await client.query<{ count: string }>(
        'select count(*) from drizzle.__drizzle_migrations',
      );
      expect(Number(rows[0]?.count)).toBeGreaterThanOrEqual(2);
    } finally {
      await client.end();
    }
  });

  it('GET /health answers 200 while the database is up', async () => {
    await request(server.app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', checks: { database: 'up' } });
  });

  it('answers 404 to a route that does not exist', async () => {
    await request(server.app.getHttpServer()).get('/nope').expect(404);
  });

  // Last: it stops the database.
  it('GET /health answers 503 once the database is gone', async () => {
    await server.database.stop();

    await request(server.app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect({ status: 'unavailable', checks: { database: 'down' } });
  });
});
