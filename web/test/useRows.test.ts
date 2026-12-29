// The rows of a long list the page scrolls that are drawn (decision 286), and the Grid's rows that hold its column widths.
// What needs a laid-out page (scrolling, drags, the clipboard) was checked in a browser, in the PR.
import { describe, expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { norm } from '../src/model/core';
import { rowLook, widest } from '../src/model/gridText';
import { heldRow, leftAt, openAt, shift, type Drawn, type Page } from '../src/ui/hold';
import { rowAt, tabStops, withPins } from '../src/ui/useRows';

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
describe('where the page is scrolled to', () => {
  // A view is sections of rows under 50px headings. What is drawn: the rows near the window, or all of them.
  type Lists = Record<string, readonly string[]>;
  const TALL = 600, UNDER = 40, ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => p + i);
  const lay = (ls: Lists, tall: (id: string) => number = () => 30) => {
    let y = 100; const rows = new Map<string, Drawn>(), heads = new Map<string, number>(), starts = new Map<string, number>();
    for (const [part, l] of Object.entries(ls)) { heads.set(part, y); y += 50; starts.set(part, y); l.forEach((id, index) => { rows.set(part + id, { id, index, start: y, end: y += tall(id) }) }) }
    return { ls, rows, heads, starts };
  };
  type Laid = ReturnType<typeof lay>;
  const pageAt = (p: Laid, y: number, whole = false, headed = true): Page<string> => ({
    y, heads: headed ? [...p.heads].map(([at, start]) => ({ at, start })) : [],
    lists: Object.entries(p.ls).map(([part, l]) => ({ part, list: l, start: p.starts.get(part)!, rows: l.map(id => p.rows.get(part + id)!).filter(r => whole || r.end > y - 360 && r.start < y + TALL + 360) })),
  });
  const now = (p: Laid) => ({ list: (part: string) => p.ls[part], at: (part: string, id: string) => p.rows.get(part + id), head: (at: string) => p.heads.get(at) });
  const by = (was: Page<string>, p: Laid, free = false) => shift(was, now(p), { under: UNDER, tall: TALL, free });

  const three = { a: ids('a', 100), b: ids('b', 100), c: ids('c', 100) }, one = { g: ids('g', 300) };
  // Each view with the page in the middle of its last list, and the list above the reader that changes.
  for (const [name, ls, first, last, y] of [['one list', one, 'g', 'g', 6000], ['three sections', three, 'a', 'c', 7000]] as const) {
    const was = lay(ls), page = pageAt(was, y), L = (ls as Lists)[first]!, change = (l: readonly string[]) => ({ ...ls, [first]: l }), wide = (id: string) => id.length % 2 ? 45 : 60;
    // Where the first row in sight is after it, against where it was.
    const moved = (p: Laid) => { const r = page.lists.find(l => l.part === last)!.rows.find(r => r.end > y + UNDER)!; return p.rows.get(last + r.id)!.start - r.start };
    const cases: [string, Laid, boolean, number][] = [
      ['nothing changed', lay(ls), false, 0],
      ['rows added above', lay(change(['new', 'new2', ...L])), false, 60],
      ['rows gone above', lay(change(L.slice(3))), false, -90],
      ['a height learned above', lay(ls, id => id === first + '3' ? 75 : 30), false, 45],
      ['a new window width, every height another', lay(ls, wide), false, moved(lay(ls, wide))],
      ['after a jump, or in a drag: rows added', lay(change(['new', ...L])), true, 0],
      ['after a jump, or in a drag: a height learned', lay(ls, id => id === first + '3' ? 75 : 30), true, 45],
    ];
    for (const [what, p, free, want] of cases) test(`${name}: ${what}`, () => expect(by(page, p, free)).toBe(want));
    test(`${name}: made up for once, however many draws it takes`, () => {
      const p = lay(ls, wide), d = by(page, p); expect(d).not.toBe(0); expect(by(pageAt(p, y + d), p)).toBe(0);
    });
    test(`${name}: growing past what is drawn whole, and back`, () => {
      const more = lay(change([...ids('new', 25), ...L]));
      expect(by(pageAt(was, y, true), more)).toBe(750); expect(by(pageAt(more, y + 750), was)).toBe(-750);
    });
    test(`${name}: opens at its top, then where it was left, whatever came above`, () => {
      const p = lay(change(['new', ...L]), wide), left = leftAt(page, TALL)!, to = openAt(left, now(p).at);
      expect(openAt(undefined, now(p).at)).toBe(0); expect(leftAt(pageAt(was, 0), TALL)).toBeUndefined();
      expect(p.rows.get(left.part + left.id)!.start - to).toBe(was.rows.get(left.part + left.id)!.start - y);
      expect(openAt({ ...left, id: 'gone' }, now(p).at)).toBe(y);
    });
    test(`${name}: a page at its top stays there`, () => expect(by(pageAt(was, 0), lay(change(['new', ...L])))).toBe(0));
  }
  test('one list: new first rows show, and a sort holds nothing', () => {
    expect(by(pageAt(lay(one), 20, false, false), lay({ g: ['new', ...one.g] }))).toBe(0);
    expect(by(pageAt(lay(one), 6000, false, false), lay({ g: [...one.g].reverse() }))).toBe(0);
  });
  test('three sections: the last one\'s heading stays when it is unfolded, and folded again', () => {
    const shut = { ...three, c: [] }, y = lay(shut).heads.get('c')! - 500;
    expect(by(pageAt(lay(shut), y), lay(three))).toBe(0); expect(by(pageAt(lay(three), y), lay(shut))).toBe(0);
  });
  test('three sections: the heading stays when its section is unfolded or folded, or its rows change', () => {
    const shut = { a: three.a, b: [], c: three.c }, y = lay(shut).heads.get('b')! - UNDER - 5;
    expect(by(pageAt(lay(shut), y), lay(three))).toBe(0);
    expect(by(pageAt(lay(three), y), lay(shut))).toBe(0);
    // Added to the section above: the heading in sight stays.
    expect(by(pageAt(lay(shut), y), lay({ ...shut, a: ['new', ...shut.a] }))).toBe(30);
    // Folded from its middle, with a row gone from the section above.
    expect(by(pageAt(lay(three), 5000), lay({ a: three.a.slice(1), b: [], c: three.c }))).toBe(-30);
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
