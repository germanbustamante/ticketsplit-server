import { createHash, randomBytes } from 'node:crypto';

/** 128 random bits, 22 base64url characters: short enough for a QR code, impossible to guess. */
export function newSessionCode(): string {
  return randomBytes(16).toString('base64url');
}

/** 256 random bits. Handed to the client once; only its hash is stored. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * A plain SHA-256 is enough here, unlike for passwords: the token is random and long, so there is
 * nothing to brute-force, and lookup by hash stays an index hit.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
