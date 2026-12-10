import { z } from 'zod';

import { apiErrorSchema } from './errors.js';
import { LIMITS } from './limits.js';
import { idSchema, sessionCodeSchema } from './sessions.js';

/**
 * Live claims (ADR 0007): a Socket.IO connection to the `/sessions` namespace, authenticated in the
 * handshake. Clients send claims with an acknowledgement; the server answers the ack and broadcasts
 * the whole session view, split included, to everyone at the table.
 */
export const REALTIME_NAMESPACE = '/sessions';

export const SESSION_EVENTS = {
  /** Client → server: take a line, or change how many shares of it you take. */
  claim: 'line:claim',
  /** Client → server: give a line back. */
  unclaim: 'line:unclaim',
  /** Server → clients: the session as it now stands. Sent on connect and after every change. */
  updated: 'session:updated',
  /** Server → clients: the table is gone; the server disconnects right after sending it. */
  closed: 'session:closed',
} as const;

/** `io(url + REALTIME_NAMESPACE, { auth })`: the table, and the host or guest token for it. */
export const realtimeAuthSchema = z.object({
  code: sessionCodeSchema,
  token: z.string().min(1, 'must not be empty').max(128),
});
export type RealtimeAuth = z.infer<typeof realtimeAuthSchema>;

/**
 * A guest claims for themselves. The host may also claim for anyone at the table (`personId`),
 * since the host often assigns for friends who never scan the QR.
 */
export const claimLineRequestSchema = z.object({
  lineId: idSchema,
  /** How many shares of the line this person takes: 2 of 3 croquettes is `shares: 2`. */
  shares: z.number().int().min(1).max(LIMITS.shares).default(1),
  personId: idSchema.optional(),
});
export type ClaimLineRequest = z.input<typeof claimLineRequestSchema>;
export type ValidClaimLineRequest = z.output<typeof claimLineRequestSchema>;

export const unclaimLineRequestSchema = z.object({
  lineId: idSchema,
  personId: idSchema.optional(),
});
export type UnclaimLineRequest = z.infer<typeof unclaimLineRequestSchema>;

/**
 * Why a table is gone: the host closed it (`DELETE /sessions/:code`), or its time ran out. A phone
 * tells the person which, instead of showing a dropped connection.
 */
export const sessionClosedSchema = z.object({
  code: sessionCodeSchema,
  reason: z.enum(['closed', 'expired']),
});
export type SessionClosed = z.infer<typeof sessionClosedSchema>;

/** The acknowledgement of every client event. The new state arrives as `session:updated`. */
export const realtimeAckSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: apiErrorSchema }),
]);
export type RealtimeAck = z.infer<typeof realtimeAckSchema>;
