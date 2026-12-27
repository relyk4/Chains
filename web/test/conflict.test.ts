import { describe, expect, test } from 'bun:test';
import { norm, stampStatus } from '../src/model/core';
import { planDelta } from '../src/model/conflict';
import type { Plan } from '../src/model/types';

const items = [{ id: 'o1', type: 'obj', name: 'Goal' }, { id: 'f1', type: 'feat', parent: 'o1', name: 'Work' },
  { id: 't1', type: 'task', parent: 'f1', name: 'Build read model tables', owner: 'Jo' }, { id: 't2', type: 'task', parent: 'f1', name: 'Wire it up' }];
const base = () => norm({ title: 'P', items: structuredClone(items) })!;
const edit = (f: (S: Plan) => void) => { const S = base(); f(S); return S };
const item = (S: Plan, id: string) => S.items.find(i => i.id === id)!;

describe('planDelta (#690)', () => {
  test('says which item and field each copy changed, from what to what', () => {
    const theirs = edit(S => { item(S, 't1').name = 'AdaOnY' }), mine = edit(S => { item(S, 't2').name = 'SamOnZ'; item(S, 't2').status = 'doing' });
    expect(planDelta(base(), theirs)).toEqual([{ id: 't1', name: 'Build read model tables', field: 'Name', from: 'Build read model tables', to: 'AdaOnY' }]);
    expect(planDelta(base(), mine)).toEqual([
      { id: 't2', name: 'Wire it up', field: 'Name', from: 'Wire it up', to: 'SamOnZ' },
      { id: 't2', name: 'Wire it up', field: 'Status', from: 'Not started', to: 'In progress' },
    ]);
  });
  test('a ticket\'s task marked Blocked is one change, its Status', () => {
    const keyed = () => edit(S => { item(S, 't1').key = 'PLAT-12' }), next = keyed(); stampStatus(item(next, 't1'), 'blocked');
    expect(item(next, 't1').synced).toEqual({ blocked: 'plan' });
    expect(planDelta(keyed(), next)).toEqual([{ id: 't1', name: 'Build read model tables', field: 'Status', from: 'Not started', to: 'Blocked' }]);
  });
  test('names items added and deleted, plan-wide parts, and skips view state', () => {
    const next = edit(S => { S.items = S.items.filter(i => i.id !== 't2'); S.items.push({ ...item(S, 't1'), id: 't3', name: 'New one' }); S.title = 'Q'; S.releases = [{ id: 'r1', name: 'R1', target: '', status: 'planned', notes: '', due: '', gate: null }]; S.view = 'grid'; item(S, 't1').collapsed = true });
    expect(planDelta(base(), next).map(d => [d.id, d.field, d.from, d.to])).toEqual([['t3', 'Added', '', ''], ['t2', 'Deleted', '', ''], ['', 'Plan name', 'P', 'Q'], ['', 'Releases', '', '']]);
  });
});
