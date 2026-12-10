# TSB-1: Shared table sessions (backend)

[ADR 0001](https://github.com/germanbustamante/ticketsplit/blob/main/docs/adr/0001-backend.md): NestJS + TypeScript + WebSockets + PostgreSQL, on Docker Compose on localhost until the
go-to-store metric is met. `TSB-2` the server and its database, `TSB-3` create, join and expire a
session, `TSB-4` claims broadcast over WebSocket, `TSB-5` the split logic shared with the app.

| Ticket | Status |
| --- | --- |
| `TSB-5` The split logic shared with the app (ADR 0003) | ✅ `packages/split-core` |
| `TSB-2` The server and its database (ADR 0004) | ✅ NestJS 12, PostgreSQL, `/health` |
| `TSB-3` Create, join and expire a session (ADR 0005) | ✅ `/sessions`, `@ticketsplit/contract` |
| `TSB-6` The server and the shared packages in their own repository (ADR 0006) | ✅ releases of `@ticketsplit/contract` and `@ticketsplit/split-core` |
| `TSB-4` Claims broadcast over WebSocket | |
