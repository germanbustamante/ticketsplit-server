import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/node-postgres/migrator';

import type { Database } from './database.js';

/** drizzle/ sits next to src/ and dist/, so the same path works from source and from the build. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

/**
 * Applies the pending migrations, in one transaction, before the server takes requests. One
 * instance on localhost (ADR 0001) makes this safe at boot; several instances would move it to a
 * release step.
 */
export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
