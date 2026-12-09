// Scrum poker's decks and what a reveal shows (#157). Pure: the session view draws these.

/** The decks the server offers (decision 96), by id, as their names read in the options. */
export const DECKS = [{ v: 'fib', label: 'Fibonacci' }, { v: 'modfib', label: 'Modified Fibonacci' }, { v: 'pow2', label: 'Powers of 2' }] as const;
export type DeckId = typeof DECKS[number]['v'];
/** The cards that carry a number; ? and coffee don't count in the results. */
export const numCards = (deck: readonly string[]) => deck.filter(c => c !== '?' && c !== 'coffee');
export const cardText = (c: string) => c === '0.5' ? '½' : c;
export const cardName = (c: string) => c === '?' ? 'Not sure' : c === 'coffee' ? 'Need a break' : c === '0.5' ? 'Half a point' : c === '1' ? '1 point' : `${c} points`;
/** Story points as people read them: 0.5 as ½. */
export const spText = (n: number) => n === 0.5 ? '½' : String(n);
/** The key that votes a card (#261): 1 to 9, then 0, for the number cards by their place in the deck; ? and C for the others; '' for none. */
export function cardKey(c: string, deck: readonly string[]): string {
  if (c === '?' || c === 'coffee') return c === '?' ? '?' : 'C';
  const i = numCards(deck).indexOf(c);
  return i >= 0 && i < 10 ? String((i + 1) % 10) : '';
}
/** The card a key votes, or null. */
export const keyCard = (key: string, deck: readonly string[]) => deck.find(c => cardKey(c, deck) === key.toUpperCase()) ?? null;

export interface Results {
  lo: string; hi: string; most: string; mostN: number; voted: number; avg: number; median: number;
  /** No card has more picks than the others played: most is then the deck card nearest the median. */
  tie: boolean;
  /** The highest is more than two cards above the lowest (3 → 13). */
  wide: boolean;
  /** How many picked each card from the lowest to the highest, in deck order. */
  bars: { card: string; n: number }[];
}

/** The results of revealed cards on a deck's number cards; null when no card with a number was played. A tie for most
 * picked between some cards takes the higher, the cautious estimate; when every card played ties, the median's. */
export function results(cards: readonly string[], nums: readonly string[]): Results | null {
  const played = cards.filter(c => nums.includes(c)).map(Number).sort((a, b) => a - b);
  if (!played.length) return null;
  const at = (n: number) => nums.indexOf(String(n)), lo = at(played[0]!), hi = at(played[played.length - 1]!);
  const bars = nums.slice(lo, hi + 1).map(card => ({ card, n: played.filter(n => String(n) === card).length }));
  const top = bars.reduce((a, b) => (b.n >= a.n ? b : a));
  const mid = played.length >> 1, median = played.length % 2 ? played[mid]! : (played[mid - 1]! + played[mid]!) / 2;
  const pickd = bars.filter(b => b.n), tie = pickd.length > 1 && pickd.every(b => b.n === top.n);
  // The deck card nearest the median, the higher of two equally near.
  const mc = tie ? nums.reduce((a, c) => (Math.abs(+c - median) <= Math.abs(+a - median) ? c : a)) : top.card;
  return {
    lo: nums[lo]!, hi: nums[hi]!, most: mc, mostN: top.n, tie, voted: played.length, median,
    avg: Math.round(played.reduce((a, b) => a + b, 0) / played.length * 10) / 10, wide: hi - lo > 2, bars,
  };
}

/** A timer length as the options read it: 30 s, 2 min, 1 min 30 s. */
export function timerText(s: number) {
  const m = Math.floor(s / 60), r = s % 60;
  return !m ? `${r} s` : r ? `${m} min ${r} s` : `${m} min`;
}

/** When an open round reveals (#404), as people read it: "Thu 10 Dec, 14:00". */
export const revealText = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
