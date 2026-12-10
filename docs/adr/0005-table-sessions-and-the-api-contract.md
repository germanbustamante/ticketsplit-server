# ADR 0005: Table sessions and the API contract

- Status: accepted; how the contract is packaged changed with ADR 0006
- Date: 2026-12-10

## Context

`TSB-3` puts the host's bill on the server so guests can join it from a QR code: the app opens the
table (`TSA-20`), a web page with no install joins it (`TSA-21`), and `TSB-4` will broadcast claims.
Three clients and one server, so the shape of every request has to be defined once. A session
holds people's names and what they ate, at a table anyone with the QR can join, and it must not
outlive the meal.

## Decision

1. **The contract is a package, `@ticketsplit/contract`:** zod schemas for every request and
   response, with their types.
   - The server validates bodies with them (`ZodValidationPipe`); the app and the web page build
     requests from the same types and can parse the answers.
   - It is packaged like `split-core` (ADR 0003): bundlers read the source; Node reads `dist/`, so
     the server needs `npm run build:packages` first.
   - A bad request is a 400 listing each problem by path (`ApiError`), never echoing the value.
   - Limits on every size (`LIMITS`: 200 lines, 30 people, text lengths) keep one request small.
2. **A session is a snapshot of the bill, keyed by a code.**
   - The code is 128 random bits in base64url (22 characters): it fits a QR code, and it cannot be
     guessed, which is what keeps a table private. It is the only identifier a client sees.
   - Lines, people and assignments are rows, keyed by the ids the host's phone gave them, scoped to
     the session. Everything cascades from `sessions`.
   - The receipt photo never leaves the phone.
3. **People are seats.** A guest joins either as someone new (`displayName`) or by taking a seat
   the host already listed (`personId`), so the host's "Ana" and Ana's phone are one person.
   - Joining locks the session row (`SELECT … FOR UPDATE`): two guests cannot take one seat or
     overfill the table at the same moment.
4. **Tokens, not accounts.** Creating returns a host token; joining returns a guest token. Each is
   256 random bits, shown once; the server stores only its SHA-256 (a database leak does not let
   anyone act as someone). `TSB-4` checks them on every claim. The public view never carries a
   token or says whose device is whose, only whether a seat is taken.
5. **Sessions expire.** `SESSION_TTL_HOURS` (default 24, at most 48) after creation, a session
   answers 404 like one that never existed, and an hourly job (`@nestjs/schedule`) deletes it with
   everything it held. Time comes from an injected `Clock`, so tests move it instead of waiting.
6. **Rate limits per client IP** (`@nestjs/throttler`, `src/common/rate-limits.ts`): 10 tables a
   minute, 30 joins a minute, 300 requests a minute on any other route; `/health` is exempt.
   - Guests at one table often share the restaurant's Wi-Fi and so one IP: the limits stop a script,
     not a table.
   - Counts are in memory: right for the single instance of ADR 0001. More instances need a shared
     store; a reverse proxy needs Express `trust proxy`, or every client is the proxy.

## Consequences

- Changing a request or response means changing the contract, and the compiler then points at
  every client and the server.
- The server does not compute the split for `TSB-3`: clients have `split-core`. `TSB-4` adds it on
  the server, to check each claim.
- CORS for the guest page arrives with `TSA-21`, when its origin is known.
