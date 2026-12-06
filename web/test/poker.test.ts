import { describe, expect, test } from 'bun:test';
import { results, timerText } from '../src/model/poker';

const FIB = ['0', '0.5', '1', '2', '3', '5', '8', '13', '21'];

describe('poker results', () => {
  test('the mockup round: 5, 5, 13, 3, 5 and a watcher', () => {
    const r = results(['5', '5', '13', '3', '5'], FIB)!;
    expect([r.lo, r.hi, r.most, r.mostN, r.avg, r.median, r.wide]).toEqual(['3', '13', '5', 3, 6.2, 5, true]);
    expect(r.bars).toEqual([{ card: '3', n: 1 }, { card: '5', n: 3 }, { card: '8', n: 0 }, { card: '13', n: 1 }]);
  });
  test('? and coffee are left out; two cards apart is not wide', () => {
    const r = results(['?', 'coffee', '0.5', '2'], FIB)!;
    expect([r.voted, r.avg, r.median, r.wide, r.most]).toEqual([2, 1.3, 1.25, false, '1']);
  });
  test('every card played once: a tie, the median preselected', () => {
    const r = results(['1', '3', '8', '13'], FIB)!;
    expect([r.tie, r.median, r.most]).toEqual([true, 5.5, '5']);
    expect(results(['3', '3', '5'], FIB)!.tie).toBe(false);
  });
  test('no numbers, no results', () => expect(results(['?', 'coffee'], FIB)).toBeNull());
  test('another deck spaces its own cards: 4 and 16 on powers of 2 are two cards apart', () => {
    const r = results(['4', '16'], ['0', '1', '2', '4', '8', '16', '32'])!;
    expect([r.wide, r.bars.map(b => b.card)]).toEqual([false, ['4', '8', '16']]);
  });
  test('timer lengths', () => expect([30, 60, 90, 300].map(timerText)).toEqual(['30 s', '1 min', '1 min 30 s', '5 min']));
});
