// Placing a milestone or external among rows (#175): the rows it can sit among, where it sits, and the insert text
// ("between 1.1 and 1.2") the editor shows (model/items.ts).
import { describe, expect, test } from 'bun:test';
import { norm, sample } from '../src/model/core';
import { recalc, ROOT } from '../src/model/compute';
import { markAt, markRows, spotPh, stepPin, stepPins } from '../src/model/items';
import type { Plan, ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null };
const S: Plan = norm({ title: 'P', items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
  { id: 'a', type: 'task', name: 'A', parent: 'f' }, { id: 'm', type: 'ms', name: 'M', parent: 'f', after: 'a' }, { id: 'b', type: 'task', name: 'B', parent: 'f' },
  { id: 'x', type: 'ext', name: 'X' }, { id: 'y', type: 'ext', name: 'Y' },
] })!;
const C = recalc(S, V).C, ids = (r: { id: string }[]) => r.map(n => n.id);

describe('markRows and markAt', () => {
  test('a placed milestone sits in its feature\'s rows at its index; markRows leaves it out', () => {
    expect(markAt(C, 'm')).toEqual({ g: 'f', k: 1 });
    expect(ids(markRows(C, 'm', 'f'))).toEqual(['a', 'b']);
  });
  test('an unplaced external is in its top section (null) among the others there', () => {
    expect(markAt(C, 'y')).toEqual({ g: null, k: 1 });
    expect(ids(markRows(C, 'y', null))).toEqual(['x']);
  });
  test('another group\'s rows are offered without the item itself', () => {
    expect(ids(markRows(C, 'x', ROOT))).toEqual(['o']);
  });
});

describe('spotPh', () => {
  const R = markRows(C, 'm', 'f'), lbl = (id: string) => C.lbl[id];
  test('between two rows names both by their codes', () => {
    expect(spotPh(C, R, 1, false, 'F')).toBe(`between ${lbl('a')} and ${lbl('b')}`);
  });
  test('in a group the ends say first and last in it; an empty group says in it', () => {
    expect(spotPh(C, R, 0, false, '1.1')).toBe('first in 1.1');
    expect(spotPh(C, R, 2, false, '1.1')).toBe('last in 1.1');
    expect(spotPh(C, [], 0, false, '1.1')).toBe('in 1.1');
  });
  test('between objectives the ends say before and after the row next to it', () => {
    const O = [C.map.o!];
    expect(spotPh(C, O, 0, true, '')).toBe(`before ${lbl('o')}`);
    expect(spotPh(C, O, 1, true, '')).toBe(`after ${lbl('o')}`);
    expect(spotPh(C, [], 0, true, '')).toBe('between objectives');
  });
});

// A typed step (#506): below the earliest its links allow snaps there, at it unpins, after it pins.
describe('stepPin and stepPins', () => {
  const P = norm({ title: 'P', items: [
    { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    { id: 'a', type: 'task', name: 'A', parent: 'f' }, { id: 'b', type: 'task', name: 'B', parent: 'f', deps: [{ id: 'a', type: 'FS' }] },
    { id: 'm', type: 'ms', name: 'M', deps: [{ id: 'b', type: 'FS' }] }, { id: 'x', type: 'ext', name: 'X', xref: { plan: 'q', item: 'z' } },
  ] })!, D = recalc(P, V).C;
  test('below the minimum snaps to it, unpinned', () => expect(stepPin(D, 'b', 1)).toEqual({ at: 2, pin: null, snap: true }));
  test('at the minimum is auto', () => expect(stepPin(D, 'b', 2)).toEqual({ at: 2, pin: null, snap: false }));
  test('after the minimum pins', () => expect(stepPin(D, 'b', 5)).toEqual({ at: 5, pin: 5, snap: false }));
  test('several items each snap to their own minimum; features and followed items are left out', () => {
    const r = stepPins(P, D, ['a', 'b', 'm', 'f', 'x'], 1);
    expect([...r.keys()]).toEqual(['a', 'b', 'm']);
    expect([r.get('a')!.pin, r.get('b')!.snap, r.get('m')!.at]).toEqual([null, true, 2]);
  });
  // #592: the sample's 1.1.1, 1.1.2, 1.1.3, 1.2.1 and 1.2.2 typed to step 6 together.
  test('several items are measured against where the others land: one that waits on a moved one snaps after it', () => {
    const Q = sample(), E = recalc(Q, V).C, of = (c: string) => Object.keys(E.code).find(id => E.code[id] === c)!;
    const r = stepPins(Q, E, ['1.1.1', '1.1.2', '1.1.3', '1.2.1', '1.2.2'].map(of), 6);
    expect([...r.values()].map(p => [p.at, p.pin, p.snap])).toEqual([[6, 6, false], [7, null, true], [7, null, true], [6, 6, false], [8, null, true]]);
  });
});
