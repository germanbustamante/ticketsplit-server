import {
  createSessionRequestSchema,
  createSessionResponseSchema,
  type CreateSessionRequest,
} from '@ticketsplit/contract';
import request from 'supertest';

import { RATE_LIMITS } from '../src/common/rate-limits.js';
import { SessionsService } from '../src/sessions/sessions.service.js';
import { startApp, type RunningApp } from './support/start-app.js';

const bill: CreateSessionRequest = {
  title: 'Bar Manolo',
  currency: 'EUR',
  people: [],
  lines: [{ id: 'l1', description: 'Caña', quantity: 1, totalCents: 150 }],
};

describe('Rate limits (e2e)', () => {
  let server: RunningApp;
  const http = () => request(server.app.getHttpServer());

  beforeAll(async () => {
    server = await startApp();
  });

  afterAll(async () => {
    await server?.close();
  });

  it('lets one client open a few tables a minute, then answers 429 with when to retry', async () => {
    const codes: string[] = [];
    for (let i = 0; i < RATE_LIMITS.createSession.limit; i++) {
      const response = await http().post('/sessions').send(bill).expect(201);
      codes.push(createSessionResponseSchema.parse(response.body).code);
    }

    const blocked = await http().post('/sessions').send(bill).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Other routes keep their own count.
    await http().get(`/sessions/${codes[0]}`).expect(200);
    await http().get('/health').expect(200);
  });

  it('lets a whole table join, then answers 429', async () => {
    // Opened through the service: this client's budget for opening tables is spent above.
    const { code } = await server.app
      .get(SessionsService)
      .create(createSessionRequestSchema.parse(bill));

    for (let i = 0; i < RATE_LIMITS.joinSession.limit; i++) {
      await http()
        .post(`/sessions/${code}/guests`)
        .send({ displayName: `Guest ${i}` })
        .expect(201);
    }
    await http().post(`/sessions/${code}/guests`).send({ displayName: 'One too many' }).expect(429);
  });
});
