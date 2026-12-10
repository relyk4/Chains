// The High-level roadmap (#397): norm() on the plan's optional `roadmap`, a linked bar's date roll-up and status, an
// entry whose item is deleted, and roadmap-only entries staying out of the plan's computation.
import { describe, expect, test } from 'bun:test';
import { dn, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { rmLayout, RMS, rollup, showEntry, showRoadmap, type RmShown, type RmShownAll } from '../src/model/roadmapView';
import type { Plan } from '../src/model/types';

const items = [{ id: 'o1', type: 'obj', name: 'Ingest' }, { id: 'f1', type: 'feat', parent: 'o1', name: 'Connectors' },
  { id: 't1', type: 'task', parent: 'f1', name: 'A', startBy: '2030-01-06', due: '2030-01-20' },
  { id: 't2', type: 'task', parent: 'f1', name: 'B', startBy: '2030-02-03', due: '2030-02-28', deps: [{ id: 't1' }] },
  { id: 'f2', type: 'feat', parent: 'o1', name: 'Reports' }, { id: 't3', type: 'task', parent: 'f2', name: 'C', due: '2030-03-15' },
  { id: 'm1', type: 'ms', name: 'Live', due: '2030-03-31' }];
const lane = { id: 'l1', name: 'Customers', color: '#0588f0' };
const plan = (rm: unknown, cal = '2030-01-01') => norm({ items, cal: { asof: cal }, roadmap: rm })!;

describe('norm() roadmap', () => {
  test('a plan without a roadmap gains no field, so old plans load unchanged', () => {
    expect('roadmap' in norm({ items })!).toBe(false);
    expect('roadmap' in norm({ items, roadmap: 'x' })!).toBe(false);
    expect('roadmap' in norm({ items, roadmap: [] })!).toBe(false);
  });

  test('a whole roadmap comes through as it is', () => {
    const rm = { lanes: [lane, { id: 'l2', name: 'Ops', color: '#0d9b8a' }], rag: 'amber',
      entries: [{ id: 'e1', lane: 'l1', kind: 'bar', label: '', start: '2030-01-06', end: '2030-02-28', links: ['f1', 'f2'], color: '#654dc4', was: 'Connectors' },
        { id: 'e2', lane: 'l2', kind: 'ext', label: 'Vendor', start: '2030-02-01', end: '', team: 'Acme', ref: 'AC-1', xs: 'committed', rag: 'red' },
        { id: 'e3', lane: 'l2', kind: 'dec', label: 'Pick a tool', start: '2030-03-01', end: '', dec: 'decided', from: 'Board' }] };
    expect(plan(rm).roadmap).toEqual(rm as never);
  });

  test('bad values fall back: ids renamed with their links, unknown lanes go to the first, swapped and bad dates, colours, kinds', () => {
    const r = plan({ rag: 'blue',
      lanes: [{ id: 'l 1', name: 7 }, { id: 'l 1', name: 'dup' }, { name: 'no id' }],
      entries: [{ id: 'e1', lane: 'gone', kind: 'bar', label: 'X', start: '2030-03-01', end: '2030-01-01', color: 'red', links: ['f1', 'f1', 'zz', 5] },
        { id: 'e2', lane: 'l 1', kind: 'boat' }, { id: 'e1', lane: 'l 1', kind: 'ms' }, { id: 'e4', lane: 'l 1', kind: 'ms', start: '1/2/2030', end: '2030-02-01' }] }).roadmap!;
    expect('rag' in r).toBe(false);
    expect(r.lanes).toHaveLength(1);
    const L = r.lanes[0]!;
    expect(L.id).toMatch(/^[\w-]{1,64}$/); expect(L.name).toBe(''); expect(L.color).toBe('#0588f0');
    // A dangling link ('zz') is kept so the entry can say its item is gone; one that isn't text is dropped.
    expect(r.entries).toEqual([{ id: 'e1', lane: L.id, kind: 'bar', label: 'X', start: '2030-01-01', end: '2030-03-01', links: ['f1', 'zz'], color: L.color },
      { id: 'e4', lane: L.id, kind: 'ms', label: '', start: '', end: '' }]);
  });

  test('the view (scale, range, folds) is its own view field; a range over ten years or backwards is dropped', () => {
    const v = (rmView: unknown) => norm({ items, rmView })!.rmView;
    expect('rmView' in norm({ items })!).toBe(false);
    expect(v({ zoom: 'quarter', range: { from: '2030-01-01', to: '2039-12-31' }, folded: ['l1', 'l1', 7] })).toEqual({ zoom: 'quarter', range: { from: '2030-01-01', to: '2039-12-31' }, folded: ['l1'] });
    expect(v({ zoom: 'decade', range: { from: '2030-01-01', to: '2041-01-01' } })).toEqual({ zoom: 'month', range: null });
    expect(v({ range: { from: '2030-05-01', to: '2030-01-01' } })!.range).toBeNull();
  });

  test('entries need a lane; a marker links one item', () => {
    expect(plan({ lanes: [], entries: [{ id: 'e1', lane: 'l1', kind: 'bar' }] }).roadmap!.entries).toEqual([]);
    expect(plan({ lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'ms', links: ['m1', 't1'] }] }).roadmap!.entries[0]!.links).toEqual(['m1']);
  });
});

describe('linked entries', () => {
  const rm = { lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'bar', label: '', start: '2029-01-01', end: '2029-02-01', links: ['f1', 'f2'] },
    { id: 'e2', lane: 'l1', kind: 'ms', label: 'Go live', start: '', end: '', links: ['m1'] }] };

  test('a bar spans the first to the last date of the work under its features', () => {
    const S = plan(rm), C = planCalc(S);
    expect(rollup(C, ['f1'])).toEqual([dn('2030-01-06')!, dn('2030-02-28')!]);
    expect(rollup(C, ['f1', 'f2'])).toEqual([dn('2030-01-06')!, dn('2030-03-15')!]);
    expect(rollup(C, ['o1'])).toEqual(rollup(C, ['f1', 'f2']));
    expect(rollup(C, ['nope'])).toBeNull();
    const e = showEntry(S, C, S.roadmap!.entries[0]!, lane.color, true);
    expect([e.a, e.b, e.label, e.gone]).toEqual([dn('2030-01-06'), dn('2030-03-15'), 'Connectors + 1 more', false]);
  });

  test('it follows the plan: dates, name and a label override', () => {
    const S = plan(rm); S.items.find(i => i.id === 't3')!.due = '2030-04-30'; S.items.find(i => i.id === 'm1')!.name = 'Launch';
    const C = planCalc(S), [b, m] = S.roadmap!.entries.map(e => showEntry(S, C, e, lane.color, true));
    expect(b!.b).toBe(dn('2030-04-30')); expect(m!.label).toBe('Go live'); expect(m!.a).toBe(dn('2030-03-31'));
  });

  test('its RAG comes from the plan: blocked or late work is red, unless set by hand', () => {
    const S = plan(rm, '2030-03-01'), C = planCalc(S);
    expect(showEntry(S, C, S.roadmap!.entries[0]!, lane.color, true)).toMatchObject({ rag: 'red', auto: true });
    S.roadmap!.entries[0]!.rag = 'green';
    expect(showEntry(S, C, S.roadmap!.entries[0]!, lane.color, true)).toMatchObject({ rag: 'green', auto: false });
    const done = plan(rm); for (const i of done.items) if (i.type === 'task') i.status = 'done';
    expect(showEntry(done, planCalc(done), done.roadmap!.entries[0]!, lane.color, true).rag).toBe('green');
  });

  test('when its items are deleted it stays, at its last dates, saying so', () => {
    const S = norm({ items: items.filter(i => !['f1', 'f2', 't1', 't2', 't3'].includes(i.id)), roadmap: { ...rm, entries: [{ ...rm.entries[0], was: 'Connectors' }] } })!;
    const e = showEntry(S, planCalc(S), S.roadmap!.entries[0]!, lane.color, true);
    expect([e.gone, e.label, e.a, e.b, e.open]).toEqual([true, 'Connectors', dn('2029-01-01'), dn('2029-02-01'), []]);
  });

  test('the overall RAG is the worst of the entries in range, unless set', () => {
    const S = plan({ ...rm, entries: [...rm.entries, { id: 'e3', lane: 'l1', kind: 'bar', label: 'Train', start: '2030-01-01', end: '2030-01-31', rag: 'amber' }] }), C = planCalc(S);
    expect(showRoadmap(S, C, S.roadmap!, C.T, { dec: true }).rag).toBe('amber');
    expect(showRoadmap(S, C, { ...S.roadmap!, rag: 'green' }, C.T, { dec: true })).toMatchObject({ rag: 'green', auto: false });
  });
});

describe('decisions the Decision log hides', () => {
  const S = norm({ items, decisions: [{ id: 'd1', title: 'Secret vendor', date: '2030-02-01', status: 'proposed', items: [] }],
    roadmap: { lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'dec', label: '', start: '2030-02-01', links: ['d1'], was: 'Secret vendor' }] } })!;
  test('show a plain Decision with no title or state while the log is hidden from you', () => {
    const C = planCalc(S), e = S.roadmap!.entries[0]!;
    expect(showEntry(S, C, e, lane.color, true)).toMatchObject({ label: 'Secret vendor', state: 'open' });
    const hid = showEntry(S, C, e, lane.color, false);
    expect([hid.label, hid.sub, hid.state, hid.open]).toEqual(['Decision', '', '', []]);
    expect(JSON.stringify(hid)).not.toContain('Secret');
  });
  test('are left out of a saved report while hidden', () => {
    const C = planCalc(S);
    expect(showRoadmap(S, C, S.roadmap!, C.T, { dec: false, drop: true }).lanes[0]!.entries).toEqual([]);
    expect(JSON.stringify(showRoadmap(S, C, S.roadmap!, C.T, { dec: false }))).not.toContain('Secret');
  });
});

describe('roadmap-only entries stay out of the plan', () => {
  test('compute() gives the same results with or without them', () => {
    const own = { lanes: [lane], entries: [{ id: 'x1', lane: 'l1', kind: 'bar', label: 'Workshops', start: '2030-01-01', end: '2030-09-01' },
      { id: 'x2', lane: 'l1', kind: 'ms', label: 'Kick-off', start: '2030-01-02' }, { id: 'x3', lane: 'l1', kind: 'ext', label: 'Vendor', start: '2030-02-02', xs: 'blocked' }] };
    const a = norm({ items, cal: { asof: '2030-02-10' } })!, b = plan(own, '2030-02-10');
    const pick = (S: Plan) => { const C = planCalc(S); return { order: C.order.map(n => n.id), mss: C.mss.map(n => n.id), exts: C.exts.map(n => n.id), step: C.step, df: C.df, rel: C.rel.length, N: C.N, map: Object.keys(C.map) } };
    expect(pick(b)).toEqual(pick(a));
    expect(Object.keys(planCalc(b).map)).not.toContain('x2');
  });
});

describe('rmLayout packs entries clear of each other', () => {
  // 10px a day from day 0 (the lane column is RMS.LW wide) and 10px a character, so the sums are easy to follow.
  const ent = (id: string, kind: RmShown['kind'], label: string, a: number, b = a, sub = ''): RmShown =>
    ({ id, kind, label, sub, a, b, color: 'blue', rag: 'green', auto: true, linked: false, gone: false, open: [], state: 'open' });
  const lay = (...entries: RmShown[]) => {
    const v: RmShownAll = { lanes: [{ id: 'l', name: 'L', color: 'blue', folded: false, entries }], rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' };
    const L = rmLayout(v, RMS.LW + 1000, s => s.length * 10);
    return Object.fromEntries(L.lanes[0]!.placed.map(p => [p.e.id, p]));
  };
  test('a label that fits goes inside its bar, and the next bar shares the row', () => {
    const P = lay(ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 21, 40));
    expect(P.a!.inside).toBe(true);
    expect(P.b!.y).toBe(P.a!.y);
  });
  test("a label that doesn't fit sits after its bar and pushes a bar it would cover to the next row", () => {
    const P = lay(ent('a', 'bar', 'A long label', 0, 1), ent('b', 'bar', 'abc', 5, 30));
    expect(P.a!.inside).toBe(false);
    expect(P.b!.y).toBe(P.a!.y + RMS.BAR + RMS.GAP);
  });
  test('markers go under every bar, and markers whose labels would overlap stack', () => {
    const P = lay(ent('a', 'bar', 'abc', 0, 30), ent('b', 'bar', 'abc', 10, 40), ent('m', 'ms', 'First marker', 20), ent('n', 'ms', 'Second marker', 22), ent('o', 'ms', 'x', 80));
    const barsEnd = Math.max(P.a!.y, P.b!.y) + RMS.BAR;
    for (const k of ['m', 'n', 'o']) expect(P[k]!.y).toBeGreaterThan(barsEnd);
    expect(P.n!.y).toBe(P.m!.y + RMS.MK);
    expect(P.o!.y).toBe(P.m!.y);
  });
});
