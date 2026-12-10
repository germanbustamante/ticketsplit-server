import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import type { Env } from '../config/env.js';
import { DATABASE, DATABASE_POOL, type Database, type DatabasePool } from './database.js';
import { runMigrations } from './migrations.js';
import * as schema from './schema.js';

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): DatabasePool =>
        new Pool({
          connectionString: config.get('DATABASE_URL', { infer: true }),
          max: 10,
          // Fail fast when the database is down: a request (or the health check) gets an error
          // in seconds instead of hanging on a connection that will never come.
          connectionTimeoutMillis: 3_000,
          idleTimeoutMillis: 30_000,
        }),
    },
    {
      provide: DATABASE,
      inject: [DATABASE_POOL],
      useFactory: (pool: DatabasePool): Database => drizzle({ client: pool, schema }),
    },
  ],
  exports: [DATABASE, DATABASE_POOL],
})
export class DatabaseModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(DATABASE_POOL) private readonly pool: DatabasePool,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await runMigrations(this.db);
    this.logger.log('Database migrations applied');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
