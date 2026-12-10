import { describe, expect, it } from 'vitest';

import {
  createSessionRequestSchema,
  joinSessionRequestSchema,
  sessionCodeSchema,
  type CreateSessionRequest,
} from './sessions.js';
import { LIMITS } from './limits.js';

const bill = (overrides: Partial<CreateSessionRequest> = {}): CreateSessionRequest => ({
  title: '  Bar Manolo  ',
  currency: 'EUR',
  people: [
    { id: 'ana', name: 'Ana' },
    { id: 'luis', name: 'Luis' },
  ],
  lines: [
    { id: 'l1', description: 'Cerveza', quantity: 2, totalCents: 500 },
    { id: 'l2', description: 'Tortilla', quantity: 1, totalCents: 1200 },
  ],
  assignments: { l1: { ana: 1, luis: 1 } },
  tip: { kind: 'percent', percent: 10 },
  ...overrides,
});

const messages = (input: unknown) => {
  const result = createSessionRequestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('createSessionRequestSchema', () => {
  it('accepts a bill and trims its text', () => {
    const parsed = createSessionRequestSchema.parse(bill());
    expect(parsed.title).toBe('Bar Manolo');
    expect(parsed.assignments).toEqual({ l1: { ana: 1, luis: 1 } });
  });

  it('defaults to no assignments and no tip', () => {
    const { assignments: _a, tip: _t, ...rest } = bill();
    const parsed = createSessionRequestSchema.parse(rest);
    expect(parsed.assignments).toEqual({});
    expect(parsed.tip).toEqual({ kind: 'none' });
  });

  it('accepts a bill with nobody on it yet: guests add themselves', () => {
    expect(messages(bill({ people: [], assignments: {} }))).toEqual([]);
  });

  it('rejects a bill without lines', () => {
    expect(messages(bill({ lines: [], assignments: {} }))).toEqual([
      'lines: must have at least one line',
    ]);
  });

  it('rejects repeated ids', () => {
    const people = [
      { id: 'ana', name: 'Ana' },
      { id: 'ana', name: 'Ana B' },
    ];
    expect(messages(bill({ people, assignments: {} }))).toEqual(['people: repeats the id ana']);
  });

  it('rejects assignments to lines or people that are not on the bill', () => {
    expect(messages(bill({ assignments: { l9: { ana: 1 }, l2: { pepe: 1 } } }))).toEqual([
      'assignments.l9: is not a line of the bill',
      'assignments.l2.pepe: is not a person of the bill',
    ]);
  });

  it.each([
    ['a negative price', { lines: [{ id: 'l1', description: 'x', quantity: 1, totalCents: -1 }] }],
    [
      'a fractional cent',
      { lines: [{ id: 'l1', description: 'x', quantity: 1, totalCents: 1.5 }] },
    ],
    ['an unsafe id', { people: [{ id: 'ana/../x', name: 'Ana' }] }],
    ['a blank name', { people: [{ id: 'ana', name: '   ' }] }],
    ['a lowercase currency', { currency: 'eur' }],
    ['a tip above 100 %', { tip: { kind: 'percent' as const, percent: 150 } }],
    ['zero shares', { assignments: { l1: { ana: 0 } } }],
  ])('rejects %s', (_case, overrides) => {
    expect(messages(bill({ assignments: {}, ...overrides }))).not.toEqual([]);
  });

  it('caps the size of a bill', () => {
    const lines = Array.from({ length: LIMITS.lines + 1 }, (_, i) => ({
      id: `l${i}`,
      description: 'Caña',
      quantity: 1,
      totalCents: 150,
    }));
    expect(messages(bill({ lines, assignments: {} }))).toEqual([
      `lines: Too big: expected array to have <=${LIMITS.lines} items`,
    ]);
  });
});

describe('joinSessionRequestSchema', () => {
  it('accepts someone new or a seat on the bill', () => {
    expect(joinSessionRequestSchema.parse({ displayName: ' Marta ' })).toEqual({
      displayName: 'Marta',
    });
    expect(joinSessionRequestSchema.parse({ personId: 'ana' })).toEqual({ personId: 'ana' });
  });

  it.each([[{}], [{ displayName: 'Ana', personId: 'ana' }]])(
    'needs exactly one of them: %j',
    (body) => {
      expect(joinSessionRequestSchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('sessionCodeSchema', () => {
  it('accepts 22 base64url characters only', () => {
    expect(sessionCodeSchema.safeParse('AbCdEfGhIjKlMnOpQr-_12').success).toBe(true);
    expect(sessionCodeSchema.safeParse('short').success).toBe(false);
    expect(sessionCodeSchema.safeParse('AbCdEfGhIjKlMnOpQr+/12').success).toBe(false);
  });
});
