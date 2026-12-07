// Link tags on the map (#319): where tagAt() puts a tag, the grid that finds nearby tags, and how long the map's
// routing and tag placement take on a large plan.
import { afterAll, describe, expect, test } from 'bun:test';
import { norm, sample } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { tagAt, type Pt } from '../src/model/links';
import { PtGrid } from '../src/model/ptgrid';
import type { Plan, ViewCtx } from '../src/model/types';

describe('tagAt', () => {
  const free = () => true;
  test('a long level piece takes its middle, or the first clear place along it', () => {
    const p: Pt[] = [[0, 21], [200, 21]];
    expect(tagAt(p, 30, 42, ['task'], free, () => 0)).toEqual([100, 21]);
    // The middle is covered: 0.3 of the way between the ends' margins (24 to 176) is clear.
    expect(tagAt(p, 30, 42, ['task'], free, x => x === 100 ? 1 : 0)).toEqual([69.6, 21]);
  });
  test('an upright piece takes a row centre clear of bars, nearest its middle', () => {
    const p: Pt[] = [[50, 0], [50, 168]], kinds = ['task', 'task', 'task', 'task'];
    // Rows 1 (63) and 2 (105) are as near the middle (84); row 1's bar is under the line, so row 2 wins.
    expect(tagAt(p, 30, 42, kinds, r => r !== 1, () => 0)).toEqual([50, 105]);
    // Its one row's centre (63) is covered by another tag: it slides 2px at a time, up first, to the nearest clear place.
    expect(tagAt([[50, 40], [50, 90]], 30, 42, kinds, free, (_, y) => Math.abs(y - 63) < 5 ? 1 : 0)).toEqual([50, 57]);
  });
});

test('PtGrid.near finds every point in reach, in the order added', () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g = new PtGrid(64, 21), pts: Pt[] = [];
  for (let i = 0; i < 2000; i++) { const p: Pt = [rnd() * 3000 - 100, rnd() * 8000 - 50]; pts.push(p); g.add(...p) }
  for (let q = 0; q < 300; q++) {
    const x = rnd() * 3000, y = rnd() * 8000, rx = 10 + rnd() * 80, ry = 5 + rnd() * 30, got = g.near(x, y, rx, ry);
    const want = pts.flatMap((p, i) => Math.abs(p[0] - x) < rx && Math.abs(p[1] - y) < ry ? [i] : []);
    expect(got.filter(i => want.includes(i))).toEqual(want);
    expect(got).toEqual([...got].sort((a, b) => a - b));
  }
});

// mapLayout reads the window's size and storage through the page's state modules, so a few globals stand in for them;
// they are set before those modules load, hence the import below rather than a static one.
const G = globalThis as Record<string, unknown>, stubs = ['localStorage', 'innerWidth', 'innerHeight', 'document', 'addEventListener'].filter(k => !(k in G));
const mem = new Map<string, string>();
Object.assign(G, Object.fromEntries(Object.entries({
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) },
  innerWidth: 1400, innerHeight: 900, addEventListener() {},
  document: { documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } }, querySelector: () => null, addEventListener() {}, getElementById: () => null },
}).filter(([k]) => stubs.includes(k))));
afterAll(() => { for (const k of stubs) delete G[k] });

/** The sample plan copied k times over, each copy with its own ids: about k × 43 items in the same steps. */
function synth(k: number): Plan {
  const base = sample(), ids = base.items.map(i => i.id), items = [];
  for (let c = 0; c < k; c++) {
    let s = JSON.stringify(base.items);
    for (const id of ids) s = s.split(`"${id}"`).join(`"${c ? id.slice(0, 50) + 'c' + c : id}"`);
    items.push(...JSON.parse(s));
  }
  return norm({ ...base, items })!;
}

test('routing and tag placement on 1000 items stay well under the seconds they took (#319)', async () => {
  const { mapStage } = await import('../src/surfaces/mapLayout');
  const S = synth(23), v = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, prioRows: false, linesOn: true, tagsOn: true, mapZ: 1 };
  const { C } = recalc(S, { ...v, view: 'map', relHide: null, relPage: null } satisfies ViewCtx);
  const sz = { gnW: null, lbW: null, stDef: null, tlH: null, stLive: null, pnW: { drw: null, hpw: null } };
  const t = performance.now(), st = mapStage(S, C, v, sz, 1400, 0, new Map()), ms = performance.now() - t;
  expect(S.items.length).toBeGreaterThan(950);
  expect(st.dl.lines.length).toBeGreaterThan(800);
  // Before the grid it took 4.7 s to 10 s here; now about 0.3 s.
  expect(ms).toBeLessThan(3000);
});
