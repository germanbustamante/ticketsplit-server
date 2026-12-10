import { UnauthorizedException } from '@nestjs/common';

/**
 * The token of an `Authorization: Bearer <token>` header (RFC 6750). Anything else is a 401: the
 * caller has not said who they are.
 */
export function bearerToken(header: string | undefined): string {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{1,128})$/i.exec(header?.trim() ?? '');
  if (!match?.[1]) throw new UnauthorizedException('Send the host token as Authorization: Bearer');
  return match[1];
}
