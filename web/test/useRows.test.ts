// The rows of a long list the page scrolls that are drawn (decision 286), and the Grid's rows that hold its column widths.
// What needs a laid-out page (scrolling, drags, the clipboard) was checked in a browser, in the PR.
import { describe, expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { norm } from '../src/model/core';
import { rowLook, widest } from '../src/model/gridText';
import { tabStops, withPins } from '../src/ui/useRows';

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
