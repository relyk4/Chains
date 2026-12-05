// Scrum poker's deck and what a reveal shows (#157). Pure: the session view draws these.

/** The only deck, as the server stores votes: Fibonacci, then not sure and need a break. */
export const DECK = ['0', '0.5', '1', '2', '3', '5', '8', '13', '21', '?', 'coffee'] as const;
export type Card = typeof DECK[number];
/** The cards with a number on them; ? and coffee don't count in the results. */
export const NUMS = DECK.slice(0, 9);
export const cardText = (c: string) => c === '0.5' ? '½' : c;
export const cardName = (c: string) => c === '?' ? 'Not sure' : c === 'coffee' ? 'Need a break' : c === '0.5' ? 'Half a point' : c === '1' ? '1 point' : `${c} points`;
/** Story points as people read them: 0.5 as ½. */
export const spText = (n: number) => n === 0.5 ? '½' : String(n);

export interface Results {
  lo: string; hi: string; most: string; mostN: number; voted: number; avg: number; median: number;
  /** The highest is more than two cards above the lowest (3 → 13). */
  wide: boolean;
  /** How many picked each card from the lowest to the highest, in deck order. */
  bars: { card: string; n: number }[];
}

/** The results of revealed cards; null when no card with a number was played. A tie for most picked takes the higher
 * card, the cautious estimate. */
export function results(cards: readonly string[]): Results | null {
  const nums = cards.filter(c => (NUMS as readonly string[]).includes(c)).map(Number).sort((a, b) => a - b);
  if (!nums.length) return null;
  const at = (n: number) => NUMS.indexOf(String(n) as Card), lo = at(nums[0]!), hi = at(nums[nums.length - 1]!);
  const bars = NUMS.slice(lo, hi + 1).map(card => ({ card, n: nums.filter(n => String(n) === card).length }));
  const top = bars.reduce((a, b) => (b.n >= a.n ? b : a));
  const mid = nums.length >> 1, median = nums.length % 2 ? nums[mid]! : (nums[mid - 1]! + nums[mid]!) / 2;
  return {
    lo: NUMS[lo]!, hi: NUMS[hi]!, most: top.card, mostN: top.n, voted: nums.length, median,
    avg: Math.round(nums.reduce((a, b) => a + b, 0) / nums.length * 10) / 10, wide: hi - lo > 2, bars,
  };
}
