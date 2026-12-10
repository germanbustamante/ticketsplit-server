import {
  REALTIME_NAMESPACE,
  SESSION_EVENTS,
  apiErrorSchema,
  createSessionResponseSchema,
  joinSessionResponseSchema,
  realtimeAckSchema,
  sessionClosedSchema,
  sessionViewSchema,
  type ApiError,
  type CreateSessionRequest,
  type RealtimeAck,
  type SessionClosed,
  type SessionView,
} from '@ticketsplit/contract';
import { io, type Socket } from 'socket.io-client';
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
  assignments: { l1: { ana: 1, luis: 1 } },
  tip: { kind: 'none' },
};

/** A phone at the table: its connection and every table it has been sent, in arrival order. */
interface Phone {
  socket: Socket;
  views: SessionView[];
  /**
   * Resolves with the newest table received that matches, waiting for one if none has arrived:
   * a broadcast can arrive before the acknowledgement of the event that caused it.
   */
  until(matches: (view: SessionView) => boolean): Promise<SessionView>;
  send(event: string, body: unknown): Promise<RealtimeAck>;
}

/** What a phone hears when its table goes away: why, and then the disconnect. */
const goodbye = (phone: Phone) =>
  new Promise<{ closed: SessionClosed; disconnect: string }>((resolve, reject) => {
    let closed: SessionClosed | undefined;
    phone.socket.on(SESSION_EVENTS.closed, (payload: unknown) => {
      closed = sessionClosedSchema.parse(payload);
    });
    phone.socket.on('disconnect', (disconnect) => {
      if (closed) resolve({ closed, disconnect });
      else reject(new Error(`disconnected (${disconnect}) without being told why`));
    });
  });

describe('Live claims (e2e)', () => {
  let server: RunningApp;
  const phones: Socket[] = [];
  const http = () => request(server.app.getHttpServer());

  const open = async () =>
    createSessionResponseSchema.parse((await http().post('/sessions').send(bill).expect(201)).body);
  const join = async (code: string, body: object) =>
    joinSessionResponseSchema.parse(
      (await http().post(`/sessions/${code}/guests`).send(body).expect(201)).body,
    );

  const socketTo = (auth: Record<string, unknown>) => {
    const socket = io(`${server.url}${REALTIME_NAMESPACE}`, {
      auth,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    phones.push(socket);
    return socket;
  };

  /** Connects and waits for the table it is sent on connect. */
  const connect = async (code: string, token: string): Promise<Phone> => {
    const socket = socketTo({ code, token });
    const views: SessionView[] = [];
    const waiters: {
      matches: (view: SessionView) => boolean;
      resolve: (v: SessionView) => void;
    }[] = [];
    socket.on(SESSION_EVENTS.updated, (payload: unknown) => {
      const view = sessionViewSchema.parse(payload);
      views.push(view);
      for (const waiter of waiters.filter((w) => w.matches(view))) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(view);
      }
    });
    const until = (matches: (view: SessionView) => boolean) => {
      const received = views.findLast(matches);
      if (received) return Promise.resolve(received);
      return new Promise<SessionView>((resolve) => waiters.push({ matches, resolve }));
    };
    await until(() => true);
    return {
      socket,
      views,
      until,
      send: async (event, body) =>
        realtimeAckSchema.parse(await socket.timeout(5_000).emitWithAck(event, body)),
    };
  };

  /** The `ApiError` a refused handshake carries. */
  const refusal = (auth: Record<string, unknown>) =>
    new Promise<ApiError>((resolve, reject) => {
      const socket = socketTo(auth);
      socket.on('connect', () => reject(new Error('the handshake was accepted')));
      socket.on('connect_error', (error: Error & { data?: unknown }) =>
        resolve(apiErrorSchema.parse(error.data)),
      );
    });

  beforeAll(async () => {
    server = await startApp({ env: { SESSION_TTL_HOURS: '24' }, rateLimits: false });
  });

  afterEach(() => {
    for (const socket of phones.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await server?.close();
  });

  it('sends the table on connect, to the host and to a guest', async () => {
    const { code, hostToken } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });

    const host = await connect(code, hostToken);
    const luis = await connect(code, guestToken);

    expect(host.views).toHaveLength(1);
    expect(host.views[0]).toMatchObject({ code, version: 1, assignments: bill.assignments });
    expect(luis.views[0]).toEqual(host.views[0]);
  });

  it('shows a guest claim on every phone at the table, with the split', async () => {
    const { code, hostToken } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });
    const host = await connect(code, hostToken);
    const luis = await connect(code, guestToken);

    const seenByHost = host.until((view) => view.assignments.l3 !== undefined);
    const seenByLuis = luis.until((view) => view.assignments.l3 !== undefined);
    expect(await luis.send(SESSION_EVENTS.claim, { lineId: 'l3' })).toEqual({ ok: true });

    const view = await seenByHost;
    expect(await seenByLuis).toEqual(view);
    expect(view.version).toBe(2);
    expect(view.assignments.l3).toEqual({ luis: 1 });
    expect(view.split.shares).toEqual([
      { personId: 'ana', subtotalCents: 250, tipCents: 0, totalCents: 250 },
      { personId: 'luis', subtotalCents: 1150, tipCents: 0, totalCents: 1150 },
    ]);
    expect(view.split.unassignedLineIds).toEqual(['l2']);
  });

  it('shows a guest who joins to everyone already connected', async () => {
    const { code, hostToken } = await open();
    const host = await connect(code, hostToken);

    const seen = host.until((view) => view.people.length === 3);
    const { personId } = await join(code, { displayName: 'Marta' });

    expect((await seen).people.at(-1)).toEqual({ id: personId, name: 'Marta', joined: true });
  });

  it('lets the host claim for anyone at the table, by shares, and give it back', async () => {
    const { code, hostToken } = await open();
    const host = await connect(code, hostToken);

    const claimed = host.until((view) => view.assignments.l2 !== undefined);
    await host.send(SESSION_EVENTS.claim, { lineId: 'l2', personId: 'ana', shares: 2 });
    await host.send(SESSION_EVENTS.claim, { lineId: 'l2', personId: 'luis' });
    expect((await claimed).assignments.l2).toEqual({ ana: 2 });
    const shared = await host.until((view) => view.assignments.l2?.luis === 1);
    expect(shared.split.shares.map((s) => s.subtotalCents)).toEqual([250 + 800, 250 + 400]);

    const back = host.until(
      (view) => view.assignments.l2?.luis === 1 && view.assignments.l2.ana === undefined,
    );
    expect(await host.send(SESSION_EVENTS.unclaim, { lineId: 'l2', personId: 'ana' })).toEqual({
      ok: true,
    });
    expect((await back).assignments.l2).toEqual({ luis: 1 });
  });

  it('refuses a guest claiming for someone else, and tells nobody', async () => {
    const { code, hostToken } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });
    const host = await connect(code, hostToken);
    const luis = await connect(code, guestToken);

    expect(await luis.send(SESSION_EVENTS.claim, { lineId: 'l2', personId: 'ana' })).toEqual({
      ok: false,
      error: { statusCode: 403, message: 'A guest can only claim lines for themselves' },
    });
    // A change that went through afterwards is the only one the host has seen since connecting.
    await luis.send(SESSION_EVENTS.claim, { lineId: 'l3' });
    await host.until((view) => view.assignments.l3 !== undefined);
    expect(host.views.map((view) => view.version)).toEqual([1, 2]);
    expect(host.views.at(-1)?.assignments.l2).toBeUndefined();
  });

  it.each([
    [
      'a line that is not on the bill',
      { lineId: 'l9' },
      { statusCode: 422, message: 'This line is not on the bill' },
    ],
    [
      'a body that does not match the contract',
      { lineId: 'l1', shares: 0 },
      {
        statusCode: 400,
        message: 'Invalid request',
        issues: [{ path: 'shares', message: 'Too small: expected number to be >=1' }],
      },
    ],
  ])('acknowledges %s with the error', async (_case, body, error) => {
    const { code } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });
    const luis = await connect(code, guestToken);

    expect(await luis.send(SESSION_EVENTS.claim, body)).toEqual({ ok: false, error });
  });

  it('answers the host 422 when it does not say who takes the line', async () => {
    const { code, hostToken } = await open();
    const host = await connect(code, hostToken);

    expect(await host.send(SESSION_EVENTS.claim, { lineId: 'l1' })).toEqual({
      ok: false,
      error: { statusCode: 422, message: 'The host must say who takes the line' },
    });
  });

  it('keeps every claim when guests claim at the same moment, in growing versions', async () => {
    const { code, hostToken } = await open();
    const guests = await Promise.all(
      ['Marta', 'Pablo', 'Sara', 'Rocío'].map(async (displayName) => {
        const { guestToken } = await join(code, { displayName });
        return connect(code, guestToken);
      }),
    );
    const host = await connect(code, hostToken);
    const start = host.views[0]?.version ?? 0;

    const acks = await Promise.all(
      guests.map((guest) => guest.send(SESSION_EVENTS.claim, { lineId: 'l2' })),
    );
    expect(acks).toEqual(guests.map(() => ({ ok: true })));

    const last = await host.until((view) => view.version === start + guests.length);
    expect(Object.keys(last.assignments.l2 ?? {})).toHaveLength(guests.length);
    expect(last.split.unassignedLineIds).toEqual(['l3']);
    const versions = host.views.map((view) => view.version);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('limits how many changes one connection sends at once', async () => {
    const { code } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });
    const luis = await connect(code, guestToken);

    const acks: RealtimeAck[] = [];
    for (let i = 0; i < 21; i++) acks.push(await luis.send(SESSION_EVENTS.claim, { lineId: 'l3' }));

    expect(acks.slice(0, 20).every((ack) => ack.ok)).toBe(true);
    expect(acks[20]).toEqual({
      ok: false,
      error: { statusCode: 429, message: 'Too many changes at once: wait a few seconds' },
    });
  });

  it('tells everyone at the table that the host closed it, then disconnects them', async () => {
    const { code, hostToken } = await open();
    const { guestToken } = await join(code, { personId: 'luis' });
    const host = await connect(code, hostToken);
    const luis = await connect(code, guestToken);
    const heard = [goodbye(host), goodbye(luis)];

    await http()
      .delete(`/sessions/${code}`)
      .set('Authorization', `Bearer ${hostToken}`)
      .expect(204);

    const expected = { closed: { code, reason: 'closed' }, disconnect: 'io server disconnect' };
    expect(await Promise.all(heard)).toEqual([expected, expected]);
    expect(await refusal({ code, token: guestToken })).toMatchObject({ statusCode: 404 });
  });

  describe('the handshake', () => {
    it('refuses a token that is not for this table', async () => {
      const { code } = await open();
      const other = await open();

      expect(await refusal({ code, token: other.hostToken })).toEqual({
        statusCode: 401,
        message: 'This token does not belong to this table',
      });
    });

    it('refuses a table that does not exist', async () => {
      expect(await refusal({ code: 'AAAAAAAAAAAAAAAAAAAAAA', token: 'x' })).toEqual({
        statusCode: 404,
        message: 'This table does not exist or has closed',
      });
    });

    it('refuses a handshake without a table and a token', async () => {
      expect(await refusal({ code: 'nope' })).toMatchObject({
        statusCode: 400,
        message: 'Invalid request',
        issues: [
          { path: 'code', message: 'is not a session code' },
          { path: 'token', message: 'Invalid input: expected string, received undefined' },
        ],
      });
    });
  });

  // Last: moving the clock expires every table this file opened.
  it('closes a table when its time is up: claims answer 404, the purge says so and disconnects', async () => {
    const { code, hostToken } = await open();
    const host = await connect(code, hostToken);

    server.clock.advanceHours(24);
    expect(await host.send(SESSION_EVENTS.claim, { lineId: 'l1', personId: 'ana' })).toMatchObject({
      ok: false,
      error: { statusCode: 404 },
    });

    const heard = goodbye(host);
    await server.app.get(SessionsPurger).purge();
    expect(await heard).toEqual({
      closed: { code, reason: 'expired' },
      disconnect: 'io server disconnect',
    });
  });
});
