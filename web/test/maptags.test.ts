// Link tags on the map (#319): where tagAt() puts a tag, the grid that finds nearby tags, and how long the map's
// routing and tag placement take on a large plan.
import { afterAll, describe, expect, test } from 'bun:test';
import { norm, sample } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { tagAt, type Pt } from '../src/model/links';
import { PtGrid } from '../src/model/ptgrid';
import type { Plan, ViewCtx } from '../src/model/types';
import { cpu } from './cpu';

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
// they are set before those modules load, hence the import below rather than a static one. It stands outside the tests,
// so loading the page's modules, slow on a busy machine, takes none of their time.
const G = globalThis as Record<string, unknown>, stubs = ['localStorage', 'innerWidth', 'innerHeight', 'document', 'addEventListener', 'location', 'history'].filter(k => !(k in G));
const mem = new Map<string, string>();
Object.assign(G, Object.fromEntries(Object.entries({
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) },
  innerWidth: 1400, innerHeight: 900, addEventListener() {},
  location: { hash: '' }, history: { state: null },
  document: { documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' } }, querySelector: () => null, addEventListener() {}, getElementById: () => null },
}).filter(([k]) => stubs.includes(k))));
afterAll(() => { for (const k of stubs) delete G[k] });
const { mapDraw, mapPre, mapRoutes, mapStage } = await import('../src/surfaces/mapLayout');

/** The sample plan copied k times over: about k × 43 items in the same steps. Every id is fixed (copy and place), so
 * the plan, and the map drawn from it, is the same on every run. */
function synth(k: number): Plan {
  const base = sample(), ids = [...base.items.map(i => i.id), ...base.releases.map(r => r.id)], items = [];
  const fix = (s: string, c: number) => { ids.forEach((id, n) => { s = s.split(`"${id}"`).join(`"c${c}i${n}"`) }); return s };
  for (let c = 0; c < k; c++) items.push(...JSON.parse(fix(JSON.stringify(base.items), c)));
  return norm({ ...base, items, releases: JSON.parse(fix(JSON.stringify(base.releases), 0)) })!;
}
const V0 = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, prioRows: false, linesOn: true, tagsOn: true, mapZ: 1 };
const SZ = { gnW: null, lbW: null, stDef: null, tlH: null, stLive: null, pnW: { drw: null, hpw: null, bkw: null } };
function stage(S: Plan) {
  const { C } = recalc(S, { ...V0, view: 'map', relHide: null, relPage: null } satisfies ViewCtx);
  const t = cpu(), st = mapStage(S, C, V0, SZ, 1400, 0, new Map());
  return { C, st, ms: cpu() - t };
}

// Decision 9 freezes the lines' shapes; this pins them and the tags' places, so no change moves either quietly.
test('routes and tag places on a 4× sample stay where they are', () => {
  const { C, st } = stage(synth(4)), round = (n: number) => Math.round(n * 100) / 100;
  const tags = new Map((st.dl.T as { props: { 'data-li': number; style: { left: number; top: number } } }[]).map(e => [e.props['data-li'], e.props.style]));
  const out = st.dl.lines.map(g => {
    const t = tags.get(g.i);
    return `${C.lbl[g.l.id]}>${C.lbl[g.n.id]} ${g.R.p.map(p => p.map(round).join(',')).join(' ')}${t ? ` tag ${round(t.left)},${round(t.top)}` : ''}`;
  });
  expect(out.length).toBeGreaterThan(100);
  expect(out).toMatchSnapshot();
}, 60000);

test('routing and tag placement on 1500 items take seconds, not tens of seconds (#319)', () => {
  // About 1.3 s now; before the grid about 25 s (10 s at 1000 items, 50 s at 2000). The bound leaves room for a busy
  // machine and still fails the old code by a wide margin.
  const S = synth(35), { st, ms } = stage(S);
  expect(S.items.length).toBeGreaterThan(1450);
  expect(st.dl.lines.length).toBeGreaterThan(1200);
  expect(ms).toBeLessThan(8000);
}, 60000);

test('a selection drawn along the routes kept for its key matches a fresh draw (#325)', () => {
  const S = synth(2);
  // A collapsed feature: selecting across it adds the chain's lines into it (#240), which changes the routes' key.
  S.items.find(i => i.type === 'feat' && S.items.some(t => t.parent === i.id && t.deps.length))!.collapsed = true;
  const { C } = recalc(S, { ...V0, view: 'map', relHide: null, relPage: null } satisfies ViewCtx);
  type Drawn = { props: { className: string; d?: string; style?: { left: number; top: number } } };
  const look = (st: ReturnType<typeof mapStage>) => [...(st.dl.E as Drawn[]), ...(st.dl.T as Drawn[])].map(e => `${e.props.className} ${e.props.d ?? ''} ${e.props.style ? `${e.props.style.left},${e.props.style.top}` : ''}`);
  const p0 = mapPre(S, C, V0, SZ, 1400, 0, new Map()), R0 = mapRoutes(p0);
  let kept = 0, moved = 0;
  for (const it of S.items) {
    const v = { ...V0, sel: it.id }, p = mapPre(S, C, v, SZ, 1400, 0, new Map());
    if (p.key !== p0.key) { moved++; continue }
    kept++; expect(look(mapDraw(p, R0))).toEqual(look(mapStage(S, C, v, SZ, 1400, 0, new Map())));
  }
  expect(kept).toBeGreaterThan(40);
  expect(moved).toBeGreaterThan(0);
}, 60000);
