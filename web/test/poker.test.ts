import { describe, expect, test } from 'bun:test';
import { cardKey, deckText, keyCard, parseDeck, results, timerText } from '../src/model/poker';

const FIB = ['0', '0.5', '1', '2', '3', '5', '8', '13', '21'];

describe('poker results', () => {
  test('the mockup round: 5, 5, 13, 3, 5 and a watcher', () => {
    const r = results(['5', '5', '13', '3', '5'], FIB)!;
    expect([r.lo, r.hi, r.most, r.mostN, r.avg, r.median, r.wide]).toEqual(['3', '13', '5', 3, '5', '5', true]);
    expect(r.bars).toEqual([{ card: '3', n: 1 }, { card: '5', n: 3 }, { card: '8', n: 0 }, { card: '13', n: 1 }]);
  });
  test('? and coffee are left out; two cards apart is not wide', () => {
    const r = results(['?', 'coffee', '0.5', '2'], FIB)!;
    expect([r.voted, r.avg, r.median, r.wide, r.most]).toEqual([2, '1', '1', false, '1']);
  });
  test('the average and median are cards on the deck (#787): 3 and 5 make 5, never 4', () => {
    const r = results(['3', '5'], FIB)!;
    expect([r.avg, r.median, r.most]).toEqual(['5', '5', '5']);
    expect(results(['2', '13'], FIB)!.avg).toBe('8');
  });
  test('every card played once: a tie, the median preselected', () => {
    const r = results(['1', '3', '8', '13'], FIB)!;
    expect([r.tie, r.median, r.most]).toEqual([true, '5', '5']);
    expect(results(['3', '3', '5'], FIB)!.tie).toBe(false);
  });
  test('no numbers, no results', () => expect(results(['?', 'coffee'], FIB)).toBeNull());
  test('another deck spaces its own cards: 4 and 16 on powers of 2 are two cards apart', () => {
    const r = results(['4', '16'], ['0', '1', '2', '4', '8', '16', '32'])!;
    expect([r.wide, r.bars.map(b => b.card)]).toEqual([false, ['4', '8', '16']]);
  });
  test('T-shirt sizes (#402): spread and bars by deck order; average and median of their points, none without', () => {
    const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'], SP: Record<string, number> = { XS: 1, S: 2, M: 3, L: 5, XL: 8, XXL: 13 };
    const r = results(['L', 'M', 'L', 'XXL'], SIZES, c => SP[c] ?? null)!;
    expect([r.lo, r.hi, r.most, r.avg, r.median, r.wide]).toEqual(['M', 'XXL', 'L', 'XL', 'L', true]);
    const n = results(['S', 'XL'], SIZES, () => null)!;
    expect([n.avg, n.median, n.tie, n.most]).toEqual([null, null, true, 'XL']);
  });
  test('timer lengths', () => expect([30, 60, 90, 300].map(timerText)).toEqual(['30 s', '1 min', '1 min 30 s', '5 min']));
});

describe('poker card keys (#261)', () => {
  const BIG = ['0', '0.5', '1', '2', '3', '5', '8', '13', '21', '34', '55', '89', '?', 'coffee'];
  test('number cards take 1 to 9 then 0 by their place; ? and coffee their own keys; the rest none', () => {
    expect(BIG.map(c => cardKey(c, BIG))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '', '', '?', 'C']);
  });
  test('a key votes the card it shows, any case; an unused key votes nothing', () => {
    expect(['1', '0', '?', 'c', 'C', 'x'].map(k => keyCard(k, BIG))).toEqual(['0', '34', '?', 'coffee', 'coffee', null]);
    expect(keyCard('9', FIB)).toBe('21');
    expect(keyCard('0', FIB)).toBeNull();
  });
  test('? in the middle of a deck does not shift the number keys', () => {
    const d = ['1', '?', '2', 'coffee', '3'];
    expect(d.map(c => cardKey(c, d))).toEqual(['1', '?', '2', 'C', '3']);
  });
});

describe('team deck values (#403)', () => {
  test('numbers stand for themselves; other cards take points after =, or none', () => {
    const d = parseDeck(' 1, 2.5 ,Day = 8, Week ');
    expect(d).toEqual({ cards: ['1', '2.5', 'Day', 'Week'], sp: [1, 2.5, 8, null] });
    if (typeof d !== 'string') expect(deckText(d.cards, d.sp)).toBe('1, 2.5, Day=8, Week');
  });
  test('one card, or points not in halves, say what is wrong', () => {
    expect(typeof parseDeck('5')).toBe('string');
    expect(parseDeck('1, X=0.3')).toBe('X: points are a number in halves');
  });
});
