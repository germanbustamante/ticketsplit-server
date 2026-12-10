# TicketSplit server

The backend of [TicketSplit](https://github.com/germanbustamante/ticketsplit), an app that splits the restaurant bill at the table: the host
scans the receipt on their phone, and friends claim what they had from a QR code, without installing
anything. This repository holds the only part of the product that needs a server, **shared table
sessions**, and the code the server shares with the app.

Built with NestJS 12 (ESM), PostgreSQL 18 through Drizzle, zod and Vitest, tested end to end against a
real PostgreSQL in Testcontainers.

## Repository

| Path | What |
|---|---|
| `server/` | NestJS + PostgreSQL: create, join and expire a table session (ADR 0004, ADR 0005) |
| `packages/contract/` | `@ticketsplit/contract`: zod schemas for every request and response, shared with the app |
| `packages/split-core/` | `@ticketsplit/split-core`: money in integer cents and the split, so server and app reach the same cent |
| `docs/adr/` | The server's architecture decisions; the product's are in [the app repository](https://github.com/germanbustamante/ticketsplit/tree/main/docs/adr) |
| `docs/roadmap/` | The `TSB-1` epic |

The app lives in [`ticketsplit`](https://github.com/germanbustamante/ticketsplit). It installs the shared packages from this repository's
[releases](https://github.com/germanbustamante/ticketsplit-server/releases) (ADR 0006).

## Run

npm workspaces: install once at the root. The server needs Docker for its PostgreSQL.

```bash
npm install
npm run build:packages          # the shared packages, compiled; again after changing one
cd server
npm run db:up && cp .env.example .env
npm run start:dev               # http://localhost:3000/health
npm run lint && npm run typecheck && npm test && npm run test:e2e
```

## API

| Route | What |
|---|---|
| `POST /sessions` | Publish the host's bill; returns the table code, the host token and when it expires |
| `GET /sessions/:code` | The bill as guests see it: lines, people, who took a seat, assignments |
| `POST /sessions/:code/guests` | Take a listed seat or join as someone new; returns a guest token |
| `GET /health` | 200 when the database answers, 503 when it doesn't |

## Status

Tracked as `TSB-N` tickets in this repository's issues and on the TicketSplit board
([process](https://github.com/germanbustamante/ticketsplit/blob/main/docs/adr/0002-tickets-branches-and-pull-requests.md),
[roadmap](https://github.com/germanbustamante/ticketsplit/blob/main/docs/ROADMAP.md)). Done: the server and its database (`TSB-2`),
table sessions (`TSB-3`), the shared split (`TSB-5`). Next: claims broadcast over WebSocket (`TSB-4`).
