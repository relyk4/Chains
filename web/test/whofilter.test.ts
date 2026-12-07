// The owner, team and My work filters (#333): which tasks the map, Grid and Gantt show (model/compute.ts fltSet).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { recalc } from '../src/model/compute';
import type { Flt, Who } from '../src/model/types';

const S = () => norm({
  title: 'P', items: [
    { id: 'o', type: 'obj', name: 'Objective' },
    { id: 'f', type: 'feat', name: 'Feature', parent: 'o' },
    { id: 'a', type: 'task', name: 'Alex first', parent: 'f', owner: 'Alex Kim' },
    { id: 'b', type: 'task', name: 'Sam after Alex', parent: 'f', owner: 'Sam Lee', deps: [{ id: 'a', type: 'FS', lag: 0 }] },
    { id: 'c', type: 'task', name: 'Nobody', parent: 'f' },
    { id: 'd', type: 'task', name: 'Pat', parent: 'f', owner: 'pat@corp.example' },
  ],
})!;
const WHO: Who = {
  people: [{ id: 1, name: 'Alex Kim', login: 'alex', team_id: 7 }, { id: 2, name: 'Sam Lee', login: 'sam', team_id: 8 }, { id: 3, name: 'Pat Ng', login: 'pat@corp.example', team_id: 7 }],
  me: { id: 2, name: 'Sam Lee', login: 'sam', team_id: 8 },
};
const shown = (flt: Partial<Flt>, who: Who | null = WHO) => {
  const { C } = recalc(S(), { sel: null, selRel: null, focus: null, view: 'map', relHide: null, relPage: null, flt: { hide: [], compact: true, ...flt }, who });
  return C.fs ? C.order.filter(t => C.fs!.has(t.id)).map(t => t.id) : null;
};

describe('owner and team filters', () => {
  test('owners keep their tasks, trimmed and in any case; the empty owner is the tasks with none', () => {
    expect(shown({ owners: ['Alex Kim', ''] })).toEqual(['a', 'c']);
    expect(shown({ owners: [' alex kim'] })).toEqual(['a']);
  });
  test('teams keep the tasks whose owner is in them, matched by name or sign-in id', () => {
    expect(shown({ teams: [7] })).toEqual(['a', 'd']);
  });
  test('without People & teams the team filter is off', () => {
    expect(shown({ teams: [7] }, null)).toBeNull();
  });
  test('filters combine with the status filter', () => {
    expect(shown({ teams: [7], hide: ['ready'] })).toEqual([]);
  });
});

describe('My work', () => {
  test('the signed-in person\'s tasks and what they wait on', () => {
    expect(shown({ mine: true })).toEqual(['a', 'b']);
  });
  test('without a sign-in, the owner picked, in any case', () => {
    expect(shown({ mine: 'alex kim' }, null)).toEqual(['a']);
  });
  test('a signed-in My work saved earlier is off without a sign-in', () => {
    expect(shown({ mine: true }, null)).toBeNull();
  });
});
