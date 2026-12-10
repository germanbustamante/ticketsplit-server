import { Module } from '@nestjs/common';

import { CLOCK, systemClock } from '../common/clock.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsGateway } from './sessions.gateway.js';
import { SessionsPurger } from './sessions.purger.js';
import { SessionsService } from './sessions.service.js';

@Module({
  controllers: [SessionsController],
  providers: [
    SessionsService,
    SessionsGateway,
    SessionsPurger,
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [SessionsService],
})
export class SessionsModule {}
