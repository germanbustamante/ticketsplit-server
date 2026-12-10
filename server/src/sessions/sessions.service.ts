import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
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
  type UnclaimLineRequest,
  type ValidClaimLineRequest,
  type ValidCreateSessionRequest,
} from '@ticketsplit/contract';
import { computeSplit } from '@ticketsplit/split-core';
import { and, asc, count, eq, gt, isNull, lte, max, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { CLOCK, type Clock } from '../common/clock.js';
import type { Env } from '../config/env.js';
import { DATABASE, type Database } from '../database/database.js';
import { sessionAssignments, sessionLines, sessionPeople, sessions } from '../database/schema.js';
import { hashToken, newSessionCode, newToken } from './tokens.js';

const HOUR_MS = 3_600_000;

type Session = typeof sessions.$inferSelect;
type Reader = Pick<Database, 'select'>;

/** Who is behind a token: the host, or one person at the table. */
export type Actor = { kind: 'host' } | { kind: 'guest'; personId: string };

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
    return this.readView(this.db, await this.findLive(this.db, code));
  }

  /**
   * A guest joins: takes a free seat the host listed, or adds a new one. The session row is locked
   * for the length of the transaction, so two guests cannot take the same seat or overfill the
   * table at the same moment. Returns the table as it stands after the join, for everyone else.
   */
  async join(
    code: string,
    request: JoinSessionRequest,
  ): Promise<{ joined: JoinSessionResponse; view: SessionView }> {
    const guestToken = newToken();
    const tokenHash = hashToken(guestToken);

    return this.db.transaction(async (tx) => {
      const session = await this.findLive(tx, code, { lock: true });
      const joinedAt = this.clock.now();
      let personId: string;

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
        if (!seat) {
          if (await this.hasPerson(tx, session, request.personId)) {
            throw new ConflictException('Someone has already taken this seat');
          }
          throw new UnprocessableEntityException('This person is not on the bill');
        }
        personId = seat.id;
      } else {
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
        personId = randomUUID();
        await tx.insert(sessionPeople).values({
          sessionId: session.id,
          id: personId,
          position: (table?.lastPosition ?? -1) + 1,
          name,
          tokenHash,
          joinedAt,
        });
      }

      const view = await this.readView(tx, await this.bumpVersion(tx, session));
      return { joined: { personId, guestToken }, view };
    });
  }

  /** The host or the guest a token belongs to, at a live table. */
  async authenticate(code: string, token: string): Promise<Actor> {
    const session = await this.findLive(this.db, code);
    const tokenHash = hashToken(token);
    if (tokenHash === session.hostTokenHash) return { kind: 'host' };
    const [person] = await this.db
      .select({ id: sessionPeople.id })
      .from(sessionPeople)
      .where(and(eq(sessionPeople.sessionId, session.id), eq(sessionPeople.tokenHash, tokenHash)));
    if (!person) throw new UnauthorizedException('This token does not belong to this table');
    return { kind: 'guest', personId: person.id };
  }

  /**
   * Someone takes a line, or changes how many shares of it they take. A guest claims only for
   * themselves; the host for anyone at the table. Returns the table after the change.
   */
  async claim(code: string, actor: Actor, request: ValidClaimLineRequest): Promise<SessionView> {
    return this.changeAssignment(code, actor, request, async (tx, session, personId) => {
      await tx
        .insert(sessionAssignments)
        .values({ sessionId: session.id, lineId: request.lineId, personId, shares: request.shares })
        .onConflictDoUpdate({
          target: [
            sessionAssignments.sessionId,
            sessionAssignments.lineId,
            sessionAssignments.personId,
          ],
          set: { shares: request.shares },
        });
    });
  }

  /** Someone gives a line back. Giving back a line one does not have changes nothing. */
  async unclaim(code: string, actor: Actor, request: UnclaimLineRequest): Promise<SessionView> {
    return this.changeAssignment(code, actor, request, async (tx, session, personId) => {
      await tx
        .delete(sessionAssignments)
        .where(
          and(
            eq(sessionAssignments.sessionId, session.id),
            eq(sessionAssignments.lineId, request.lineId),
            eq(sessionAssignments.personId, personId),
          ),
        );
    });
  }

  /**
   * The host closes the table before it expires: it is deleted at once, with everything it held.
   * Only the host may; a guest's token gets 403.
   */
  async close(code: string, token: string): Promise<void> {
    const actor = await this.authenticate(code, token);
    if (actor.kind !== 'host') throw new ForbiddenException('Only the host can close the table');
    await this.db.delete(sessions).where(eq(sessions.code, code));
  }

  /** Deletes every expired session with its lines, people and assignments. Returns their codes. */
  async purgeExpired(): Promise<string[]> {
    const purged = await this.db
      .delete(sessions)
      .where(lte(sessions.expiresAt, this.clock.now()))
      .returning({ code: sessions.code });
    return purged.map(({ code }) => code);
  }

  private async changeAssignment(
    code: string,
    actor: Actor,
    request: { lineId: string; personId?: string | undefined },
    change: (tx: Transaction, session: Session, personId: string) => Promise<void>,
  ): Promise<SessionView> {
    const personId = this.claimant(actor, request.personId);
    return this.db.transaction(async (tx) => {
      const session = await this.findLive(tx, code, { lock: true });
      const [line] = await tx
        .select({ id: sessionLines.id })
        .from(sessionLines)
        .where(and(eq(sessionLines.sessionId, session.id), eq(sessionLines.id, request.lineId)));
      if (!line) throw new UnprocessableEntityException('This line is not on the bill');
      if (!(await this.hasPerson(tx, session, personId))) {
        throw new UnprocessableEntityException('This person is not on the bill');
      }
      await change(tx, session, personId);
      return this.readView(tx, await this.bumpVersion(tx, session));
    });
  }

  /** Whose line it is: a guest's own, or whoever the host names. */
  private claimant(actor: Actor, personId: string | undefined): string {
    if (actor.kind === 'host') {
      if (personId === undefined) {
        throw new UnprocessableEntityException('The host must say who takes the line');
      }
      return personId;
    }
    if (personId !== undefined && personId !== actor.personId) {
      throw new ForbiddenException('A guest can only claim lines for themselves');
    }
    return actor.personId;
  }

  private async hasPerson(db: Reader, session: Session, personId: string): Promise<boolean> {
    const [person] = await db
      .select({ id: sessionPeople.id })
      .from(sessionPeople)
      .where(and(eq(sessionPeople.sessionId, session.id), eq(sessionPeople.id, personId)));
    return person !== undefined;
  }

  private async bumpVersion(tx: Transaction, session: Session): Promise<Session> {
    const [bumped] = await tx
      .update(sessions)
      .set({ version: sql`${sessions.version} + 1` })
      .where(eq(sessions.id, session.id))
      .returning();
    if (!bumped) throw new Error('A locked session disappeared');
    return bumped;
  }

  /** The table as everyone sees it, with the split computed here so every phone shows the same. */
  private async readView(db: Reader, session: Session): Promise<SessionView> {
    // One after the other: inside a transaction they share one connection anyway.
    const people = await db
      .select({
        id: sessionPeople.id,
        name: sessionPeople.name,
        tokenHash: sessionPeople.tokenHash,
      })
      .from(sessionPeople)
      .where(eq(sessionPeople.sessionId, session.id))
      .orderBy(asc(sessionPeople.position));
    const lines = await db
      .select({
        id: sessionLines.id,
        description: sessionLines.description,
        quantity: sessionLines.quantity,
        totalCents: sessionLines.totalCents,
      })
      .from(sessionLines)
      .where(eq(sessionLines.sessionId, session.id))
      .orderBy(asc(sessionLines.position));
    const assignmentRows = await db
      .select({
        lineId: sessionAssignments.lineId,
        personId: sessionAssignments.personId,
        shares: sessionAssignments.shares,
      })
      .from(sessionAssignments)
      .where(eq(sessionAssignments.sessionId, session.id));

    const assignments: SessionAssignments = {};
    for (const { lineId, personId, shares } of assignmentRows) {
      (assignments[lineId] ??= {})[personId] = shares;
    }
    const split = computeSplit({
      id: session.code,
      title: session.title,
      createdAt: session.createdAt.toISOString(),
      currency: session.currency,
      people: people.map(({ id, name }) => ({ id, name })),
      lines,
      assignments,
      tip: session.tip,
    });

    return {
      code: session.code,
      title: session.title,
      currency: session.currency,
      tip: session.tip,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      version: session.version,
      people: people.map(({ id, name, tokenHash }) => ({ id, name, joined: tokenHash !== null })),
      lines,
      assignments,
      split,
    };
  }

  private async findLive(
    db: Reader,
    code: string,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<Session> {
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

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export class SessionNotFoundException extends NotFoundException {
  constructor() {
    super('This table does not exist or has closed');
  }
}
