/**
 * The split, shared by the app and the server so a guest is asked for the same cent on every
 * screen (ADR 0003): money in integer cents, the bill and how it divides. Pure TypeScript: no
 * React, no Expo, no Node APIs, no dependencies.
 */
export * from './bill.js';
export * from './money.js';
