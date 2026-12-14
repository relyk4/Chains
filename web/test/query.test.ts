// The query language in every view (#387): the filter's query, a Grid view's query, saved filters in the plan.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { viewRows } from '../src/model/gridView';
import { queryKeep } from '../src/model/query';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import type { Flt, ViewCtx } from '../src/model/types';

const V = (flt: Partial<Flt> = {}): ViewCtx => ({ sel: null, selRel: null, focus: null, flt: { hide: [], compact: true, ...flt }, view: 'map', relHide: null, relPage: null });
const S = () => norm({ title: 'P', statuses: [{ id: 'todo', name: 'Backlog', cat: 'todo' }, { id: 'doing', name: 'Doing', cat: 'doing' }, { id: 'rev', name: 'In review', cat: 'doing' }, { id: 'blocked', name: 'Blocked', cat: 'blocked' }, { id: 'done', name: 'Done', cat: 'done' }],
  filters: [{ id: 'f1', name: 'Mine', q: 'owner:jo' }, { id: 'f1', name: 'Dup', q: 'x' }, { id: 'f2', name: '', q: 'x' }],
  items: [
    { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    { id: 'a', type: 'task', name: 'A', parent: 'f', owner: 'Jo', labels: ['api'], due: '2027-01-10', sp: 3, status: 'doing', st: 'rev' },
    { id: 'b', type: 'task', name: 'B', parent: 'f', owner: 'Kim', sprint: 'Sprint 2', due: '2027-02-10', sp: 8 },
    { id: 'c', type: 'task', name: 'C', parent: 'f', owner: 'Kim', labels: ['ui'] },
    { id: 'm', type: 'ms', name: 'Gate', due: '2027-01-20', deps: [{ id: 'a' }] },
  ] })!;
const shown = (q: string) => { const { C } = recalc(S(), V({ q })); return [...C.order, ...C.mss].filter(t => C.fs!.has(t.id)).map(t => t.id) };

describe('the query in the filter', () => {
  test('keeps the tasks and milestones it matches, by labels, custom status, sprint, dates and SP', () => {
    expect(shown('label:api OR sprint:"sprint 2"')).toEqual(['a', 'b']);
    expect(shown('status:"in review"')).toEqual(['a']);
    expect(shown('due<2027-01-31 AND NOT type:milestone')).toEqual(['a']);
    expect(shown('sp>=5 OR (owner:kim AND NOT label:ui AND sp<5)')).toEqual(['b']);
    expect(shown('due:none')).toEqual(['c']);
  });
  test('an empty query is no filter', () => {
    expect(recalc(S(), V({ q: '  ' })).C.fs).toBeNull();
  });
  test('a Grid view keeps its own query', () => {
    const P = S(), { C } = recalc(P, V());
    expect(viewRows(P, C, { ...DEFAULT_VIEW, id: 'x', group: 'none', filt: { q: 'owner:kim' } }, null, new Set()).rows.map(r => 'id' in r ? r.id : '')).toEqual(['b', 'c']);
  });
});

test('due:, start: and late match objectives and features by their own dates and flags (#557)', () => {
  const P = S(); P.cal = { ...P.cal, asof: '2027-03-01' };
  const f = P.items.find(i => i.id === 'f')!; f.startBy = '2027-01-01'; f.due = '2027-02-01';
  const keep = (q: string) => { const { C } = recalc(P, V()); const k = queryKeep(P, C, q)!; return P.items.filter(k).map(i => i.id) };
  expect(keep('type:feature AND due<2027-03-01')).toEqual(['f']);
  expect(keep('start>=2027-01-01 AND NOT type:task')).toEqual(['f']);
  expect(keep('late AND NOT type:task AND NOT type:milestone')).toEqual(['f']);
});

test('saved filters in the plan: named, with a query, one per id; old plans have none', () => {
  expect(S().filters).toEqual([{ id: 'f1', name: 'Mine', q: 'owner:jo' }]);
  expect(norm({ items: [] })!.filters).toBeUndefined();
});
