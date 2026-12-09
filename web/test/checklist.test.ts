// Item checklists (#400): stored as an optional field, cleaned by norm(), never part of scheduling.
import { describe, expect, test } from 'bun:test';
import { CHECK_LEN, CHECK_MAX, checkTxt, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';

const plan = (check: unknown) => norm({ items: [{ id: 't1', type: 'task', name: 'T', check }, { id: 't2', type: 'task', name: 'U', deps: ['t1'] }] })!;

describe('checklist', () => {
  test('an old plan has none, and an empty or broken one is dropped', () => {
    for (const v of [undefined, [], 'x', [null, 3, 'a']]) expect('check' in plan(v).items[0]!).toBe(false);
  });
  test('entries keep text and done; bad or repeated ids get fresh ones; caps apply', () => {
    const c = plan([{ id: 'a', t: 'one', done: true }, { id: 'a', t: 'two', done: 'yes' }, { id: '<b>', t: 'x'.repeat(CHECK_LEN + 9) }]).items[0]!.check!;
    expect(c[0]).toEqual({ id: 'a', t: 'one', done: true });
    expect(c[1]!.id).not.toBe('a'); expect(c[1]!.done).toBeUndefined();
    expect(c[2]!.id).toMatch(/^[\w-]{1,64}$/); expect(c[2]!.t.length).toBe(CHECK_LEN);
    expect(plan(Array.from({ length: CHECK_MAX + 5 }, (_, i) => ({ id: 'c' + i, t: 's' }))).items[0]!.check!.length).toBe(CHECK_MAX);
  });
  test('progress reads done of total, and steps never change the schedule', () => {
    const S = plan([{ id: 'a', t: 'one', done: true }, { id: 'b', t: 'two' }]);
    expect(checkTxt(S.items[0]!)).toBe('1/2'); expect(checkTxt(S.items[1]!)).toBe('');
    const bare = plan(undefined), C1 = planCalc(S), C2 = planCalc(bare);
    expect([C1.step.t1, C1.step.t2, C1.eff.t1]).toEqual([C2.step.t1, C2.step.t2, C2.eff.t1]);
  });
});
