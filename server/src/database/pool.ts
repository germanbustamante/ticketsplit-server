import { Logger } from '@nestjs/common';
import { Pool } from 'pg';

import type { DatabasePool } from './database.js';

const logger = new Logger('DatabasePool');

/**
 * Builds the connection pool the whole server shares.
 *
 * A client that sits idle in the pool can still lose its connection: Postgres restarts, a failover,
 * a network blip. node-postgres reports that as an `error` event on the pool, and an event emitter
 * with no `error` listener throws, which would take the whole process down. The listener logs it
 * instead; the pool drops the broken client, and the next query opens a fresh connection.
 */
export function createPool(connectionString: string): DatabasePool {
  const pool = new Pool({
    connectionString,
    max: 10,
    // Fail fast when the database is down: a request (or the health check) gets an error
    // in seconds instead of hanging on a connection that will never come.
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', (error) => {
    logger.warn(`An idle database connection was lost: ${error.message}`);
  });
  return pool;
}
