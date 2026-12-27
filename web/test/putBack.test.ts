import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { withoutLocked } from '../src/model/putBack';
import type { Plan } from '../src/model/types';

const start = () => norm({ title: 'P', items: [{ id: 'o1', type: 'obj', name: 'Goal' }, { id: 'f1', type: 'feat', parent: 'o1', name: 'Work' },
  { id: 't1', type: 'task', parent: 'f1', name: 'Build', owner: 'Jo' }, { id: 't2', type: 'task', parent: 'f1', name: 'Guide', deps: [{ id: 't1' }] }] })!;
/** The plan as saved and after each edit. */
const after = (...edits: ((S: Plan) => void)[]) => edits.reduce<Plan[]>((l, f) => { const S = structuredClone(l.at(-1)!); f(S); return [...l, S] }, [start()]);
const put = (steps: Plan[], locks: string[]) => withoutLocked(steps.map(s => JSON.stringify(s)), locks);
const item = (S: Plan, id: string) => S.items.find(i => i.id === id)!;
const add = (id: string, at: number) => (S: Plan) => { S.items.splice(at, 0, { ...structuredClone(item(S, 't2')), id, name: id }) };
const done = (S: Plan) => { Object.assign(item(S, 't1'), { status: 'done', startedOn: '2030-01-07', doneOn: '2030-01-07' }) };

describe('withoutLocked (#829)', () => {
  test('puts the locked edit back whole, with the dates it stamped and the item it added, and keeps the others', () => {
    const S = put(after(S => { item(S, 't2').name = 'Guide v2' }, S => { done(S); add('t1b', 3)(S) }, S => { item(S, 't1').name = 'Build it'; S.title = 'Q' }, add('t3', 4)), ['status']);
    expect(item(S, 't1')).toMatchObject({ name: 'Build it', status: 'todo', startedOn: '', doneOn: '' });
    expect([S.title, item(S, 't2').name, S.items.map(i => i.id)]).toEqual(['Q', 'Guide v2', ['o1', 'f1', 't1', 't3', 't2']]);
  });
  test('a deletion a lock refuses comes back in its place, through a later edit', () => {
    const S = put(after(S => { S.items = S.items.filter(i => i.id !== 't1'); item(S, 't2').deps = [] }, S => { item(S, 't2').name = 'Guide v2' }), ['links']);
    expect([S.items.map(i => i.id), item(S, 't2').name, item(S, 't2').deps.map(d => d.id)]).toEqual([['o1', 'f1', 't1', 't2'], 'Guide v2', ['t1']]);
  });
  test('nothing locked touched: every edit stays; an edit that needs one put back: none does', () => {
    const steps = after(S => { item(S, 't2').name = 'Guide v2' }, done);
    expect(put(steps, ['owner'])).toEqual(steps[2]!);
    // t1 moved into a feature whose owner the lock refuses: it has nowhere to go without it.
    const S = put(after(S => { S.items.push({ ...structuredClone(item(S, 'f1')), id: 'f2', name: 'More', owner: 'Al' }) }, S => { item(S, 't1').parent = 'f2' }), ['owner']);
    expect(S).toEqual(start());
  });
});
