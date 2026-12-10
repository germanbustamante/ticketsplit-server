/**
 * Upper bounds on everything a client can send. They keep one request small (a long receipt has
 * about 60 lines) and keep a malicious one from filling the database.
 */
export const LIMITS = {
  idLength: 64,
  titleLength: 80,
  nameLength: 40,
  descriptionLength: 120,
  people: 30,
  lines: 200,
  quantity: 999,
  /** 100 000,00 in any two-decimal currency: far above any line on a restaurant bill. */
  lineCents: 10_000_000,
  shares: 99,
} as const;
