import { describe, expect, it } from 'vitest';

import {
  claimLineRequestSchema,
  realtimeAckSchema,
  realtimeAuthSchema,
  sessionClosedSchema,
  unclaimLineRequestSchema,
} from './realtime.js';

const code = 'AAAAAAAAAAAAAAAAAAAAAA';

describe('realtimeAuthSchema', () => {
  it('takes a session code and a token', () => {
    expect(realtimeAuthSchema.parse({ code, token: 'secret' })).toEqual({ code, token: 'secret' });
  });

  it.each([
    [{ token: 'secret' }, 'code'],
    [{ code: 'short', token: 'secret' }, 'code'],
    [{ code, token: '' }, 'token'],
    [{ code, token: 'x'.repeat(129) }, 'token'],
  ])('rejects %j at %s', (auth, path) => {
    const result = realtimeAuthSchema.safeParse(auth);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual([path]);
  });
});

describe('claimLineRequestSchema', () => {
  it('takes one share unless told otherwise', () => {
    expect(claimLineRequestSchema.parse({ lineId: 'l1' })).toEqual({ lineId: 'l1', shares: 1 });
  });

  it('lets the host claim for someone at the table', () => {
    expect(claimLineRequestSchema.parse({ lineId: 'l1', shares: 2, personId: 'ana' })).toEqual({
      lineId: 'l1',
      shares: 2,
      personId: 'ana',
    });
  });

  it.each([0, 100, 1.5])('rejects %s shares', (shares) => {
    expect(claimLineRequestSchema.safeParse({ lineId: 'l1', shares }).success).toBe(false);
  });

  it('rejects an id that is not one', () => {
    expect(claimLineRequestSchema.safeParse({ lineId: 'l 1' }).success).toBe(false);
  });
});

describe('unclaimLineRequestSchema', () => {
  it('needs the line', () => {
    expect(unclaimLineRequestSchema.safeParse({}).success).toBe(false);
    expect(unclaimLineRequestSchema.parse({ lineId: 'l1' })).toEqual({ lineId: 'l1' });
  });
});

describe('realtimeAckSchema', () => {
  it('is either ok or an API error', () => {
    expect(realtimeAckSchema.parse({ ok: true })).toEqual({ ok: true });
    const failed = { ok: false, error: { statusCode: 403, message: 'Not yours' } };
    expect(realtimeAckSchema.parse(failed)).toEqual(failed);
    expect(realtimeAckSchema.safeParse({ ok: false }).success).toBe(false);
  });
});

describe('sessionClosedSchema', () => {
  it.each(['closed', 'expired'])('says the table %s', (reason) => {
    expect(sessionClosedSchema.parse({ code, reason })).toEqual({ code, reason });
  });

  it('rejects any other reason', () => {
    expect(sessionClosedSchema.safeParse({ code, reason: 'gone' }).success).toBe(false);
  });
});
