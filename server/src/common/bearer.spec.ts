import { UnauthorizedException } from '@nestjs/common';

import { bearerToken } from './bearer.js';

describe('bearerToken', () => {
  it('takes the token out of the header', () => {
    expect(bearerToken('Bearer abc-DEF_123')).toBe('abc-DEF_123');
  });

  it('accepts the scheme in any case, as RFC 7235 says', () => {
    expect(bearerToken('bearer abc')).toBe('abc');
  });

  it.each([undefined, '', 'Bearer', 'Bearer ', 'Basic abc', 'abc', `Bearer ${'x'.repeat(129)}`])(
    'answers 401 to %j',
    (header) => {
      expect(() => bearerToken(header)).toThrow(UnauthorizedException);
    },
  );
});
