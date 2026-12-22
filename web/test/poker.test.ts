import { describe, expect, test } from 'bun:test';
import { byCard, cardKey, deckText, keyCard, parseDeck, progressText, results, timerText } from '../src/model/poker';

const FIB = ['0', '0.5', '1', '2', '3', '5', '8', '13', '21'];

describe('poker results', () => {
  test('the mockup round: 5, 5, 13, 3, 5 and a watcher', () => {
    const r = results(['5', '5', '13', '3', '5'], FIB)!;
    expect([r.lo, r.hi, r.most, r.mostN, r.wide]).toEqual(['3', '13', '5', 3, true]);
    expect(r.bars).toEqual([{ card: '3', n: 1 }, { card: '5', n: 3 }, { card: '8', n: 0 }, { card: '13', n: 1 }]);
  });
  test('? and coffee are left out; two cards apart is not wide', () => {
    const r = results(['?', 'coffee', '0.5', '2'], FIB)!;
    expect([r.voted, r.wide, r.most]).toEqual([2, false, '2']);
  });
  test('a tie takes the higher card, whether some cards tie or all do (#787: no average or median)', () => {
    const r = results(['1', '3', '8', '13'], FIB)!;
    expect([r.tie, r.most]).toEqual([true, '13']);
    expect(results(['3', '5'], FIB)!.most).toBe('5');
    const m = results(['1', '1', '2', '2', '2', '3', '5', '3', '8', '5'], FIB)!;
    expect([m.most, m.mostN, m.tie, m.lo, m.hi, m.wide]).toEqual(['2', 3, false, '1', '8', true]);
    expect(results(['3', '3', '5'], FIB)!.tie).toBe(false);
  });
  test('no numbers, no results', () => expect(results(['?', 'coffee'], FIB)).toBeNull());
  test('the revealed list goes by card, lowest first; no card, then watchers, come last (#795)', () => {
    const deck = [...FIB, '?', 'coffee'], seat = (name: string, card?: string, watching = false) => ({ name, card, watching });
    const order = byCard([seat('Kyler'), seat('Scott', '21'), seat('Eve', undefined, true), seat('Ben', '5'), seat('Evan', '0'), seat('Dan', '?'), seat('Jeff', '3'), seat('Matheus', '5'), seat('Half', '0.5')], deck);
    expect(order.map(p => p.name)).toEqual(['Evan', 'Half', 'Jeff', 'Ben', 'Matheus', 'Scott', 'Dan', 'Kyler', 'Eve']);
  });
  test('another deck spaces its own cards: 4 and 16 on powers of 2 are two cards apart', () => {
    const r = results(['4', '16'], ['0', '1', '2', '4', '8', '16', '32'])!;
    expect([r.wide, r.bars.map(b => b.card)]).toEqual([false, ['4', '8', '16']]);
  });
  test('T-shirt sizes (#402): spread and bars by deck order', () => {
    const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
    const r = results(['L', 'M', 'L', 'XXL'], SIZES)!;
    expect([r.lo, r.hi, r.most, r.wide]).toEqual(['M', 'XXL', 'L', true]);
    const n = results(['S', 'XL'], SIZES)!;
    expect([n.tie, n.most]).toEqual([true, 'XL']);
  });
  test('timer lengths', () => expect([30, 60, 90, 300].map(timerText)).toEqual(['30 s', '1 min', '1 min 30 s', '5 min']));
});

describe('how far a session is (#804)', () => {
  const st = (sp: number | null, skipped = false) => ({ sp, skipped });
  test('left counts the story being voted on; a skipped story is neither done nor left', () => {
    expect(progressText([st(null), st(null), st(null)])).toBe('0 of 3 done · 3 left');
    expect(progressText([st(5), st(null, true), st(null), st(null), st(null)])).toBe('1 of 5 done · 3 left · 1 skipped');
  });
  test('nothing left: no "0 left", and a skipped story that was estimated after all counts as done', () => {
    expect(progressText([st(5), st(0)])).toBe('2 of 2 done');
    expect(progressText([st(5), st(null, true)])).toBe('1 of 2 done · 1 skipped');
    expect(progressText([st(3, true), st(null)])).toBe('1 of 2 done · 1 left');
  });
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
