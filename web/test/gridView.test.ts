// Grid views (#187): the rows a view shows from its filters, sort and grouping (model/gridView.ts).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { viewRows, type GHead } from '../src/model/gridView';
import type { GridView, GVFilt, Plan, Row, ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };

// Today is Thursday 2026-12-10, so this week runs to Sunday the 13th and the next two weeks to the 24th.
function plan(): Plan {
  return norm({
    title: 'P', cal: { asof: '2026-12-10' }, releases: [{ id: 'r1', name: 'Spring' }, { id: 'r2', name: 'Autumn' }],
    items: [
      { id: 'o', type: 'obj', name: 'Objective' },
      { id: 'f', type: 'feat', name: 'Feature', parent: 'o', rel: 'r2' },
      { id: 'g', type: 'feat', name: 'Other feature', parent: 'o' },
      { id: 'a', type: 'task', name: 'Alpha', parent: 'f', owner: 'Zed', due: '2026-12-01', status: 'doing', key: 'ABC-1' },
      { id: 'b', type: 'task', name: 'beta', parent: 'f', owner: ' amy ', status: 'done', rel: 'r1' },
      { id: 'c', type: 'task', name: 'Gamma 10', parent: 'f', due: '2026-12-12', notes: 'Waiting on the vendor' },
      { id: 'd', type: 'task', name: 'Gamma 9', parent: 'g', owner: 'amy', due: '2026-12-20' },
      { id: 'e', type: 'task', name: 'Epsilon', parent: 'g', due: '2027-01-15' },
    ],
  })!;
}
const S = plan(), C = recalc(S, VC).C;
const view = (v: Partial<GridView>): GridView => ({ ...DEFAULT_VIEW, id: 'v', ...v });
const ids = (rows: (Row | GHead)[]) => rows.map(r => 'gh' in r ? `[${r.label} ${r.n}]` : r.id);
const flat = (filt: GVFilt, v: Partial<GridView> = {}) => ids(viewRows(S, C, view({ group: 'none', filt, ...v }), null, new Set()).rows);

describe('Grid view filters', () => {
  test('owner matches the trimmed name; a task\'s release is its own, else its feature\'s', () => {
    expect(flat({ owner: ['amy'] })).toEqual(['b', 'd']);
    expect(flat({ rel: ['r2'] })).toEqual(['f', 'a', 'c']);
    expect(flat({ rel: ['r1'] })).toEqual(['b']);
    expect(flat({ rel: [''] })).toEqual(['o', 'g', 'd', 'e']);
  });
  test('under keeps an item and everything below it; text finds the key and notes, any case', () => {
    expect(flat({ under: ['g'] })).toEqual(['g', 'd', 'e']);
    expect(flat({ text: 'abc-1' })).toEqual(['a']);
    expect(flat({ text: 'VENDOR' })).toEqual(['c']);
  });
  test('due windows count from today and leave out undated kinds', () => {
    expect(flat({ due: 'overdue' })).toEqual(['a']);
    expect(flat({ due: 'week' })).toEqual(['c']);
    expect(flat({ due: '2w' })).toEqual(['c', 'd']);
    expect(flat({ due: 'none' })).toEqual(['b']);
    expect(flat({ due: 'range', from: '2026-12-12', to: '2027-01-15' })).toEqual(['c', 'd', 'e']);
  });
  test('filters combine: every one must hold', () => {
    expect(flat({ owner: ['amy'], due: '2w' })).toEqual(['d']);
    expect(flat({ type: ['task'], status: ['ready'] })).toEqual(['c', 'd', 'e']);
  });
});

describe('Grid view sorting', () => {
  test('items with no value go last whichever way the sort runs', () => {
    expect(flat({ type: ['task'] }, { sort: [{ k: 'due', dir: 'asc' }] })).toEqual(['a', 'c', 'd', 'e', 'b']);
    expect(flat({ type: ['task'] }, { sort: [{ k: 'due', dir: 'desc' }] })).toEqual(['e', 'd', 'c', 'a', 'b']);
  });
  test('names compare without case and with numbers in number order', () => {
    expect(flat({ type: ['task'] }, { sort: [{ k: 'name', dir: 'asc' }] })).toEqual(['a', 'b', 'e', 'd', 'c']);
  });
  test('a second key breaks ties in the first', () => {
    expect(flat({ type: ['task'] }, { sort: [{ k: 'owner', dir: 'asc' }, { k: 'due', dir: 'desc' }] })).toEqual(['d', 'b', 'a', 'e', 'c']);
  });
});

describe('Grid view grouping', () => {
  test('owners in name order with a count, no owner last; a closed heading hides its rows only', () => {
    const v = view({ group: 'owner', filt: { type: ['task'] } });
    expect(ids(viewRows(S, C, v, null, new Set()).rows)).toEqual(['[amy 2]', 'b', 'd', '[Zed 1]', 'a', '[No owner 2]', 'c', 'e']);
    expect(ids(viewRows(S, C, v, null, new Set(['amy'])).rows)).toEqual(['[amy 2]', '[Zed 1]', 'a', '[No owner 2]', 'c', 'e']);
  });
  test('releases follow the plan\'s release order, not their names', () => {
    expect(ids(viewRows(S, C, view({ group: 'rel', filt: { type: ['task'] } }), null, new Set()).rows))
      .toEqual(['[Spring 1]', 'b', '[Autumn 2]', 'a', 'c', '[No release 2]', 'd', 'e']);
  });
  test('statuses follow the workflow order', () => {
    const r = viewRows(S, C, view({ group: 'status', filt: { type: ['task'] } }), null, new Set()).rows;
    expect(r.filter(x => 'gh' in x).map(x => (x as GHead).gh)).toEqual(['ready', 'doing', 'done']);
  });
});

describe('Grid view order matches localeCompare', () => {
  // The sort and the owner groups use cached collators; their order must be what localeCompare gave before.
  const names = ['Task 10', 'task 9', 'Task 9', 'Ärger', 'apple', 'Apple', 'zebra', 'Zebra 2', 'zebra 10', 'élan', 'Elan', '10', '9', 'a-b', 'ab', 'a b', 'X1.10', 'X1.9', 'Ω'];
  const P = norm({ title: 'P', items: [{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    ...names.map((n, i) => ({ id: 't' + i, type: 'task', name: n, parent: 'f', owner: n }))] })!;
  const PC = recalc(P, VC).C, byName = new Map(names.map((n, i) => ['t' + i, n]));
  test('sorting by name', () => {
    const got = ids(viewRows(P, PC, view({ group: 'none', filt: { type: ['task'] }, sort: [{ k: 'name', dir: 'asc' }] }), null, new Set()).rows);
    const want = [...byName.keys()].sort((a, b) => byName.get(a)!.localeCompare(byName.get(b)!, undefined, { numeric: true }));
    expect(got.map(i => byName.get(i))).toEqual(want.map(i => byName.get(i)));
  });
  test('owner groups', () => {
    const got = viewRows(P, PC, view({ group: 'owner', filt: { type: ['task'] } }), null, new Set()).rows.filter(x => 'gh' in x).map(x => (x as GHead).gh);
    expect(got).toEqual([...new Set(names)].sort((a, b) => a.localeCompare(b)));
  });
});

describe('Grid view tree', () => {
  test('a filtered tree keeps the found items\' objective and feature so it still reads', () => {
    const r = viewRows(S, C, view({ filt: { owner: ['Zed'] } }), null, new Set());
    expect(r.mode).toBe('tree');
    expect(ids(r.rows).filter(x => S.items.some(i => i.id === x))).toEqual(['o', 'f', 'a']);
  });
  test('priority ascending alone keeps priority rows; any other sort is a flat list', () => {
    expect(viewRows(S, C, view({ sort: [{ k: 'prio', dir: 'asc' }] }), null, new Set()).mode).toBe('prio');
    expect(viewRows(S, C, view({ sort: [{ k: 'prio', dir: 'desc' }] }), null, new Set()).mode).toBe('flat');
  });
});

describe('Grid view: objectives\' and features\' own Start and Due (#557)', () => {
  // Today is 2026-12-10. f1 is overdue with its task running past it; f2's task ends within a week of its Due (at risk);
  // f3 and the objective have no dates of their own; f4 has a Start only.
  const P = norm({
    title: 'P', cal: { asof: '2026-12-10' },
    items: [
      { id: 'o', type: 'obj', name: 'Objective' },
      { id: 'f1', type: 'feat', name: 'Late', parent: 'o', startBy: '2026-11-01', due: '2026-12-05' },
      { id: 'f2', type: 'feat', name: 'Risky', parent: 'o', startBy: '2026-12-01', due: '2026-12-12' },
      { id: 'f3', type: 'feat', name: 'Undated', parent: 'o' },
      { id: 'f4', type: 'feat', name: 'Start only', parent: 'o', startBy: '2026-12-03' },
      { id: 't1', type: 'task', name: 'T1', parent: 'f1', due: '2026-12-20' },
      { id: 't2', type: 'task', name: 'T2', parent: 'f2', due: '2026-12-11' },
      { id: 't3', type: 'task', name: 'T3', parent: 'f3', due: '2026-12-11' },
    ],
  })!;
  const PC = recalc(P, VC).C, rows = (filt: GVFilt, v: Partial<GridView> = {}) => ids(viewRows(P, PC, view({ group: 'none', filt, ...v }), null, new Set()).rows);
  test('Start and Due sort on the feature\'s own dates; undated ones go last', () => {
    expect(rows({ type: ['feat'] }, { sort: [{ k: 'due', dir: 'asc' }] })).toEqual(['f1', 'f2', 'f3', 'f4']);
    expect(rows({ type: ['feat'] }, { sort: [{ k: 'startBy', dir: 'asc' }] })).toEqual(['f1', 'f2', 'f4', 'f3']);
    expect(rows({ type: ['feat'] }, { sort: [{ k: 'due', dir: 'desc' }] })).toEqual(['f2', 'f1', 'f3', 'f4']);
  });
  test('the Due filter uses a feature\'s own Due and leaves out features with no dates', () => {
    expect(rows({ due: 'overdue' })).toEqual(['f1']);
    expect(rows({ due: 'week' })).toEqual(['f2', 't2', 't3']);
    expect(rows({ due: 'none' })).toEqual(['f4']);
    expect(rows({ due: 'range', from: '2026-12-01', to: '2026-12-06' })).toEqual(['f1']);
  });
  test('late and at-risk flags count features by their own Due', () => {
    expect(rows({ type: ['feat', 'obj'], flags: ['late'] })).toEqual(['f1']);
    expect(rows({ type: ['feat', 'obj'], flags: ['risk'] })).toEqual(['f2']);
    expect(rows({ type: ['feat'] }, { sort: [{ k: 'flags', dir: 'asc' }] })).toEqual(['f1', 'f2', 'f3', 'f4']);
  });
  test('objectives and features without dates of their own carry no flags, as before', () => {
    expect(flat({ flags: ['late', 'risk'] }).filter(x => ['o', 'f', 'g'].includes(x))).toEqual([]);
  });
});
