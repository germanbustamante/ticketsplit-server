import { HttpException, HttpStatus, Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { SkipThrottle } from '@nestjs/throttler';
import {
  REALTIME_NAMESPACE,
  SESSION_EVENTS,
  claimLineRequestSchema,
  realtimeAuthSchema,
  unclaimLineRequestSchema,
  type RealtimeAck,
  type SessionClosed,
  type SessionView,
} from '@ticketsplit/contract';
import type { Namespace, Socket } from 'socket.io';
import type { z } from 'zod';

import { invalidRequest, toApiError } from '../common/api-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { RATE_LIMITS } from '../common/rate-limits.js';
import { SessionsService, type Actor } from './sessions.service.js';

/** What a connection carries once its handshake has proved who it is. */
interface Seat {
  code: string;
  actor: Actor;
  /** The connection's own rate-limit window. */
  window: { startedAt: number; events: number };
}

/** What the server sends; clients' events are handled by @SubscribeMessage and acknowledged. */
interface ServerEvents {
  [SESSION_EVENTS.updated]: (view: SessionView) => void;
  [SESSION_EVENTS.closed]: (closed: SessionClosed) => void;
}
type NoEvents = Record<string, never>;
type SeatedSocket = Socket<NoEvents, ServerEvents, NoEvents, Seat>;
type SessionsNamespace = Namespace<NoEvents, ServerEvents, NoEvents, Seat>;

const room = (code: string) => `session:${code}`;

/**
 * Live claims (ADR 0007). A phone connects to `/sessions` with the table's code and its host or
 * guest token; the handshake is refused (`connect_error` with an `ApiError` in `data`) unless the
 * token belongs to that live table. On connect it receives the table; after every change, everyone
 * at the table receives it again, whole, with the split and a version.
 *
 * The REST API's per-IP throttler does not apply here: each connection has its own limit.
 */
@SkipThrottle()
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class SessionsGateway
  implements OnGatewayInit<SessionsNamespace>, OnGatewayConnection<SeatedSocket>
{
  private readonly logger = new Logger(SessionsGateway.name);

  @WebSocketServer()
  private readonly namespace!: SessionsNamespace;

  constructor(
    private readonly sessions: SessionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  afterInit(namespace: SessionsNamespace): void {
    namespace.use((socket, next) => {
      this.seat(socket).then(
        () => next(),
        (error: unknown) => next(this.refusal(error)),
      );
    });
  }

  async handleConnection(socket: SeatedSocket): Promise<void> {
    const { code } = socket.data;
    await socket.join(room(code));
    try {
      socket.emit(SESSION_EVENTS.updated, await this.sessions.view(code));
    } catch (error) {
      // The table closed between the handshake and now: nothing to show.
      this.logger.debug(`Closing a connection to a table that is gone: ${String(error)}`);
      socket.disconnect(true);
    }
  }

  @SubscribeMessage(SESSION_EVENTS.claim)
  claim(
    @ConnectedSocket() socket: SeatedSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck> {
    return this.handle(socket, claimLineRequestSchema, body, (code, actor, request) =>
      this.sessions.claim(code, actor, request),
    );
  }

  @SubscribeMessage(SESSION_EVENTS.unclaim)
  unclaim(
    @ConnectedSocket() socket: SeatedSocket,
    @MessageBody() body: unknown,
  ): Promise<RealtimeAck> {
    return this.handle(socket, unclaimLineRequestSchema, body, (code, actor, request) =>
      this.sessions.unclaim(code, actor, request),
    );
  }

  /** Sends the table to everyone connected to it. */
  publish(view: SessionView): void {
    this.namespace.to(room(view.code)).emit(SESSION_EVENTS.updated, view);
  }

  /**
   * Tells everyone at tables that no longer exist why, then disconnects them. Packets to one socket
   * leave in order, so `session:closed` arrives before the disconnect.
   */
  close(codes: readonly string[], reason: SessionClosed['reason']): void {
    for (const code of codes) {
      this.namespace.to(room(code)).emit(SESSION_EVENTS.closed, { code, reason });
      this.namespace.in(room(code)).disconnectSockets(true);
    }
  }

  private async seat(socket: SeatedSocket): Promise<void> {
    const auth = realtimeAuthSchema.safeParse(socket.handshake.auth);
    if (!auth.success) throw new HttpException(invalidRequest(auth.error), HttpStatus.BAD_REQUEST);
    const actor = await this.sessions.authenticate(auth.data.code, auth.data.token);
    socket.data = {
      code: auth.data.code,
      actor,
      window: { startedAt: this.clock.now().getTime(), events: 0 },
    };
  }

  private refusal(error: unknown): Error {
    const apiError = toApiError(error);
    if (apiError.statusCode >= 500) this.logger.error(`Handshake failed: ${String(error)}`);
    return Object.assign(new Error(apiError.message), { data: apiError });
  }

  /** Validates, applies, acknowledges and broadcasts one client event. */
  private async handle<Schema extends z.ZodType>(
    socket: SeatedSocket,
    schema: Schema,
    body: unknown,
    apply: (code: string, actor: Actor, request: z.output<Schema>) => Promise<SessionView>,
  ): Promise<RealtimeAck> {
    try {
      this.countEvent(socket);
      const request = schema.safeParse(body);
      if (!request.success) return { ok: false, error: invalidRequest(request.error) };
      const view = await apply(socket.data.code, socket.data.actor, request.data);
      this.publish(view);
      return { ok: true };
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.statusCode >= 500) this.logger.error(`A live event failed: ${String(error)}`);
      return { ok: false, error: apiError };
    }
  }

  private countEvent(socket: SeatedSocket): void {
    const { ttl, limit } = RATE_LIMITS.liveEvents;
    const now = this.clock.now().getTime();
    const window = socket.data.window;
    if (now - window.startedAt >= ttl) {
      window.startedAt = now;
      window.events = 0;
    }
    window.events += 1;
    if (window.events > limit) {
      throw new HttpException(
        'Too many changes at once: wait a few seconds',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
