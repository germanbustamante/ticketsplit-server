# CLAUDE.md

The server of TicketSplit: split the restaurant bill at the table. The host's phone reads the
receipt; friends claim their lines from a QR code, without installing anything. The app, the
product docs and the roadmap live in `germanbustamante/ticketsplit`; this repository holds the
server and the packages it shares with the app (ADR 0006).

## Layout

npm workspaces: `npm install` at the root installs everything (one `package-lock.json`, hoisted
`node_modules`). Run a workspace's script with `npm run <script> -w @ticketsplit/<name>`.

- `packages/split-core/` (`@ticketsplit/split-core`): money in integer cents (`allocate` is
  cent-exact, `parseAmount`, `formatCents`), the bill and `computeSplit`, shared with the app so
  both reach the same cent. Pure TS, no dependencies; Vitest tests next to each file.
- `packages/contract/` (`@ticketsplit/contract`): the API contract (ADR 0005), zod schemas for
  every request and response between the app, the guest web page and the server, with `LIMITS`.
- Both packages ship compiled: `exports` points at `dist/` (ES modules and declarations), so
  `npm run build:packages` comes before the server's typecheck, tests or start, and again after
  changing a package. They reach the app as releases (below), never by copying.
- `server/` (`@ticketsplit/server`): NestJS 12 as ESM, only for shared table sessions (ADR 0001 in
  the app repository; how it is built: ADR 0004). Relative imports end in `.js`. Configuration
  comes only from the environment, validated by `src/config/env.ts` at boot (`.env` from
  `.env.example` for local runs). `src/app.setup.ts` (`configureApp`) is what every running copy
  needs beyond its modules (CORS from `CORS_ORIGINS` for REST and Socket.IO, shutdown hooks):
  `main.ts` and `startApp()` both call it, so e2e tests run what ships. PostgreSQL via Drizzle:
  change `src/database/schema.ts`, then `npm run db:generate` writes the next migration in
  `drizzle/`; migrations are applied at boot; never edit a merged one. Vitest: `src/**/*.spec.ts` (unit) and `test/**/*.e2e-spec.ts` (the real
  app on PostgreSQL in Testcontainers; Docker needed). oxlint, type-aware.
  - `src/sessions/`: table sessions (`TSB-3`, ADR 0005): `POST /sessions`, `GET /sessions/:code`,
    `POST /sessions/:code/guests`, `DELETE /sessions/:code` (host only, `Authorization: Bearer`,
    `TSB-7`); hourly purge of expired ones. Bodies are validated with the
    contract through `ZodValidationPipe`; time comes from the injected `Clock` (`CLOCK`), never
    `new Date()`. e2e tests start the app with `startApp()` (`test/support/`), which gives a
    `FakeClock` and can turn rate limits off.
  - `src/sessions/sessions.gateway.ts`: live claims (`TSB-4`, ADR 0007) over Socket.IO, namespace
    `/sessions`. The handshake carries `{ code, token }`; `line:claim` and `line:unclaim` answer an
    acknowledgement (`RealtimeAck`); every change, joins included, broadcasts the whole
    `SessionView` (split computed here with split-core, `version` growing under the row lock) to
    the table's room. Anything that changes a table goes through `SessionsService`, which returns
    the new view, and is then published with `SessionsGateway.publish()`; a table that goes away
    is announced with `SessionsGateway.close(codes, reason)` (`session:closed`, then disconnect). e2e tests connect real
    `socket.io-client`s to `startApp()`'s `url`.
- `docs/adr/`: the server's decisions (0004 to 0007); the product's are in the app repository.
  `docs/roadmap/`: the `TSB-1` epic.

## Commands

```bash
npm install && npm run build:packages
npm run typecheck -w packages && npm test -w packages   # what CI runs for the packages
cd server
npm run db:up                     # PostgreSQL in Docker Compose, waits until it is healthy
cp .env.example .env              # once
npm run start:dev                 # http://localhost:3000/health
npm run lint && npm run typecheck && npm test && npm run test:e2e   # what CI runs
```

## Releasing a package (ADR 0006)

1. In the pull request that changes it, bump `version` in `packages/<name>/package.json` (semver:
   a removed or narrowed field in the contract is a major).
2. After the merge, tag `main`: `git tag <name>-v<version> && git push origin <name>-v<version>`.
   The `Release packages` workflow checks the tag against the version, tests, packs and attaches
   the tarball to a GitHub release.
3. In the app, `npm install https://github.com/germanbustamante/ticketsplit-server/releases/download/<tag>/ticketsplit-<name>-<version>.tgz`.

## Workflow (ADR 0002, in the app repository)

- Tickets: `TSB-N`. Mint the number in the app repository's `docs/ROADMAP.md` ("Next available
  ticket"), then open the issue here, `TSB-N: Title`, with labels `ticket`, `epic:TSB-1` and one of
  `P0`..`P3`, and add it to the **TicketSplit** Project board.
- Branch `TSB-N-kebab-title` from `main`. Commits `TSB-N: Type(Scope): Title`
  (`Feat`, `Fix`, `Refactor`, `Perf`, `Test`, `Docs`, `Build`, `Chore`); the title says what changes,
  in the imperative; the body says why, then bullets; `Closes #N` in the commit that finishes it.
- Pull request titled like the ticket; body: context, a bullet per change, how it was verified,
  `Closes #N`. Rebase-merged once the required checks (`Packages types, tests and build`,
  `Server lint, types and tests`) are green. `main` never takes a direct push (rulesets in
  `.github/rulesets/`).
- **No AI attribution anywhere**: no `Co-Authored-By` trailers and no "Generated with" footers in
  commits, pull requests or issues.
- Dependabot pull requests carry no ticket: reword the subject with the ticket they land under.
