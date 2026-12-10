import { describe, expect, it } from 'vitest';

import { allocate, formatCents, parseAmount } from './money.js';

describe('parseAmount', () => {
  it.each([
    ['12,50', 1250],
    ['12.50', 1250],
    ['8', 800],
    ['0,5', 50],
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['-3,00', -300],
    ['4,80€', 480],
    ['4,80 EUR', 480],
  ])('parses %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(['abc', '12,5,0', '', '10/12/2026', '21:34'])('rejects %s', (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe('allocate', () => {
  it('always adds up to the total', () => {
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(allocate(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(allocate(-1000, [1, 1, 1])).toEqual([-334, -333, -333]);
  });

  it('respects weights', () => {
    expect(allocate(900, [2, 1])).toEqual([600, 300]);
    expect(allocate(100, [0, 1])).toEqual([0, 100]);
  });

  it('gives nothing when all weights are zero', () => {
    expect(allocate(100, [0, 0])).toEqual([0, 0]);
  });

  it('never loses a cent across many random splits', () => {
    for (let i = 0; i < 500; i++) {
      const total = Math.floor(Math.random() * 100_000);
      const weights = Array.from({ length: 1 + Math.floor(Math.random() * 8) }, () => Math.floor(Math.random() * 4));
      const parts = allocate(total, weights);
      if (weights.some((w) => w > 0)) expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('formatCents', () => {
  it('formats euros in Spanish', () => {
    expect(formatCents(1250).replace(/\s/g, ' ')).toBe('12,50 €');
  });
});
