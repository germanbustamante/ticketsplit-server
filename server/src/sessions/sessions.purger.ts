import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { SessionsGateway } from './sessions.gateway.js';
import { SessionsService } from './sessions.service.js';

/**
 * Deletes expired sessions every hour. Reads already ignore them, so the purge is about not
 * keeping people's names and bills longer than the table lasts.
 */
@Injectable()
export class SessionsPurger {
  private readonly logger = new Logger(SessionsPurger.name);

  constructor(
    private readonly sessions: SessionsService,
    private readonly live: SessionsGateway,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'purge-expired-sessions' })
  async purge(): Promise<void> {
    try {
      const purged = await this.sessions.purgeExpired();
      this.live.close(purged, 'expired');
      if (purged.length > 0) this.logger.log(`Purged ${purged.length} expired session(s)`);
    } catch (error) {
      // A missed run is not fatal: the next one deletes what this one could not.
      this.logger.error(`Purging expired sessions failed: ${String(error)}`);
    }
  }
}
