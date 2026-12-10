/**
 * The current time, injected rather than read from `new Date()`, so tests can move it forward and
 * watch a session expire without waiting a day.
 */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('CLOCK');

export const systemClock: Clock = { now: () => new Date() };
