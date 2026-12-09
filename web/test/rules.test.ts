// Automation rules (#414): stored shape, triggers on what the edit changed, one pass (no loops).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { normRules, ruleSnap, runRules, type Rule } from '../src/model/rules';
import { doneBefore, spawnRepeats } from '../src/model/repeat';
import type { Item, Plan } from '../src/model/types';

const P = (rules: Rule[]): Plan => norm({ title: 'R', rules, items: [
  { id: 'f', type: 'feat', parent: null, name: 'F', deps: [] },
  { id: 'a', type: 'task', parent: 'f', name: 'A', status: 'doing', labels: ['review'], sprint: 'S1', deps: [] },
  { id: 'b', type: 'task', parent: 'f', name: 'B', status: 'todo', deps: [] }] })!;
const set = (it: Item, v: string) => { it.status = v };
const run = (S: Plan, f: (S: Plan) => void) => { const b = ruleSnap(S); f(S); return runRules(S, b, set).map(i => i.id) };
const it = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const r = (o: Partial<Rule>): Rule => ({ id: 'r' + Math.random().toString(36).slice(2, 6), when: 'status', wv: 'done', then: 'drop', tv: 'review', ...o });

describe('automation rules (#414)', () => {
  test('norm keeps complete rules only, and none as absent', () => {
    const sid = (x: unknown) => String(x ?? '');
    expect(normRules([{ id: 'x', when: 'status', wv: 'late', then: 'add', tv: 'y' }, { id: 'y', when: 'label', wv: '', then: 'add', tv: 'y' }], sid)).toBeUndefined();
    expect(normRules([{ id: 'x', when: 'label', wv: 'Hot', then: 'unsprint', tv: 'junk', off: true }], sid)).toEqual([{ id: 'x', when: 'label', wv: 'Hot', then: 'unsprint', tv: '', off: true }]);
    expect('rules' in norm({ title: 'R', items: [] })!).toBe(false);
  });
  test('a status change fires its rule; tasks the edit left alone and new tasks do not', () => {
    const S = P([r({})]);
    expect(run(S, S => { it(S, 'a').status = 'done'; S.items.push({ ...it(S, 'b'), id: 'c', status: 'done', labels: ['review'] }) })).toEqual(['a']);
    expect([it(S, 'a').labels, it(S, 'c').labels]).toEqual([undefined, ['review']]);
    expect(run(S, S => { it(S, 'a').name = 'A2' })).toEqual([]);
  });
  test('a new label sets status, owner and sprint; an off rule does nothing', () => {
    const S = P([r({ when: 'label', wv: 'blocked-by-vendor', then: 'status', tv: 'blocked' }), r({ when: 'label', wv: 'blocked by vendor', then: 'owner', tv: 'Vendor desk' }),
      r({ when: 'label', wv: 'blocked by vendor', then: 'unsprint', tv: '' }), r({ when: 'label', wv: 'blocked by vendor', then: 'add', tv: 'never', off: true })]);
    run(S, S => { it(S, 'a').labels = ['review', 'Blocked by vendor'] });
    expect([it(S, 'a').status, it(S, 'a').owner, it(S, 'a').sprint, it(S, 'a').labels]).toEqual(['blocked', 'Vendor desk', undefined, ['review', 'Blocked by vendor']]);
  });
  test('a rule\'s effect never sets off another rule, so two rules that feed each other stop after one step', () => {
    const S = P([r({ when: 'status', wv: 'done', then: 'add', tv: 'shipped' }), r({ when: 'label', wv: 'shipped', then: 'status', tv: 'doing' })]);
    expect(run(S, S => { it(S, 'b').status = 'done' })).toEqual(['b']);
    expect([it(S, 'b').status, it(S, 'b').labels]).toEqual(['done', ['shipped']]);
  });
  test('for someone bound by field locks, an action on a locked group is skipped and listed; others still act', () => {
    const S = P([r({ when: 'label', wv: 'x', then: 'status', tv: 'blocked' }), r({ when: 'label', wv: 'x', then: 'add', tv: 'seen' })]), skipped: Rule[] = [];
    const b = ruleSnap(S); it(S, 'b').labels = ['x'];
    expect(runRules(S, b, set, ['status'], skipped).map(i => i.id)).toEqual(['b']);
    expect([it(S, 'b').status, it(S, 'b').labels, skipped.map(x => x.then)]).toEqual(['todo', ['x', 'seen'], ['status']]);
  });
  test('a rule that marks a repeating task done runs before repeats, so its next copy is made in the same edit', () => {
    const S = P([r({ when: 'label', wv: 'ship', then: 'status', tv: 'done' })]); it(S, 'b').repeat = 'week';
    const b = ruleSnap(S), open = doneBefore(S);
    it(S, 'b').labels = ['ship'];
    runRules(S, b, set);
    expect(spawnRepeats(S, null, open).length).toBe(1);
  });
});
