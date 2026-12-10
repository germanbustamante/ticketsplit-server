import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  createSessionRequestSchema,
  joinSessionRequestSchema,
  type CreateSessionResponse,
  type JoinSessionRequest,
  type JoinSessionResponse,
  type SessionView,
  type ValidCreateSessionRequest,
} from '@ticketsplit/contract';
import type { Response } from 'express';

import { RATE_LIMITS } from '../common/rate-limits.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SessionsGateway } from './sessions.gateway.js';
import { SessionsService } from './sessions.service.js';

@Controller('sessions')
export class SessionsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly live: SessionsGateway,
  ) {}

  /** 201 with the code for the QR, the host token, and `Location` pointing at the session. */
  @Post()
  @Throttle({ default: RATE_LIMITS.createSession })
  async create(
    @Body(new ZodValidationPipe(createSessionRequestSchema)) bill: ValidCreateSessionRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CreateSessionResponse> {
    const created = await this.sessions.create(bill);
    response.location(`/sessions/${created.code}`);
    return created;
  }

  @Get(':code')
  view(@Param('code') code: string): Promise<SessionView> {
    return this.sessions.view(code);
  }

  /** 201 with the guest's person id and token; everyone at the table sees the new person. */
  @Post(':code/guests')
  @Throttle({ default: RATE_LIMITS.joinSession })
  async join(
    @Param('code') code: string,
    @Body(new ZodValidationPipe(joinSessionRequestSchema)) request: JoinSessionRequest,
  ): Promise<JoinSessionResponse> {
    const { joined, view } = await this.sessions.join(code, request);
    this.live.publish(view);
    return joined;
  }
}
