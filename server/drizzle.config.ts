import { defineConfig } from 'drizzle-kit';

// `npm run db:generate` diffs src/database/schema.ts against drizzle/ and writes the next
// migration there. A migration that has been merged is never edited: write a new one.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
