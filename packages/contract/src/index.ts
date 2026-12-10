/**
 * The API contract (ADR 0005): every request and response that crosses the network, as zod schemas.
 * The server validates what it receives with them; the app and the guest web page build requests
 * from the same types and can check what the server answers. One definition, so the two sides
 * cannot drift apart.
 */
export * from './errors.js';
export * from './limits.js';
export * from './sessions.js';
export * from './realtime.js';
