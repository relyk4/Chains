// The filter's Sprint part (#552): which tasks the map, Gantt and lists show (model/compute.ts fltSet), and the via
// pairs the map draws between shown items linked through hidden ones (model/via.ts).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { fltN, recalc, whyHidden } from '../src/model/compute';
import { viaPairs } from '../src/model/via';
import type { Flt } from '../src/model/types';

const S = () => norm({
  title: 'P', items: [
    { id: 'o', type: 'obj', name: 'Objective' },
    { id: 'f1', type: 'feat', name: 'Sprinted', parent: 'o', sprint: 'Sprint 5' },
    { id: 'a', type: 'task', name: 'A', parent: 'f1', sprint: 'Sprint 5', owner: 'Alex Kim' },
    { id: 'b', type: 'task', name: 'B', parent: 'f1', sprint: 'Sprint 6', owner: 'Sam Lee', deps: [{ id: 'a', type: 'FS', lag: 0 }] },
    { id: 'd', type: 'task', name: 'D', parent: 'f1', sprint: 'Sprint 5', status: 'done' },
    { id: 'f2', type: 'feat', name: 'Unsprinted', parent: 'o', sprint: 'Sprint 5' },
    { id: 'c', type: 'task', name: 'C', parent: 'f2' },
    { id: 'm', type: 'ms', name: 'Gate', deps: [{ id: 'c', type: 'FS', lag: 0 }] },
  ],
})!;
const calc = (flt: Partial<Flt>) => recalc(S(), { sel: null, selRel: null, focus: null, view: 'map', relHide: null, relPage: null, flt: { hide: [], compact: true, ...flt }, who: null }).C;
const shown = (flt: Partial<Flt>) => { const C = calc(flt); return C.fs ? C.order.filter(t => C.fs!.has(t.id)).map(t => t.id) : null };

describe('sprint filter', () => {
  test('several sprints keep the tasks in any of them', () => {
    expect(shown({ sprints: ['Sprint 5', 'Sprint 6'] })).toEqual(['a', 'b', 'd']);
  });
  test('the empty sprint is the tasks with none; a feature\'s sprint doesn\'t count for its tasks', () => {
    expect(shown({ sprints: [''] })).toEqual(['c']);
    expect(shown({ sprints: ['Sprint 5', ''] })).toEqual(['a', 'd', 'c']);
  });
  test('it combines with the status and owner filters', () => {
    expect(shown({ sprints: ['Sprint 5'], hide: ['done'] })).toEqual(['a']);
    expect(shown({ sprints: ['Sprint 5', 'Sprint 6'], owners: ['Sam Lee'] })).toEqual(['b']);
  });
  test('features stay only while a task of theirs shows; milestones stay', () => {
    const C = calc({ sprints: ['Sprint 6'] });
    expect(['f1', 'f2', 'o', 'm'].map(id => C.fs!.has(id))).toEqual([true, false, true, true]);
  });
  test('it counts as one part of the filter, and none picked is off', () => {
    expect(fltN({ hide: [], compact: true, sprints: ['Sprint 5', 'Sprint 6'] })).toBe(1);
    expect(shown({ sprints: [] })).toBeNull();
  });
});

describe('release and feature filters (#744)', () => {
  test('a feature keeps its own tasks', () => {
    expect(shown({ feats: ['f1'] })).toEqual(['a', 'b', 'd']);
    expect(shown({ feats: ['f1'], owners: [''], hide: ['done'] })).toEqual([]);
  });
  test('a release keeps its features\' tasks, but not one that says no release; none finds the rest', () => {
    const s = S(); s.releases = [{ id: 'r', name: 'R1', target: '', status: 'planned', notes: '' }];
    s.items.find(i => i.id === 'f1')!.rel = 'r'; s.items.find(i => i.id === 'b')!.rel = '-';
    const of = (rels: string[]) => { const C = recalc(s, { sel: null, selRel: null, focus: null, view: 'map', relHide: null, relPage: null, flt: { hide: [], compact: true, rels }, who: null }).C; return C.order.filter(t => C.fs!.has(t.id)).map(t => t.id) };
    expect(of(['r'])).toEqual(['a', 'd']);
    expect(of([''])).toEqual(['b', 'c']);
    expect(of(['r', ''])).toEqual(['a', 'b', 'd', 'c']);
  });
  test('each counts as one part of the filter', () => { expect(fltN({ hide: [], compact: true, rels: ['r', ''], feats: ['f1'] })).toBe(2) });
});

describe('via pairs', () => {
  const via = (succ: Record<string, string[]>, hidden: string) => viaPairs(succ, Object.keys(succ), id => !hidden.split(' ').includes(id));
  test('A → B → C with B hidden: A to C via B', () => {
    expect(via({ A: ['B'], B: ['C'], C: [] }, 'B')).toEqual([{ a: 'A', b: 'C', via: ['B'] }]);
  });
  test('a chain of two hidden items, in the order they are reached', () => {
    expect(via({ A: ['B1'], B1: ['B2'], B2: ['C'], C: [] }, 'B1 B2')).toEqual([{ a: 'A', b: 'C', via: ['B1', 'B2'] }]);
  });
  test('a hidden item fanning out gives one pair per shown item it reaches', () => {
    expect(via({ A: ['B'], B: ['C', 'D'], C: [], D: [] }, 'B')).toEqual([{ a: 'A', b: 'C', via: ['B'] }, { a: 'A', b: 'D', via: ['B'] }]);
  });
  test('paths meeting again make one pair listing every hidden item between', () => {
    expect(via({ A: ['B1', 'B2'], B1: ['C'], B2: ['C'], C: [] }, 'B1 B2')).toEqual([{ a: 'A', b: 'C', via: ['B1', 'B2'] }]);
  });
  test('a shown item ends the chain, and hidden items off the path are left out', () => {
    expect(via({ A: ['B'], B: ['C', 'X'], C: ['D'], D: ['E'], E: [], X: [] }, 'B D X')).toEqual([{ a: 'A', b: 'C', via: ['B'] }, { a: 'C', b: 'E', via: ['D'] }]);
  });
  test('a pair also linked directly gets none', () => {
    expect(via({ A: ['B', 'C'], B: ['C'], C: [] }, 'B')).toEqual([]);
  });
});

test('a hidden item says why: its sprint only where the Sprint filter hides it (#616)', () => {
  const flt: Flt = { hide: ['done'], compact: true, sprints: ['Sprint 5'], owners: ['Jo'] }, C = calc(flt), why = (id: string) => whyHidden(C, { flt }, C.map[id]!).word;
  expect(['a', 'b', 'c', 'd', 'f2'].map(why)).toEqual(['Alex Kim', 'Sprint 6', 'no sprint', 'done', 'feature']);
  // Alex's own task, hidden by the Label filter: the owner isn't why.
  expect(whyHidden(C, { flt: { ...flt, owners: ['alex kim'], labels: ['api'] } }, C.map.a!).word).toBe('');
});
