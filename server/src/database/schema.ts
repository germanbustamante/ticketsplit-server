import type { SessionTip } from '@ticketsplit/contract';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The server's tables, in Drizzle. Change a table here, then `npm run db:generate` writes the
 * migration in drizzle/.
 *
 * A table session is a snapshot of the host's bill: its lines, its people and who takes what. Ids
 * of lines and people come from the host's phone, so they are unique only within their session.
 * Everything hangs off `sessions` with ON DELETE CASCADE: purging an expired session is one delete.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** What the QR code carries; 128 random bits, so it cannot be guessed. */
    code: text('code').notNull().unique(),
    /** SHA-256 of the host token: a database leak does not let anyone act as the host. */
    hostTokenHash: text('host_token_hash').notNull(),
    title: text('title').notNull(),
    currency: text('currency').notNull(),
    tip: jsonb('tip').$type<SessionTip>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /**
     * Grows by one with every change (a guest joins, a line is claimed), under the session's row
     * lock. Live updates carry it, so a client keeps the newest view when two arrive out of order.
     */
    version: integer('version').notNull().default(0),
  },
  (t) => [index('sessions_expires_at_idx').on(t.expiresAt)],
);

export const sessionLines = pgTable(
  'session_lines',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    position: integer('position').notNull(),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull(),
    totalCents: integer('total_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.id] }),
    check('session_lines_quantity_positive', sql`${t.quantity} > 0`),
    check('session_lines_total_not_negative', sql`${t.totalCents} >= 0`),
  ],
);

/**
 * The people at the table. The host lists some on the bill; guests take one of those seats or add
 * themselves when they join. A seat with a token hash belongs to a device.
 */
export const sessionPeople = pgTable(
  'session_people',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    tokenHash: text('token_hash'),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.id] }),
    uniqueIndex('session_people_token_hash_idx').on(t.tokenHash),
  ],
);

/** Who takes part in each line and with how many shares: the split's `Assignments`, as rows. */
export const sessionAssignments = pgTable(
  'session_assignments',
  {
    sessionId: uuid('session_id').notNull(),
    lineId: text('line_id').notNull(),
    personId: text('person_id').notNull(),
    shares: integer('shares').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.lineId, t.personId] }),
    foreignKey({
      columns: [t.sessionId, t.lineId],
      foreignColumns: [sessionLines.sessionId, sessionLines.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sessionId, t.personId],
      foreignColumns: [sessionPeople.sessionId, sessionPeople.id],
    }).onDelete('cascade'),
    check('session_assignments_shares_positive', sql`${t.shares} > 0`),
  ],
);
