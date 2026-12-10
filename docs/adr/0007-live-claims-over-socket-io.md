# ADR 0007: Live claims over Socket.IO, the whole table on every change

- Status: accepted
- Date: 2026-12-10

## Context

`TSB-4` makes claims appear on every phone at the table as they happen: the host's app
(`TSA-22`) and the guests' web page (`TSA-21`) both show who has taken what and what each person
owes. Up to 30 people at one table may tap at the same moment on a restaurant's Wi-Fi, and a phone
that drops off for a minute must come back to the right state.

## Decision

1. **Socket.IO** (`@nestjs/websockets` with `@nestjs/platform-socket.io`), namespace `/sessions`.
   - It gives rooms (one per table), acknowledgements and reconnection with backoff, with a
     maintained client for both React Native and the browser. With raw WebSockets we would write
     all three ourselves.
   - Clients connect with `transports: ['websocket']`; long polling stays as the fallback for
     networks that block upgrades.
2. **The token is checked in the handshake.** `auth: { code, token }` (`realtimeAuthSchema`):
   a middleware validates it, finds the live table and whether the token is the host's or one
   guest's (by its SHA-256, ADR 0005). A refused handshake is a `connect_error` whose `data` is an
   `ApiError` with the status the REST API would answer: 400, 401 or 404.
3. **Events are requests with an acknowledgement.** `line:claim` and `line:unclaim` carry a body
   validated by the contract and answer `{ ok: true }` or `{ ok: false, error: ApiError }`.
   - A guest claims only for themselves (403 otherwise); the host claims for anyone listed, by
     shares, because the host often assigns for friends who never scan the QR.
   - Each change runs in a transaction that locks the session row, like a join (ADR 0005).
4. **The server broadcasts the whole table, not a diff.** After every change (a claim, an unclaim,
   a guest joining over REST) everyone in the table's room receives `session:updated` with the
   same `SessionView` that `GET /sessions/:code` answers.
   - The view carries the **split, computed on the server** with `@ticketsplit/split-core`, so
     every phone shows the same cent and no client has to recompute it to be right.
   - It carries a **version** that grows by one with every change, under the row lock. Two
     broadcasts can arrive out of order; a client keeps the higher version.
   - A table is at most 200 lines and 30 people: a few kilobytes. Sending it whole makes
     reconnecting trivial (the view arrives on connect) and leaves no diff to apply wrongly.
5. **A rate limit per connection**: 20 events in 10 seconds, then 429 in the acknowledgement. The
   REST throttler counts per IP, and a whole table shares one IP.
6. **Expiry closes the room.** A claim on an expired table answers 404; the hourly purge
   disconnects whoever is still connected to a table it deletes. Since `TSB-7` the host can also
   close a table (`DELETE /sessions/:code`), and either way the room first hears `session:closed`
   with the reason (`closed` or `expired`), so a phone tells "the host closed it" from a dropped
   connection and does not try to reconnect.

## Consequences

- Rooms live in memory: right for the single instance of ADR 0001. A second instance needs the
  Socket.IO Redis adapter (or PostgreSQL's `LISTEN/NOTIFY`) so a broadcast reaches every instance.
- Browsers on another origin need CORS on the gateway; it arrives with the guest web page
  (`TSA-21`), with the REST API's.
- The contract grows in a backward-compatible way (`@ticketsplit/contract` 1.1.0): `version` and
  `split` in the view, the realtime schemas and event names.
- Rejected: **Server-Sent Events plus REST for claims** (two channels, no acknowledgement tied to
  the push, and SSE clients for React Native are less mature); **diffs** (ordering and replay
  logic on every client for a payload that is already small); **computing the split on each
  client** (three implementations of who pays the rounding cent).
