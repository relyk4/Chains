// Scrum poker's decks and what a reveal shows (#157). Pure: the session view draws these.
import { dayAt, monDay } from '../../../shared/dates';

/** The decks the server offers (decision 96), by id, as their names read in the options. */
export const DECKS = [{ v: 'fib', label: 'Fibonacci' }, { v: 'modfib', label: 'Modified Fibonacci' }, { v: 'pow2', label: 'Powers of 2' }, { v: 'tshirt', label: 'T-shirt sizes' }] as const;
/** The cards that carry a number; ? doesn't count in the results. */
export const numCards = (deck: readonly string[]) => deck.filter(c => c !== '?');
export const cardText = (c: string) => c === '0.5' ? '½' : c;
export const cardName = (c: string) => c === '?' ? 'Not sure' : c === '0.5' ? 'Half a point' : c === '1' ? '1 point' : /^\d+(\.\d+)?$/.test(c) ? `${c} points` : `Size ${c}`;
/** Story points as people read them: 0.5 as ½. */
export const spText = (n: number) => n === 0.5 ? '½' : String(n);

/** How far a session is, as the story list says it: "1 of 4 done · 2 left · 1 skipped". Left counts the story being
 * voted on; a skipped story is neither done nor left, since the session passes over it (#804). */
export function progressText(stories: readonly { sp: number | null; skipped: boolean }[]) {
  const done = stories.filter(x => x.sp !== null).length, skipped = stories.filter(x => x.sp === null && x.skipped).length, left = stories.length - done - skipped;
  return `${done} of ${stories.length} done` + (left ? ` · ${left} left` : '') + (skipped ? ` · ${skipped} skipped` : '');
}

/** The key that votes a card (#261): 1 to 9, then 0, for the number cards by their place in the deck; ? for not sure; '' for none. */
export function cardKey(c: string, deck: readonly string[]): string {
  if (c === '?') return '?';
  const i = numCards(deck).indexOf(c);
  return i >= 0 && i < 10 ? String((i + 1) % 10) : '';
}
/** The card a key press votes, or null; is: whether the press is that key. */
export const keyCard = (is: (key: string) => boolean, deck: readonly string[]) => deck.find(c => { const k = cardKey(c, deck); return k !== '' && is(k) }) ?? null;

export interface Results {
  /** No average or median (#787): poker estimates are cards, and the room talks through the spread instead. */
  lo: string; hi: string; most: string; mostN: number; voted: number;
  /** No card has more picks than the others played: most is then the highest card played. */
  tie: boolean;
  /** The highest is more than two cards above the lowest (3 → 13). */
  wide: boolean;
  /** How many picked each card from the lowest to the highest, in deck order. */
  bars: { card: string; n: number }[];
}

/** The results of revealed cards on a deck's value cards (in deck order); null when no value card was played. A tie
 * for most picked takes the higher card, the cautious estimate, whether some cards tie or all of them do. */
export function results(cards: readonly string[], nums: readonly string[]): Results | null {
  const at = cards.filter(c => nums.includes(c)).map(c => nums.indexOf(c)).sort((a, b) => a - b);
  if (!at.length) return null;
  const lo = at[0]!, hi = at[at.length - 1]!;
  const bars = nums.slice(lo, hi + 1).map(card => ({ card, n: at.filter(i => nums[i] === card).length }));
  const top = bars.reduce((a, b) => (b.n >= a.n ? b : a));
  const pickd = bars.filter(b => b.n), tie = pickd.length > 1 && pickd.every(b => b.n === top.n);
  return { lo: nums[lo]!, hi: nums[hi]!, most: top.card, mostN: top.n, tie, voted: at.length, wide: hi - lo > 2, bars };
}

/** The people as the revealed list shows them (#795): by card from the lowest in deck order (? after the numbers), then
 * those who played none, then the watchers. People with the same card keep their order. */
export function byCard<T extends { card?: string; watching: boolean }>(people: readonly T[], deck: readonly string[]): T[] {
  const at = (p: T) => p.watching ? deck.length + 1 : p.card !== undefined && deck.includes(p.card) ? deck.indexOf(p.card) : deck.length;
  return [...people].sort((a, b) => at(a) - at(b));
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

/** When an open round reveals (#404), as people read it: "Thu, Dec 10, 2:00 PM". */
export function revealText(sec: number) {
  const d = new Date(sec * 1000);
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })}, ${monDay(dayAt(sec))}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
