import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

import type { Env } from './config/env.js';

/**
 * Socket.IO with the same allowed origins as the REST API. The gateway's decorator options are
 * fixed at compile time; the origins come from the environment, so they are added here.
 */
class CorsIoAdapter extends IoAdapter {
  constructor(
    app: INestApplication,
    private readonly origins: string[],
  ) {
    super(app);
  }

  // Nest always passes the gateway's options (its namespace, at least).
  override createIOServer(port: number, options: ServerOptions): Server {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.origins, methods: ['GET', 'POST'] },
    });
  }
}

/**
 * What every running copy of the app needs beyond its modules, shared by `main.ts` and the e2e
 * tests so they test what ships.
 *
 * Cross-origin: only `CORS_ORIGINS` (the guest page) may read our answers from a browser. Tokens
 * travel in the `Authorization` header and the Socket.IO handshake, never in cookies, so there is
 * no credentialed mode and nothing a foreign page could ride on.
 */
export function configureApp(app: INestApplication): void {
  // SIGTERM/SIGINT close the HTTP server and the database pool before the process exits.
  app.enableShutdownHooks();
  const origins = app.get<ConfigService<Env, true>>(ConfigService).get('CORS_ORIGINS', {
    infer: true,
  });
  app.enableCors({
    origin: origins,
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    exposedHeaders: ['Location', 'Retry-After'],
    maxAge: 600,
  });
  app.useWebSocketAdapter(new CorsIoAdapter(app, origins));
}
