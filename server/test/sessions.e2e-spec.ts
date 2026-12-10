import {
  createSessionResponseSchema,
  joinSessionResponseSchema,
  LIMITS,
  sessionViewSchema,
  type CreateSessionRequest,
  type SessionView,
} from '@ticketsplit/contract';
import { Client } from 'pg';
import request from 'supertest';

import { SessionsPurger } from '../src/sessions/sessions.purger.js';
import { startApp, type RunningApp } from './support/start-app.js';

const bill: CreateSessionRequest = {
  title: 'Bar Manolo',
  currency: 'EUR',
  people: [
    { id: 'ana', name: 'Ana' },
    { id: 'luis', name: 'Luis' },
  ],
  lines: [
    { id: 'l1', description: 'Cerveza', quantity: 2, totalCents: 500 },
    { id: 'l2', description: 'Tortilla', quantity: 1, totalCents: 1200 },
    { id: 'l3', description: 'Croquetas', quantity: 1, totalCents: 900 },
  ],
  assignments: { l1: { ana: 1, luis: 1 }, l2: { ana: 2 } },
  tip: { kind: 'percent', percent: 10 },
};

describe('Table sessions (e2e)', () => {
  let server: RunningApp;
  const http = () => request(server.app.getHttpServer());

  const open = async (body: CreateSessionRequest = bill) => {
    const response = await http().post('/sessions').send(body).expect(201);
    return createSessionResponseSchema.parse(response.body);
  };
  const close = (code: string, authorization?: string) => {
    const call = http().delete(`/sessions/${code}`);
    return authorization === undefined ? call : call.set('Authorization', authorization);
  };
  const view = async (code: string): Promise<SessionView> =>
    sessionViewSchema.parse((await http().get(`/sessions/${code}`).expect(200)).body);

  beforeAll(async () => {
    // Rate limits have their own file; here they would only get in the way.
    server = await startApp({ env: { SESSION_TTL_HOURS: '24' }, rateLimits: false });
  });

  afterAll(async () => {
    await server?.close();
  });

  describe('POST /sessions', () => {
    it('opens a table and answers its code, the host token and when it expires', async () => {
      const response = await http().post('/sessions').send(bill).expect(201);
      const created = createSessionResponseSchema.parse(response.body);

      expect(response.headers.location).toBe(`/sessions/${created.code}`);
      expect(created.hostToken).toHaveLength(43);
      expect(created.expiresAt).toBe('2026-12-11T20:00:00.000Z');
    });

    it('keeps only a hash of the host token', async () => {
      const { code, hostToken } = await open();
      const client = new Client({ connectionString: server.database.getConnectionUri() });
      await client.connect();
      try {
        const { rows } = await client.query<{ host_token_hash: string }>(
          'select host_token_hash from sessions where code = $1',
          [code],
        );
        expect(rows[0]?.host_token_hash).toMatch(/^[0-9a-f]{64}$/);
        expect(rows[0]?.host_token_hash).not.toBe(hostToken);
      } finally {
        await client.end();
      }
    });

    it('answers 400 with each problem', async () => {
      const response = await http()
        .post('/sessions')
        .send({ ...bill, currency: 'euros', lines: [], assignments: {} })
        .expect(400);

      expect(response.body).toEqual({
        statusCode: 400,
        message: 'Invalid request',
        issues: [
          { path: 'currency', message: 'must be an ISO 4217 code such as EUR' },
          { path: 'lines', message: 'must have at least one line' },
        ],
      });
    });

    it('answers 400 to a body that is not JSON', async () => {
      await http()
        .post('/sessions')
        .set('Content-Type', 'application/json')
        .send('{"title":')
        .expect(400);
    });
  });

  describe('GET /sessions/:code', () => {
    it('shows the bill as the host sent it, with the split the server computes', async () => {
      const { code } = await open();

      expect(await view(code)).toEqual({
        code,
        title: 'Bar Manolo',
        currency: 'EUR',
        tip: { kind: 'percent', percent: 10 },
        createdAt: '2026-12-10T20:00:00.000Z',
        expiresAt: '2026-12-11T20:00:00.000Z',
        version: 0,
        people: [
          { id: 'ana', name: 'Ana', joined: false },
          { id: 'luis', name: 'Luis', joined: false },
        ],
        lines: bill.lines,
        assignments: { l1: { ana: 1, luis: 1 }, l2: { ana: 2 } },
        // Beer halved, tortilla Ana's, croquettes nobody's yet; 10 % tip on what is assigned.
        split: {
          shares: [
            { personId: 'ana', subtotalCents: 1450, tipCents: 145, totalCents: 1595 },
            { personId: 'luis', subtotalCents: 250, tipCents: 25, totalCents: 275 },
          ],
          linesTotalCents: 2600,
          unassignedCents: 900,
          unassignedLineIds: ['l3'],
          tipCents: 260,
          grandTotalCents: 1870,
        },
      });
    });

    it.each([
      ['an unknown code', 'AAAAAAAAAAAAAAAAAAAAAA'],
      ['a malformed code', 'nope'],
    ])('answers 404 to %s', async (_case, code) => {
      const response = await http().get(`/sessions/${code}`).expect(404);
      expect(response.body).toMatchObject({
        statusCode: 404,
        message: 'This table does not exist or has closed',
      });
    });
  });

  describe('POST /sessions/:code/guests', () => {
    it('lets a guest take a seat the host listed', async () => {
      const { code } = await open();

      const joined = joinSessionResponseSchema.parse(
        (await http().post(`/sessions/${code}/guests`).send({ personId: 'luis' }).expect(201)).body,
      );

      expect(joined.personId).toBe('luis');
      expect(joined.guestToken).toHaveLength(43);
      const table = await view(code);
      expect(table.version).toBe(1);
      expect(table.people).toEqual([
        { id: 'ana', name: 'Ana', joined: false },
        { id: 'luis', name: 'Luis', joined: true },
      ]);
    });

    it('lets a guest add themselves, after everyone already listed', async () => {
      const { code } = await open();

      const joined = joinSessionResponseSchema.parse(
        (
          await http()
            .post(`/sessions/${code}/guests`)
            .send({ displayName: '  Marta ' })
            .expect(201)
        ).body,
      );

      expect((await view(code)).people.at(-1)).toEqual({
        id: joined.personId,
        name: 'Marta',
        joined: true,
      });
    });

    it('gives a seat to one device only', async () => {
      const { code } = await open();
      await http().post(`/sessions/${code}/guests`).send({ personId: 'ana' }).expect(201);

      const second = await http()
        .post(`/sessions/${code}/guests`)
        .send({ personId: 'ana' })
        .expect(409);
      expect(second.body).toMatchObject({ message: 'Someone has already taken this seat' });
    });

    it('gives a seat to one device only, even when two ask at the same moment', async () => {
      const { code } = await open();

      const statuses = await Promise.all(
        Array.from({ length: 5 }, async () => {
          const response = await http().post(`/sessions/${code}/guests`).send({ personId: 'ana' });
          return response.status;
        }),
      );

      expect(statuses.toSorted((a, b) => a - b)).toEqual([201, 409, 409, 409, 409]);
    });

    it('answers 409 once the table is full', async () => {
      const people = Array.from({ length: LIMITS.people }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
      }));
      const { code } = await open({ ...bill, people, assignments: {} });

      const response = await http()
        .post(`/sessions/${code}/guests`)
        .send({ displayName: 'Marta' })
        .expect(409);
      expect(response.body).toMatchObject({
        message: `The table is full: ${LIMITS.people} people at most`,
      });
    });

    it('answers 422 to a seat that is not on the bill', async () => {
      const { code } = await open();
      await http().post(`/sessions/${code}/guests`).send({ personId: 'pepe' }).expect(422);
    });

    it('answers 400 to a join without a name or a seat', async () => {
      const { code } = await open();
      await http().post(`/sessions/${code}/guests`).send({}).expect(400);
    });

    it('answers 404 to a table that does not exist', async () => {
      await http()
        .post('/sessions/AAAAAAAAAAAAAAAAAAAAAA/guests')
        .send({ displayName: 'Ana' })
        .expect(404);
    });
  });

  describe('DELETE /sessions/:code', () => {
    it('lets the host close the table: it is gone for everyone at once', async () => {
      const { code, hostToken } = await open();

      const response = await close(code, `Bearer ${hostToken}`).expect(204);

      expect(response.text).toBe('');
      await http().get(`/sessions/${code}`).expect(404);
      await http().post(`/sessions/${code}/guests`).send({ displayName: 'Late' }).expect(404);
      await close(code, `Bearer ${hostToken}`).expect(404);
    });

    it('answers 403 to a guest', async () => {
      const { code } = await open();
      const joined = await http().post(`/sessions/${code}/guests`).send({ personId: 'luis' });

      const response = await close(code, `Bearer ${String(joined.body.guestToken)}`).expect(403);

      expect(response.body).toMatchObject({
        statusCode: 403,
        message: 'Only the host can close the table',
      });
      await view(code);
    });

    it.each([
      ['no token', undefined, 'Send the host token as Authorization: Bearer'],
      ['another scheme', 'Basic YW5hOnNlY3JldA==', 'Send the host token as Authorization: Bearer'],
      ['a token of another table', 'other', 'This token does not belong to this table'],
    ])('answers 401 to %s, naming the scheme', async (_case, authorization, message) => {
      const { code } = await open();
      const other = await open();
      const header = authorization === 'other' ? `Bearer ${other.hostToken}` : authorization;

      const response = await close(code, header).expect(401);

      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(response.body).toMatchObject({ statusCode: 401, message });
      await view(code);
    });

    it('answers 404 to a table that does not exist', async () => {
      await close('AAAAAAAAAAAAAAAAAAAAAA', 'Bearer whatever').expect(404);
    });
  });

  describe('expiry', () => {
    it('closes a table when its time is up, and the purge deletes everything it held', async () => {
      const { code } = await open();
      await http().post(`/sessions/${code}/guests`).send({ displayName: 'Marta' }).expect(201);

      server.clock.advanceHours(23);
      await view(code);

      server.clock.advanceHours(1);
      await http().get(`/sessions/${code}`).expect(404);
      await http().post(`/sessions/${code}/guests`).send({ displayName: 'Late' }).expect(404);

      await server.app.get(SessionsPurger).purge();

      const client = new Client({ connectionString: server.database.getConnectionUri() });
      await client.connect();
      try {
        const { rows } = await client.query<{ table: string; count: string }>(`
          select 'sessions' as table, count(*) from sessions
          union all select 'session_lines', count(*) from session_lines
          union all select 'session_people', count(*) from session_people
          union all select 'session_assignments', count(*) from session_assignments`);
        // Every session this file opened was opened at the start of the clock: all have expired.
        expect(rows.map(({ table, count }) => [table, Number(count)])).toEqual([
          ['sessions', 0],
          ['session_lines', 0],
          ['session_people', 0],
          ['session_assignments', 0],
        ]);
      } finally {
        await client.end();
      }
    });
  });
});
