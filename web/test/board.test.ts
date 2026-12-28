// The Board view (#374): which tasks it shows, their columns and swimlanes, and its stored settings (model/board.ts).
import { describe, expect, test } from 'bun:test';
import { ALL, boardLanes, boardPlace, boardTasks, colCounts, NO_SPRINT, normBoard, sprintNames, stepCol } from '../src/model/board';
import { recalc } from '../src/model/compute';
import { norm, sample } from '../src/model/core';
import { DEF_ST } from '../src/model/statuses';
import type { ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'board', relHide: null, relPage: null };
const it = (id: string, type: string, parent: string | null, o: Record<string, unknown> = {}) => ({ id, type, parent, name: id, ...o });
const S = norm({ items: [
  it('o1', 'obj', null, { name: 'Ingest' }), it('f1', 'feat', 'o1', { name: 'Load' }), it('f2', 'feat', 'o1', { name: 'Check' }),
  it('a', 'task', 'f1', { owner: 'Zoe', sprint: 'S2', status: 'doing' }),
  it('b', 'task', 'f1', { owner: 'Al', sprint: 'S1' }),
  it('c', 'task', 'f2', { sprint: 'S2', status: 'blocked' }),
  it('d', 'task', 'f2', { owner: 'Al', status: 'done' }),
  it('m', 'ms', null),
] })!;
const C = recalc(S, V).C;
const ids = (xs: { id: string }[]) => xs.map(x => x.id);

describe('boardTasks', () => {
  test('tasks only, in plan order; a sprint, or the tasks without one', () => {
    expect(ids(boardTasks(C, ALL))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(boardTasks(C, 'S2'))).toEqual(['a', 'c']);
    expect(ids(boardTasks(C, NO_SPRINT))).toEqual(['d']);
  });
  test('the plan\'s filter applies', () => {
    const F = recalc(S, { ...V, flt: { hide: ['done', 'blocked'], compact: true } }).C;
    expect(ids(boardTasks(F, ALL))).toEqual(['a', 'b']);
  });
});

describe('sprintNames', () => {
  test('the Calendar\'s in its order, then names only tasks carry', () => {
    expect(sprintNames(C, null)).toEqual(['S2', 'S1']);
    expect(sprintNames(C, ['S0', 'S1'])).toEqual(['S0', 'S1', 'S2']);
  });
});

describe('boardLanes', () => {
  const ts = boardTasks(C, ALL);
  test('no lanes: one, split by stored status', () => {
    const [l, ...more] = boardLanes(C, ts, 'none');
    expect(more).toEqual([]);
    expect(Object.fromEntries(Object.entries(l!.cells).map(([k, v]) => [k, ids(v)]))).toEqual({ todo: ['b'], doing: ['a'], blocked: ['c'], done: ['d'] });
  });
  test('owners A to Z, no owner last', () => {
    const ls = boardLanes(C, ts, 'owner');
    expect(ls.map(l => [l.name, l.n])).toEqual([['Al', 2], ['Zoe', 1], ['No owner', 1]]);
  });
  test('features in plan order, named with their ID; objectives the same; each lane knows its item, for its dates', () => {
    expect(boardLanes(C, ts, 'feat').map(l => [l.id, l.name, l.n, l.item])).toEqual([['g:f1', `${C.lbl.f1} Load`, 2, 'f1'], ['g:f2', `${C.lbl.f2} Check`, 2, 'f2']]);
    expect(boardLanes(C, ts, 'obj').map(l => [l.id, l.n, l.item])).toEqual([['g:o1', 4, 'o1']]);
    expect(boardLanes(C, ts, 'owner').some(l => 'item' in l)).toBe(false);
  });
  test('the sample plan\'s lanes go in plan order, not by their tasks\' rank (#606)', () => {
    const SC = recalc(sample(), V).C, sts = boardTasks(SC, ALL);
    expect(boardLanes(SC, sts, 'feat').map(l => SC.code[l.item!])).toEqual(['1.1', '1.2', '1.3', '2.1', '2.2', '3.1', '3.2']);
    expect(boardLanes(SC, sts, 'obj').map(l => SC.code[l.item!])).toEqual(['1', '2', '3']);
  });
  test('column counts add up every lane', () => {
    expect(colCounts(boardLanes(C, ts, 'owner'))).toEqual({ todo: 1, doing: 1, blocked: 1, done: 1 });
  });
});

describe('normBoard', () => {
  test('keeps known lanes and whole WIP limits above 0, capped, by status id; drops the rest', () => {
    expect(normBoard({ lanes: 'owner', wip: { doing: 3.7, done: 0, todo: 5000, 'no good': 2, rev: 2 } })).toEqual({ lanes: 'owner', wip: { doing: 3, todo: 999, rev: 2 } });
    expect(normBoard({ lanes: 'none', wip: { doing: -1 } })).toBeNull();
    expect(normBoard('x')).toBeNull();
  });
  test('keeps column colours as lowercase hex and hidden or collapsed columns once each', () => {
    expect(normBoard({ color: { doing: '#AB6400', done: 'red', 'no good': '#000000' }, hidden: ['done', 'done', 7], collapsed: ['todo'] }))
      .toEqual({ color: { doing: '#ab6400' }, hidden: ['done'], collapsed: ['todo'] });
  });
  test('an old plan has none, and a saved one survives norm()', () => {
    expect(S.board).toBeUndefined();
    expect(norm({ items: [], board: { lanes: 'feat', wip: { doing: 2 } } })!.board).toEqual({ lanes: 'feat', wip: { doing: 2 } });
  });
});

test('stepCol follows the plan\'s statuses and stops at either end', () => {
  expect([stepCol(DEF_ST, 'todo', -1), stepCol(DEF_ST, 'todo', 1), stepCol(DEF_ST, 'done', 1)]).toEqual([null, 'doing', null]);
});

describe('boardPlace', () => {
  const fresh = () => { const P = structuredClone(S); return { P, C: recalc(P, V).C } };
  test('a drop where its rank would put it anyway changes the status only, not the priority list', () => {
    const { P, C } = fresh();
    boardPlace(P, C, DEF_ST, ['a'], 'b', 'doing', 1);
    expect([P.items.find(x => x.id === 'b')!.status, P.prio]).toEqual(['doing', []]);
  });
  test('a drop above a card ranks it there', () => {
    const { P, C } = fresh();
    boardPlace(P, C, DEF_ST, ['a'], 'b', 'doing', 0);
    expect(P.prio).toEqual(['b']);
    expect(ids(boardTasks(recalc(P, V).C, ALL)).slice(0, 2)).toEqual(['b', 'a']);
  });
  test('a drop under the last card is last there, whether the cards above are ranked, unranked or both (#841)', () => {
    const doing = (prio: string[]) => {
      const P = structuredClone(S); P.prio = prio; for (const x of ['b', 'c']) P.items.find(i => i.id === x)!.status = 'doing';
      const C = recalc(P, V).C, cell = ids(boardTasks(C, ALL).filter(t => t.status === 'doing' && t.id !== 'a'));
      boardPlace(P, C, DEF_ST, cell, 'a', 'doing', cell.length);
      return [cell, ids(boardTasks(recalc(P, V).C, ALL).filter(t => t.status === 'doing'))];
    };
    expect(doing([])).toEqual([['b', 'c'], ['b', 'c', 'a']]);
    expect(doing(['c'])).toEqual([['c', 'b'], ['c', 'b', 'a']]);
    expect(doing(['c', 'd', 'b'])).toEqual([['c', 'b'], ['c', 'b', 'a']]);
  });
});
