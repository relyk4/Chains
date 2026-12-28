// The rows of a long list the page scrolls that are drawn (decision 286), and the Grid's rows that hold its column widths.
// What needs a laid-out page (scrolling, drags, the clipboard) was checked in a browser, in the PR.
import { describe, expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { norm } from '../src/model/core';
import { rowLook, widest } from '../src/model/gridText';
import { heldRow, holdBy, rowAt, tabStops, withPins, type Drawn } from '../src/ui/useRows';

describe('the rows drawn', () => {
  test('the ones near the window and the pinned ones, once each and in order', () => {
    const got = withPins({ startIndex: 100, endIndex: 110, count: 1000 }, [500, -1, 105, 3, 1000]);
    expect(got).toEqual([3, ...Array.from({ length: 35 }, (_, i) => 88 + i), 500]);
  });
  test('no further than the list\'s ends', () => {
    expect(withPins({ startIndex: 0, endIndex: 4, count: 6 }, [])).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
test('Tab finds the rows it would stop at next, however far away', () => {
  const stop = (i: number) => i % 100 === 7;
  expect(tabStops(1000, stop, 307)).toEqual([7, 907, 207, 407]);
  expect(tabStops(1000, stop, -1)).toEqual([7, 907]);
  expect(tabStops(1000, stop, 7)).toEqual([7, 907, -1, 107]);
  expect(tabStops(3, () => false, 1)).toEqual([-1, -1, -1, -1]);
});

describe('the row held still when the list changes', () => {
  // Rows of 30px from page offset 100; those from 20 on are drawn, and row 0, pinned. The window starts within row 22.
  const row = (i: number): Drawn => ({ id: 'r' + i, index: i, start: 100 + i * 30, end: 130 + i * 30 }), drawn = [row(0), ...Array.from({ length: 20 }, (_, k) => row(20 + k)), row(90)], from = 100 + 22 * 30 + 10;
  const held = (ids: string[]) => { const m = new Map(ids.map((id, i) => [id, i])); return heldRow(drawn, from, id => m.get(id))?.id }, all = Array.from({ length: 100 }, (_, i) => 'r' + i);
  test('the first in sight, with rows added or gone above', () => {
    expect(held(['new', 'new2', ...all])).toBe('r22');
    expect(held(all.filter(x => x !== 'r3' && x !== 'r21'))).toBe('r22');
  });
  test('the next one still there when that is gone, or has been moved away', () => {
    expect(held(all.filter(x => x !== 'r22' && x !== 'r23'))).toBe('r24');
    expect(held(['r22', ...all.filter(x => x !== 'r22')])).toBe('r23');
    expect(held(['r39'])).toBe('r39');
  });
  test('none once the rows in sight are gone, though a pinned one is left, or the list is sorted', () => {
    expect(held(['r0', 'r90'])).toBeUndefined();
    expect(held([...all].reverse())).toBeUndefined();
  });
  test('none while the list starts in sight', () => expect(heldRow([row(0), row(1)], 50, () => 5)).toBeUndefined());
});
describe('how far to scroll so that what is in sight stays put', () => {
  // Rows of 30px from page offset 100, rows 20 to 39 drawn; the window starts within row 22.
  const rows = Array.from({ length: 20 }, (_, k): Drawn => ({ id: 'r' + (20 + k), index: 20 + k, start: 700 + k * 30, end: 730 + k * 30 })), was = { rows, end: 3100 }, from = 770;
  const laid = (ids: string[], tall: (id: string) => number) => { const m = new Map<string, { index: number; start: number }>(); let y = 100; ids.forEach((id, index) => { m.set(id, { index, start: y }); y += tall(id) }); return [(id: string) => m.get(id), y] as const }, all = Array.from({ length: 100 }, (_, i) => 'r' + i);
  test('by the rows added above', () => expect(holdBy(was, from, ...laid(['a', 'b', ...all], () => 30))).toBe(60));
  test('by what rows above turn out taller, with none added', () => expect(holdBy(was, from, ...laid(all, id => id === 'r3' || id === 'r21' ? 50 : 30))).toBe(40));
  test('not by rows that grow in sight or below', () => expect(holdBy(was, from, ...laid(all, id => +id.slice(1) > 21 ? 50 : 30))).toBe(0));
  test('by all that a list wholly above the window grew', () => {
    expect(holdBy(was, 5000, ...laid(['a', ...all], () => 30))).toBe(30);
    expect(holdBy(was, 5000, ...laid([], () => 30))).toBe(-3000);
  });
});
test('the row under a height, drawn or not', () => {
  const rows = [{ start: 100 }, { start: 130 }, { start: 190 }];
  expect([99, 100, 189, 5000].map(y => rowAt(rows, y))).toEqual([-1, 0, 1, 2]);
});

describe('the rows that hold the Grid\'s column widths', () => {
  const S = norm({ title: 'P', items: [{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' },
    { id: 'a', type: 'task', parent: 'f', name: 'A', owner: 'iiiiiiiiiiiiiiiiiiiiiiii', labels: ['one long label', 'another long label', 'third'] }, { id: 'b', type: 'task', parent: 'f', name: 'B', owner: 'WWWWWWWWWWWWWWWWWW' },
    { id: 'c', type: 'task', parent: 'f', name: 'C', owner: 'Al', notes: 'one\ntwo\nthree' }] })!, C = compute(S), items = S.items;
  const px = (t: string) => [...t].reduce((n, c) => n + (c === 'i' ? 4 : 11), 0), of = (cols: Parameters<typeof widest>[3]) => widest(S, C, items, cols, px, () => []);
  test('the widest as drawn, not the longest', () => expect(of([{ k: 'owner', l: 'Owner', w: 130 }])).toEqual(['b']));
  test('none for a column of its own width, or one whose cells all fit its least', () => {
    expect(of([{ k: 'owner', l: 'Owner', w: 130, cw: 90 }])).toEqual([]);
    expect(of([{ k: 'owner', l: 'Owner', w: 400 }])).toEqual([]);
  });
  test('rows are told apart by the lines they take', () => {
    const cols = [{ k: 'labels', l: 'Labels', w: 160 }, { k: 'notes', l: 'Notes', w: 280 }], look = (id: string, wrap: boolean) => rowLook(items.find(i => i.id === id)!, cols, wrap);
    expect([look('a', false), look('b', false), look('c', false), look('c', true)]).toEqual(['L3', 'L1', 'L1', 'N3']);
  });
});
