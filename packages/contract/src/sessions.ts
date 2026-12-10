import { z } from 'zod';

import { LIMITS } from './limits.js';

/** Ids of people and lines come from the host's phone: short and URL-safe. */
export const idSchema = z
  .string()
  .regex(
    new RegExp(`^[A-Za-z0-9_-]{1,${LIMITS.idLength}}$`),
    `must be 1 to ${LIMITS.idLength} letters, digits, - or _`,
  );

/** 128 random bits in base64url: what the QR code carries and what a guest needs to join. */
export const sessionCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'is not a session code');

const text = (max: number) => z.string().trim().min(1, 'must not be empty').max(max);
const cents = z.number().int().min(0).max(LIMITS.lineCents);

export const personSchema = z.object({
  id: idSchema,
  name: text(LIMITS.nameLength),
});
export type SessionPerson = z.infer<typeof personSchema>;

export const lineSchema = z.object({
  id: idSchema,
  description: text(LIMITS.descriptionLength),
  quantity: z.number().int().min(1).max(LIMITS.quantity),
  /** Total price of the line, quantity already applied, in cents. */
  totalCents: cents,
});
export type SessionLine = z.infer<typeof lineSchema>;

export const tipSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('percent'), percent: z.number().min(0).max(100) }),
  z.object({ kind: z.literal('amount'), cents }),
]);
export type SessionTip = z.infer<typeof tipSchema>;

/** `{ lineId: { personId: shares } }`, the same shape the split uses. */
export const assignmentsSchema = z.record(
  idSchema,
  z.record(idSchema, z.number().int().min(1).max(LIMITS.shares)),
);
export type SessionAssignments = z.infer<typeof assignmentsSchema>;

function duplicates(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return [...repeated];
}

/** The host opens a table: the bill as it stands on their phone. The receipt photo never leaves it. */
export const createSessionRequestSchema = z
  .object({
    title: text(LIMITS.titleLength),
    currency: z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code such as EUR'),
    people: z.array(personSchema).max(LIMITS.people),
    lines: z.array(lineSchema).min(1, 'must have at least one line').max(LIMITS.lines),
    assignments: assignmentsSchema.default({}),
    tip: tipSchema.default({ kind: 'none' }),
  })
  .superRefine((bill, ctx) => {
    for (const id of duplicates(bill.people.map((p) => p.id))) {
      ctx.addIssue({ code: 'custom', path: ['people'], message: `repeats the id ${id}` });
    }
    for (const id of duplicates(bill.lines.map((l) => l.id))) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: `repeats the id ${id}` });
    }
    const lineIds = new Set(bill.lines.map((l) => l.id));
    const personIds = new Set(bill.people.map((p) => p.id));
    for (const [lineId, shares] of Object.entries(bill.assignments)) {
      if (!lineIds.has(lineId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', lineId],
          message: 'is not a line of the bill',
        });
      }
      for (const personId of Object.keys(shares)) {
        if (!personIds.has(personId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['assignments', lineId, personId],
            message: 'is not a person of the bill',
          });
        }
      }
    }
  });
export type CreateSessionRequest = z.input<typeof createSessionRequestSchema>;
export type ValidCreateSessionRequest = z.output<typeof createSessionRequestSchema>;

export const createSessionResponseSchema = z.object({
  code: sessionCodeSchema,
  /**
   * Proves the caller is the host: the Socket.IO handshake's `token`, and `Authorization: Bearer`
   * to close the table. Shown once: the server keeps only its hash.
   */
  hostToken: z.string(),
  expiresAt: z.iso.datetime(),
});
export type CreateSessionResponse = z.infer<typeof createSessionResponseSchema>;

/**
 * A guest joins either as someone new (`displayName`) or by taking a seat the host already added
 * to the bill (`personId`), so "Ana" typed by the host and "Ana" on her phone are one person.
 */
export const joinSessionRequestSchema = z
  .object({
    displayName: text(LIMITS.nameLength).optional(),
    personId: idSchema.optional(),
  })
  .refine((join) => (join.displayName === undefined) !== (join.personId === undefined), {
    message: 'must have either a displayName or a personId',
  });
export type JoinSessionRequest = z.infer<typeof joinSessionRequestSchema>;

export const joinSessionResponseSchema = z.object({
  personId: idSchema,
  /** Proves the caller is this person. Shown once: the server keeps only its hash. */
  guestToken: z.string(),
});
export type JoinSessionResponse = z.infer<typeof joinSessionResponseSchema>;

const anyCents = z.number().int();

/**
 * The split as the server computes it with `@ticketsplit/split-core` (ADR 0007): what every phone
 * at the table shows, cent for cent. People appear in the same order as in `people`.
 */
export const sessionSplitSchema = z.object({
  shares: z.array(
    z.object({
      personId: idSchema,
      subtotalCents: anyCents,
      tipCents: anyCents,
      totalCents: anyCents,
    }),
  ),
  linesTotalCents: anyCents,
  unassignedCents: anyCents,
  unassignedLineIds: z.array(idSchema),
  tipCents: anyCents,
  grandTotalCents: anyCents,
});
export type SessionSplit = z.infer<typeof sessionSplitSchema>;

/** What everyone at the table sees. Never carries a token or whose device is whose. */
export const sessionViewSchema = z.object({
  code: sessionCodeSchema,
  title: z.string(),
  currency: z.string(),
  tip: tipSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** Grows with every change: of two views of one table, the higher version is the newer. */
  version: z.number().int().min(0),
  /** In the order the host listed them, then guests in the order they joined. */
  people: z.array(personSchema.extend({ joined: z.boolean() })),
  lines: z.array(lineSchema),
  assignments: assignmentsSchema,
  split: sessionSplitSchema,
});
export type SessionView = z.infer<typeof sessionViewSchema>;
