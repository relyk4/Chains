import { describe, expect, test } from 'bun:test';
import { results } from '../src/model/poker';

describe('poker results', () => {
  test('the mockup round: 5, 5, 13, 3, 5 and a watcher', () => {
    const r = results(['5', '5', '13', '3', '5'])!;
    expect([r.lo, r.hi, r.most, r.mostN, r.avg, r.median, r.wide]).toEqual(['3', '13', '5', 3, 6.2, 5, true]);
    expect(r.bars).toEqual([{ card: '3', n: 1 }, { card: '5', n: 3 }, { card: '8', n: 0 }, { card: '13', n: 1 }]);
  });
  test('? and coffee are left out; two cards apart is not wide', () => {
    const r = results(['?', 'coffee', '0.5', '2'])!;
    expect([r.voted, r.avg, r.median, r.wide, r.most]).toEqual([2, 1.3, 1.25, false, '2']);
  });
  test('no numbers, no results', () => expect(results(['?', 'coffee'])).toBeNull());
});
