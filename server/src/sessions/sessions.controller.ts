import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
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

import { bearerToken } from '../common/bearer.js';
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

  /**
   * 204: the host closes the table (`Authorization: Bearer <hostToken>`). Everyone connected hears
   * `session:closed` and is disconnected; the code answers 404 from then on.
   */
  @Delete(':code')
  @HttpCode(HttpStatus.NO_CONTENT)
  async close(
    @Param('code') code: string,
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    try {
      await this.sessions.close(code, bearerToken(authorization));
    } catch (error) {
      // RFC 6750: a 401 names the scheme the caller should have used.
      if (error instanceof UnauthorizedException) response.setHeader('WWW-Authenticate', 'Bearer');
      throw error;
    }
    this.live.close([code], 'closed');
  }
}
