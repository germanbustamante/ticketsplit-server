# TSB-1: Shared table sessions (backend) ✅

[ADR 0001](https://github.com/germanbustamante/ticketsplit/blob/main/docs/adr/0001-backend.md): NestJS + TypeScript + WebSockets + PostgreSQL, on Docker Compose on localhost until the
go-to-store metric is met. `TSB-2` the server and its database, `TSB-3` create, join and expire a
session, `TSB-4` claims broadcast over WebSocket, `TSB-5` the split logic shared with the app.

| Ticket | Status |
| --- | --- |
| `TSB-5` The split logic shared with the app (ADR 0003) | ✅ `packages/split-core` |
| `TSB-2` The server and its database (ADR 0004) | ✅ NestJS 12, PostgreSQL, `/health` |
| `TSB-3` Create, join and expire a session (ADR 0005) | ✅ `/sessions`, `@ticketsplit/contract` |
| `TSB-6` The server and the shared packages in their own repository (ADR 0006) | ✅ releases of `@ticketsplit/contract` and `@ticketsplit/split-core` |
| `TSB-4` Claims broadcast over WebSocket (ADR 0007) | ✅ Socket.IO `/sessions`, the split and a version in every view |

## Verified end to end

On the production build (`node dist/main.js`) against the Docker Compose PostgreSQL, with real
Socket.IO clients:

1. The host opens a table (`POST /sessions`) and a guest takes a listed seat
   (`POST /sessions/:code/guests`).
2. Host and guest connect to `/sessions` with their tokens; each receives the table on connect.
3. The guest claims a line: the acknowledgement is `{ ok: true }` and the host receives
   `session:updated` with the claim, version 2 and the split computed by the server.
4. A connection with a wrong token is refused with `401 This token does not belong to this table`.

The e2e suites cover the same on Testcontainers in CI, with concurrency, limits and expiry:
`test/sessions.e2e-spec.ts`, `test/live-claims.e2e-spec.ts`, `test/rate-limits.e2e-spec.ts`.
