import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LIMITS,
  sessionCodeSchema,
  type CreateSessionResponse,
  type JoinSessionRequest,
  type JoinSessionResponse,
  type SessionAssignments,
  type SessionView,
  type ValidCreateSessionRequest,
} from '@ticketsplit/contract';
import { and, asc, count, eq, gt, isNull, lte, max } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { CLOCK, type Clock } from '../common/clock.js';
import type { Env } from '../config/env.js';
import { DATABASE, type Database } from '../database/database.js';
import { sessionAssignments, sessionLines, sessionPeople, sessions } from '../database/schema.js';
import { hashToken, newSessionCode, newToken } from './tokens.js';

const HOUR_MS = 3_600_000;

@Injectable()
export class SessionsService {
  private readonly ttlMs: number;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('SESSION_TTL_HOURS', { infer: true }) * HOUR_MS;
  }

  /** Opens a table from the host's bill. The host token comes back once and is never stored. */
  async create(bill: ValidCreateSessionRequest): Promise<CreateSessionResponse> {
    const code = newSessionCode();
    const hostToken = newToken();
    const createdAt = this.clock.now();
    const expiresAt = new Date(createdAt.getTime() + this.ttlMs);

    await this.db.transaction(async (tx) => {
      const [session] = await tx
        .insert(sessions)
        .values({
          code,
          hostTokenHash: hashToken(hostToken),
          title: bill.title,
          currency: bill.currency,
          tip: bill.tip,
          createdAt,
          expiresAt,
        })
        .returning({ id: sessions.id });
      if (!session) throw new Error('Inserting a session returned no row');
      const sessionId = session.id;

      await tx
        .insert(sessionLines)
        .values(bill.lines.map((line, position) => ({ sessionId, position, ...line })));
      if (bill.people.length > 0) {
        await tx
          .insert(sessionPeople)
          .values(bill.people.map((person, position) => ({ sessionId, position, ...person })));
      }
      const assignments = Object.entries(bill.assignments).flatMap(([lineId, shares]) =>
        Object.entries(shares).map(([personId, personShares]) => ({
          sessionId,
          lineId,
          personId,
          shares: personShares,
        })),
      );
      if (assignments.length > 0) await tx.insert(sessionAssignments).values(assignments);
    });

    return { code, hostToken, expiresAt: expiresAt.toISOString() };
  }

  /** What everyone at the table sees. An expired session no longer exists, purged or not. */
  async view(code: string): Promise<SessionView> {
    const session = await this.findLive(this.db, code);
    const [people, lines, assignmentRows] = await Promise.all([
      this.db
        .select({
          id: sessionPeople.id,
          name: sessionPeople.name,
          tokenHash: sessionPeople.tokenHash,
        })
        .from(sessionPeople)
        .where(eq(sessionPeople.sessionId, session.id))
        .orderBy(asc(sessionPeople.position)),
      this.db
        .select({
          id: sessionLines.id,
          description: sessionLines.description,
          quantity: sessionLines.quantity,
          totalCents: sessionLines.totalCents,
        })
        .from(sessionLines)
        .where(eq(sessionLines.sessionId, session.id))
        .orderBy(asc(sessionLines.position)),
      this.db
        .select({
          lineId: sessionAssignments.lineId,
          personId: sessionAssignments.personId,
          shares: sessionAssignments.shares,
        })
        .from(sessionAssignments)
        .where(eq(sessionAssignments.sessionId, session.id)),
    ]);

    const assignments: SessionAssignments = {};
    for (const { lineId, personId, shares } of assignmentRows) {
      (assignments[lineId] ??= {})[personId] = shares;
    }

    return {
      code: session.code,
      title: session.title,
      currency: session.currency,
      tip: session.tip,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      people: people.map(({ id, name, tokenHash }) => ({ id, name, joined: tokenHash !== null })),
      lines,
      assignments,
    };
  }

  /**
   * A guest joins: takes a free seat the host listed, or adds a new one. The session row is locked
   * for the length of the transaction, so two guests cannot take the same seat or overfill the
   * table at the same moment.
   */
  async join(code: string, request: JoinSessionRequest): Promise<JoinSessionResponse> {
    const guestToken = newToken();
    const tokenHash = hashToken(guestToken);

    const personId = await this.db.transaction(async (tx) => {
      const session = await this.findLive(tx, code, { lock: true });
      const joinedAt = this.clock.now();

      if (request.personId !== undefined) {
        const [seat] = await tx
          .update(sessionPeople)
          .set({ tokenHash, joinedAt })
          .where(
            and(
              eq(sessionPeople.sessionId, session.id),
              eq(sessionPeople.id, request.personId),
              isNull(sessionPeople.tokenHash),
            ),
          )
          .returning({ id: sessionPeople.id });
        if (seat) return seat.id;
        const [exists] = await tx
          .select({ id: sessionPeople.id })
          .from(sessionPeople)
          .where(
            and(eq(sessionPeople.sessionId, session.id), eq(sessionPeople.id, request.personId)),
          );
        if (exists) throw new ConflictException('Someone has already taken this seat');
        throw new UnprocessableEntityException('This person is not on the bill');
      }

      const name = request.displayName;
      if (name === undefined) {
        throw new Error('The contract guarantees a displayName when there is no personId');
      }
      const [table] = await tx
        .select({ people: count(), lastPosition: max(sessionPeople.position) })
        .from(sessionPeople)
        .where(eq(sessionPeople.sessionId, session.id));
      if ((table?.people ?? 0) >= LIMITS.people) {
        throw new ConflictException(`The table is full: ${LIMITS.people} people at most`);
      }
      const id = randomUUID();
      await tx.insert(sessionPeople).values({
        sessionId: session.id,
        id,
        position: (table?.lastPosition ?? -1) + 1,
        name,
        tokenHash,
        joinedAt,
      });
      return id;
    });

    return { personId, guestToken };
  }

  /** Deletes every expired session with its lines, people and assignments. Returns how many. */
  async purgeExpired(): Promise<number> {
    const purged = await this.db
      .delete(sessions)
      .where(lte(sessions.expiresAt, this.clock.now()))
      .returning({ id: sessions.id });
    return purged.length;
  }

  private async findLive(
    db: Pick<Database, 'select'>,
    code: string,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<typeof sessions.$inferSelect> {
    // A malformed code cannot exist: answer as for any unknown one, without touching the database.
    if (!sessionCodeSchema.safeParse(code).success) throw new SessionNotFoundException();
    const query = db
      .select()
      .from(sessions)
      .where(and(eq(sessions.code, code), gt(sessions.expiresAt, this.clock.now())));
    const [session] = await (lock ? query.for('update') : query);
    if (!session) throw new SessionNotFoundException();
    return session;
  }
}

export class SessionNotFoundException extends NotFoundException {
  constructor() {
    super('This table does not exist or has closed');
  }
}
