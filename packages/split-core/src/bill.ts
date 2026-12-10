import { allocate, type Cents } from './money.js';

export interface Person {
  id: string;
  name: string;
}

export interface BillLine {
  id: string;
  description: string;
  quantity: number;
  /** Total price of the line (quantity already applied). */
  totalCents: Cents;
}

/**
 * Who takes part in each line, and how many shares each person takes.
 * `{ lineId: { personId: shares } }`. A line with nobody assigned is "unassigned".
 */
export type Assignments = Record<string, Record<string, number>>;

export type Tip = { kind: 'none' } | { kind: 'percent'; percent: number } | { kind: 'amount'; cents: Cents };

export interface Bill {
  id: string;
  title: string;
  createdAt: string;
  currency: string;
  people: Person[];
  lines: BillLine[];
  assignments: Assignments;
  tip: Tip;
}

export interface PersonShare {
  personId: string;
  subtotalCents: Cents;
  tipCents: Cents;
  totalCents: Cents;
}

export interface SplitResult {
  shares: PersonShare[];
  linesTotalCents: Cents;
  unassignedCents: Cents;
  unassignedLineIds: string[];
  tipCents: Cents;
  /** Sum of every person's total; equals linesTotal + tip when nothing is unassigned. */
  grandTotalCents: Cents;
}

export function tipAmount(tip: Tip, baseCents: Cents): Cents {
  switch (tip.kind) {
    case 'none':
      return 0;
    case 'amount':
      return tip.cents;
    case 'percent':
      return Math.round((baseCents * tip.percent) / 100);
  }
}

/**
 * Splits a bill. Each line is divided among its participants by shares; the tip is divided in
 * proportion to each person's subtotal. All rounding is exact: shares always add up to the
 * assigned total, cent by cent.
 */
export function computeSplit(bill: Bill): SplitResult {
  const personIndex = new Map(bill.people.map((p, i) => [p.id, i]));
  const subtotals = bill.people.map(() => 0);
  const unassignedLineIds: string[] = [];
  let unassignedCents = 0;

  for (const line of bill.lines) {
    const participants = Object.entries(bill.assignments[line.id] ?? {}).filter(
      ([personId, shares]) => personIndex.has(personId) && shares > 0,
    );
    if (participants.length === 0) {
      unassignedLineIds.push(line.id);
      unassignedCents += line.totalCents;
      continue;
    }
    const parts = allocate(
      line.totalCents,
      participants.map(([, shares]) => shares),
    );
    participants.forEach(([personId], i) => {
      subtotals[personIndex.get(personId)!] += parts[i];
    });
  }

  const linesTotalCents = bill.lines.reduce((sum, l) => sum + l.totalCents, 0);
  const tipCents = tipAmount(bill.tip, linesTotalCents);
  const assignedTip = linesTotalCents === 0 ? 0 : Math.round((tipCents * (linesTotalCents - unassignedCents)) / linesTotalCents);
  const tipParts = allocate(assignedTip, subtotals.map((s) => Math.max(s, 0)));

  const shares = bill.people.map((person, i) => ({
    personId: person.id,
    subtotalCents: subtotals[i],
    tipCents: tipParts[i] ?? 0,
    totalCents: subtotals[i] + (tipParts[i] ?? 0),
  }));

  return {
    shares,
    linesTotalCents,
    unassignedCents,
    unassignedLineIds,
    tipCents,
    grandTotalCents: shares.reduce((sum, s) => sum + s.totalCents, 0),
  };
}

/** Assigns a line to exactly one person (replacing previous assignment). */
export function assignLineTo(assignments: Assignments, lineId: string, personId: string): Assignments {
  return { ...assignments, [lineId]: { [personId]: 1 } };
}

/** Adds or removes a person from a shared line (1 share each). */
export function toggleParticipant(assignments: Assignments, lineId: string, personId: string): Assignments {
  const current = { ...(assignments[lineId] ?? {}) };
  if (current[personId]) delete current[personId];
  else current[personId] = 1;
  return { ...assignments, [lineId]: current };
}

/** Splits a line equally among everybody at the table. */
export function shareWithEveryone(assignments: Assignments, lineId: string, people: Person[]): Assignments {
  return { ...assignments, [lineId]: Object.fromEntries(people.map((p) => [p.id, 1])) };
}

/**
 * Shares a line with the whole table, or, if the whole table already shares it, leaves it
 * unassigned: one tap to say "this was for everyone" and one to take it back.
 */
export function toggleEveryone(assignments: Assignments, lineId: string, people: Person[]): Assignments {
  if (people.length === 0) return assignments;
  const current = assignments[lineId] ?? {};
  const everyone = people.every((p) => (current[p.id] ?? 0) > 0);
  if (!everyone) return shareWithEveryone(assignments, lineId, people);
  const { [lineId]: _cleared, ...rest } = assignments;
  return rest;
}

/** The people taking part in a line, in table order. */
export function participantsOf(assignments: Assignments, lineId: string, people: Person[]): Person[] {
  const current = assignments[lineId] ?? {};
  return people.filter((p) => (current[p.id] ?? 0) > 0);
}
