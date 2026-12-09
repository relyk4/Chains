// Product discovery (#422): ideas on a now/next/later board and a value/effort matrix. Value and effort are 1 (low) to
// 5 (high); 3 and up counts as high, so the middle score leans to the side that matters more for each.

export type Horizon = 'now' | 'next' | 'later';
export const HORIZONS: readonly Horizon[] = ['now', 'next', 'later'];
export const HORIZON_LABEL: Record<Horizon, string> = { now: 'Now', next: 'Next', later: 'Later' };

export type Quadrant = 'quick' | 'bet' | 'fill' | 'sink';
/** In reading order: high value on top, low effort on the left. */
export const QUADRANTS: readonly Quadrant[] = ['quick', 'bet', 'fill', 'sink'];
export const QUADRANT_LABEL: Record<Quadrant, { l: string; tip: string }> = {
  quick: { l: 'Quick wins', tip: 'High value, low effort: do these first' },
  bet: { l: 'Big bets', tip: 'High value, high effort: plan them' },
  fill: { l: 'Fill-ins', tip: 'Low value, low effort: when there is room' },
  sink: { l: 'Time sinks', tip: 'Low value, high effort: probably not' },
};

/** Where an idea sits on the matrix; null until it has both a value and an effort. */
export function quadrant(value: number | null, effort: number | null): Quadrant | null {
  if (value === null || effort === null) return null;
  const hv = value >= 3, he = effort >= 3;
  return hv ? (he ? 'bet' : 'quick') : he ? 'sink' : 'fill';
}
