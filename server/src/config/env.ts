import { z } from 'zod';

/**
 * Every setting the server reads from the environment, validated once at startup: a missing or
 * malformed variable stops the boot with a message naming it, instead of failing on the first
 * request that needs it. Secrets come only from the environment, never from the repository.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// connection URL' })
    .describe('PostgreSQL connection URL'),
  /** How long a table session lives. Long enough for the longest sobremesa, short enough to forget it. */
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(48).default(24),
});

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvironmentError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/** For `ConfigModule.forRoot({ validate })`: the parsed, typed environment, or a readable error. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (result.success) return result.data;
  throw new InvalidEnvironmentError(
    result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
  );
}
