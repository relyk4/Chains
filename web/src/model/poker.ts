// Scrum poker's decks and what a reveal shows (#157). Pure: the session view draws these.

/** The decks the server offers (decision 96), by id, as their names read in the options. */
export const DECKS = [{ v: 'fib', label: 'Fibonacci' }, { v: 'modfib', label: 'Modified Fibonacci' }, { v: 'pow2', label: 'Powers of 2' }, { v: 'tshirt', label: 'T-shirt sizes' }] as const;
/** The cards that carry a number; ? and coffee don't count in the results. */
export const numCards = (deck: readonly string[]) => deck.filter(c => c !== '?' && c !== 'coffee');
export const cardText = (c: string) => c === '0.5' ? '½' : c;
export const cardName = (c: string) => c === '?' ? 'Not sure' : c === 'coffee' ? 'Need a break' : c === '0.5' ? 'Half a point' : c === '1' ? '1 point' : /^\d+(\.\d+)?$/.test(c) ? `${c} points` : `Size ${c}`;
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
  /** avg and median: the deck card nearest the average and the median of the cards' points, never a value the deck
   * can't play (#787); null when a card played carries none (a size without size points). */
  lo: string; hi: string; most: string; mostN: number; voted: number; avg: string | null; median: string | null;
  /** No card has more picks than the others played: most is then the deck card nearest the median. */
  tie: boolean;
  /** The highest is more than two cards above the lowest (3 → 13). */
  wide: boolean;
  /** How many picked each card from the lowest to the highest, in deck order. */
  bars: { card: string; n: number }[];
}

/** The results of revealed cards on a deck's value cards (in deck order); null when no value card was played. sp: a
 * card's story points (a number card's own number by default). A tie for most picked between some cards takes the
 * higher, the cautious estimate; when every card played ties, the card nearest the median (the middle card played
 * when the cards carry no points). */
export function results(cards: readonly string[], nums: readonly string[], sp: (c: string) => number | null = Number): Results | null {
  const at = cards.filter(c => nums.includes(c)).map(c => nums.indexOf(c)).sort((a, b) => a - b);
  if (!at.length) return null;
  const lo = at[0]!, hi = at[at.length - 1]!;
  const bars = nums.slice(lo, hi + 1).map(card => ({ card, n: at.filter(i => nums[i] === card).length }));
  const top = bars.reduce((a, b) => (b.n >= a.n ? b : a));
  const vals = at.map(i => sp(nums[i]!)), pts = vals.every(v => v !== null) ? vals : null;
  const mid = at.length >> 1, pickd = bars.filter(b => b.n), tie = pickd.length > 1 && pickd.every(b => b.n === top.n);
  // The deck card nearest a number of points, the higher of two equally near (the cautious estimate).
  const worth = nums.filter(c => sp(c) !== null), near = (v: number) => worth.reduce((a, c) => (Math.abs(sp(c)! - v) <= Math.abs(sp(a)! - v) ? c : a));
  const median = pts && near(at.length % 2 ? pts[mid]! : (pts[mid - 1]! + pts[mid]!) / 2);
  return {
    lo: nums[lo]!, hi: nums[hi]!, most: tie ? median ?? nums[at[mid]!]! : top.card, mostN: top.n, tie, voted: at.length, median,
    avg: pts && near(pts.reduce((a, b) => a + b, 0) / pts.length), wide: hi - lo > 2, bars,
  };
}

/** A team deck's values as typed (#403): comma-separated cards in order, each optionally `card=points` ("1, 2, Day=8").
 * A number card stands for itself. A string says what's wrong. */
export function parseDeck(text: string): { cards: string[]; sp: (number | null)[] } | string {
  const parts = text.split(',').map(x => x.trim()).filter(Boolean);
  const cards: string[] = [], sp: (number | null)[] = [];
  for (const x of parts) {
    const m = /^(.+?)\s*=\s*(\S+)$/.exec(x), card = (m ? m[1]! : x).trim(), v = m ? Number(m[2]) : /^\d+(\.\d+)?$/.test(card) ? Number(card) : null;
    if (v !== null && !(Number.isFinite(v) && v >= 0 && Number.isInteger(v * 2))) return `${card}: points are a number in halves`;
    cards.push(card); sp.push(v);
  }
  return cards.length >= 2 ? { cards, sp } : 'List at least two cards, separated by commas';
}
/** The values as parseDeck reads them back: a card's points shown only when they aren't its own number. */
export const deckText = (cards: readonly string[], sp: readonly (number | null)[]) =>
  cards.map((c, i) => (sp[i] === null || String(sp[i]) === c ? c : `${c}=${sp[i]}`)).join(', ');

/** A timer length as the options read it: 30 s, 2 min, 1 min 30 s. */
export function timerText(s: number) {
  const m = Math.floor(s / 60), r = s % 60;
  return !m ? `${r} s` : r ? `${m} min ${r} s` : `${m} min`;
}

/** When an open round reveals (#404), as people read it: "Thu 10 Dec, 14:00". */
export const revealText = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
