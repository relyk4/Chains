// Objectives (#331, #370): the time levels and the sums the server and the page both show.

/** The time levels a team sets its objectives at (decision 117); a team that never chose one is at "pi". */
export const LEVELS = ["pi", "sprint", "quarter", "year"] as const;
export type Level = (typeof LEVELS)[number];

/** The fewest and most business value an objective is planned or scored at. */
export const BV_MIN = 1, BV_MAX = 10;

export interface BvObjective { stretch: boolean; planned_bv: number; actual_bv: number | null }

/** Predictability (SAFe): the actual BV of every objective ÷ the planned BV of the committed ones. Stretch objectives
 * add to actual but not to planned, so a team can pass 100%. pct: whole percent, null until any actual BV is in or
 * with nothing committed. */
export function predictability(objs: readonly BvObjective[]): { planned: number; actual: number; pct: number | null } {
  let planned = 0, actual = 0, scored = false;
  for (const o of objs) {
    if (!o.stretch) planned += o.planned_bv;
    if (o.actual_bv !== null) { actual += o.actual_bv; scored = true }
  }
  return { planned, actual, pct: scored && planned > 0 ? Math.round((actual / planned) * 100) : null };
}

/** A fist-of-five's votes (1 to 5): how many, the average to one decimal (null with none) and the count per value,
 * counts[0] being the 1s. */
export function voteSummary(values: readonly number[]): { count: number; average: number | null; counts: number[] } {
  const counts = [0, 0, 0, 0, 0];
  for (const v of values) counts[v - 1]!++;
  const sum = values.reduce((n, v) => n + v, 0);
  return { count: values.length, average: values.length ? Math.round((sum / values.length) * 10) / 10 : null, counts };
}

/** A measurable key result under an objective (#407): how far `current` has come toward `target`. */
export interface KeyResult { name: string; target: number; current: number }
/** The most key results one objective holds. */
export const MAX_KRS = 10;

/** One key result's progress, a whole percent from 0 to 100 (100 once current reaches target; 0 with no target). */
export const krPct = (k: KeyResult) => (k.target > 0 ? Math.min(100, Math.max(0, Math.round((k.current / k.target) * 100))) : 0);

/** An objective's progress over its key results: their average percent, null with none. */
export const krProgress = (ks: readonly KeyResult[]): number | null => (ks.length ? Math.round(ks.reduce((n, k) => n + krPct(k), 0) / ks.length) : null);
