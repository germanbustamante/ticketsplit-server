import { minutes, seconds, type ThrottlerOptions } from '@nestjs/throttler';

/**
 * Requests per client IP. Guests at one table usually share the restaurant's Wi-Fi, so one IP can
 * be a whole table, or several: the limits stop a script, not a busy Friday night. Each route
 * keeps its own count.
 *
 * Counts live in memory, which is right for one instance on Docker Compose (ADR 0001); more
 * instances need a shared store. Behind a reverse proxy, Express must trust it (`trust proxy`) or
 * every client looks like the proxy.
 */
export const RATE_LIMITS = {
  /** Any route without its own limit. */
  default: { ttl: minutes(1), limit: 300 },
  /** Opening a table writes a whole bill; a host opens one per meal. */
  createSession: { ttl: minutes(1), limit: 10 },
  /** Joining hands out a token; a table has at most 30 people. */
  joinSession: { ttl: minutes(1), limit: 30 },
  /**
   * Claims over one WebSocket connection (ADR 0007), counted per connection: a person ticks a few
   * lines in a burst, a script ticks hundreds.
   */
  liveEvents: { ttl: seconds(10), limit: 20 },
} as const satisfies Record<string, Omit<ThrottlerOptions, 'name'>>;
