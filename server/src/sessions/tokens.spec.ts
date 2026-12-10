import { sessionCodeSchema } from '@ticketsplit/contract';

import { hashToken, newSessionCode, newToken } from './tokens.js';

describe('tokens', () => {
  it('makes session codes the contract accepts, never the same twice', () => {
    const codes = Array.from({ length: 1_000 }, newSessionCode);
    expect(codes.every((code) => sessionCodeSchema.safeParse(code).success)).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('makes 256-bit tokens', () => {
    expect(Buffer.from(newToken(), 'base64url')).toHaveLength(32);
  });

  it('hashes a token the same way every time, and never to the token itself', () => {
    const token = newToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });
});
