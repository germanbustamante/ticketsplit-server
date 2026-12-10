import { Controller, Get, HttpCode, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { DATABASE_POOL, type DatabasePool } from '../database/database.js';

export interface HealthReport {
  status: 'ok' | 'unavailable';
  checks: { database: 'up' | 'down' };
}

/**
 * Liveness and readiness in one: 200 when the server can reach its database, 503 otherwise, so a
 * load balancer or `docker compose` stops sending traffic to an instance that can't serve it.
 */
// Probed by the orchestrator, not by people: never rate limited.
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: DatabasePool) {}

  @Get()
  @HttpCode(200)
  async check(): Promise<HealthReport> {
    const database = await this.databaseIsUp();
    if (!database) {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        checks: { database: 'down' },
      } satisfies HealthReport);
    }
    return { status: 'ok', checks: { database: 'up' } };
  }

  private async databaseIsUp(): Promise<boolean> {
    try {
      await this.pool.query('select 1');
      return true;
    } catch {
      return false;
    }
  }
}
