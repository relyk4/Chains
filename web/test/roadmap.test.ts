// The High-level roadmap (#397): norm() on the plan's optional `roadmap`, a linked bar's date roll-up and status, an
// entry whose item is deleted, and roadmap-only entries staying out of the plan's computation.
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { frYear, dn, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { isoDay } from '../../shared/dates';
import { keyDates, legendOf, rmAway } from '../src/model/roadmapKeys';
import { DEC_AHEAD, rmFromPlan, rmItem } from '../src/model/roadmapPlan';
import { ARROW_Z, barDrag, chartScroll, clipName, dropIn, dropZ, fitName, itemSpan, lineSpot, markDrag, nudgeIn, nameRoom, rmLayout, RMS, rollup, showEntry, showRoadmap, subLine, subText, zOf, type RmShown, type RmShownAll } from '../src/model/roadmapView';
import type { Plan, RmEntry } from '../src/model/types';

const items = [{ id: 'o1', type: 'obj', name: 'Ingest' }, { id: 'f1', type: 'feat', parent: 'o1', name: 'Connectors' },
  { id: 't1', type: 'task', parent: 'f1', name: 'A', startBy: '2030-01-06', due: '2030-01-20' },
  { id: 't2', type: 'task', parent: 'f1', name: 'B', startBy: '2030-02-03', due: '2030-02-28', deps: [{ id: 't1' }] },
  { id: 'f2', type: 'feat', parent: 'o1', name: 'Reports' }, { id: 't3', type: 'task', parent: 'f2', name: 'C', due: '2030-03-15' },
  { id: 'm1', type: 'ms', name: 'Live', due: '2030-03-31' }];
const lane = { id: 'l1', name: 'Customers', color: '#0588f0' };
const plan = (rm: unknown, cal = '2030-01-01') => norm({ items, cal: { asof: cal }, roadmap: rm })!;

// The plans here are of 2030, so in that year their dates are written without it (#611).
beforeAll(() => { setSystemTime(new Date(2030, 0, 2, 12)) }); afterAll(() => { setSystemTime() });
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

  test('how entries look (#554) comes through as it is, and a lane\'s background', () => {
    const rm = { lanes: [{ ...lane, fill: '#3e9b4f', h: 240 }],
      arrows: [{ id: 'a1', from: 'e1', to: 'e2', color: '#dc3b5d', dash: 'dashed', route: 'down', leg: '2030-02-10' }],
      entries: [{ id: 'e1', lane: 'l1', kind: 'bar', label: 'Build', start: '2030-01-06', end: '2030-02-28', color: '#654dc4', y: 40, h: 52, shape: 'rect', fill: 'hatch', lp: 'above', ink: '#123456', dates: true, z: 3 },
        { id: 'e2', lane: 'l1', kind: 'sym', label: '', start: '2030-02-01', end: '', color: '#ab6400', shape: 'arrow-up', fill: 'outline', h: 30, y: 4 },
        { id: 'e3', lane: 'l1', kind: 'text', label: 'Dates are assumptions', start: '2030-01-01', end: '', h: 18, color: '#60646c' },
        { id: 'e4', lane: 'l1', kind: 'line', label: '', start: '2030-01-01', end: '2030-03-01', y: 10, y2: 80, h: 3, dash: 'dotted', ends: 'both' },
        { id: 'e5', lane: 'l1', kind: 'ms', label: 'Go', start: '2030-03-01', end: '', shape: 'circle', lp: 'right' }] };
    expect(plan(rm).roadmap).toEqual(rm as never);
  });

  test('looks an entry can\'t have are dropped; sizes and places are kept in range', () => {
    const r = plan({ lanes: [lane], entries: [
      { id: 'e1', lane: 'l1', kind: 'bar', start: '2030-01-01', end: '2030-02-01', shape: 'star', fill: 'plaid', lp: 'left', h: 999, y: 1e9, dates: 'yes', ink: 'blue', dash: 'dashed', ends: 'both' },
      { id: 'e2', lane: 'l1', kind: 'sym', start: '2030-01-01', shape: 'arrow', links: ['m1'], h: 1, y: 12.6 },
      { id: 'e3', lane: 'l1', kind: 'text', label: 'x'.repeat(1200), start: '2030-01-01', shape: 'circle', fill: 'hatch', dates: true, rag: 'red' },
      { id: 'e4', lane: 'l1', kind: 'line', start: '2030-01-01', lp: 'in', h: 50, rag: 'red' }] }).roadmap!;
    const [bar, sym, note, line] = r.entries;
    expect(bar).toEqual({ id: 'e1', lane: 'l1', kind: 'bar', label: '', start: '2030-01-01', end: '2030-02-01', color: lane.color, h: 160, y: 4000 });
    expect(sym).toEqual({ id: 'e2', lane: 'l1', kind: 'sym', label: '', start: '2030-01-01', end: '', h: 10, y: 13 });
    expect(note!.label).toHaveLength(1000);
    expect(['shape', 'fill', 'dates', 'rag'].filter(k => k in note!)).toEqual([]);
    // A line without an end ends where it starts, at its start's height: a short line placed to be dragged out.
    expect(line).toEqual({ id: 'e4', lane: 'l1', kind: 'line', label: '', start: '2030-01-01', end: '2030-01-01', h: 12, y: 12, y2: 12 });
  });

  test('a line given backwards turns round, its ends with it', () => {
    const e = plan({ lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'line', start: '2030-03-01', end: '2030-01-01', y: 5, y2: 90 }] }).roadmap!.entries[0]!;
    expect([e.start, e.end, e.y, e.y2]).toEqual(['2030-01-01', '2030-03-01', 90, 5]);
  });

  test('arrows join two entries that are there, once each way, never to themselves or to a line', () => {
    const es = ['b1', 'b2'].map(id => ({ id, lane: 'l1', kind: 'bar', start: '2030-01-01', end: '2030-01-10' }));
    const r = plan({ lanes: [lane], entries: [...es, { id: 'ln', lane: 'l1', kind: 'line', start: '2030-01-01', end: '2030-01-05' }],
      arrows: [{ id: 'a1', from: 'b1', to: 'b2', route: 'zigzag', color: 'red' }, { id: 'a2', from: 'b1', to: 'b2' }, { id: 'a3', from: 'b2', to: 'b1' },
        { id: 'a4', from: 'b1', to: 'b1' }, { id: 'a5', from: 'b1', to: 'gone' }, { id: 'a6', from: 'ln', to: 'b1' }, { id: 'a3', from: 'b2', to: 'b1' }, 'x'] }).roadmap!;
    expect(r.arrows).toEqual([{ id: 'a1', from: 'b1', to: 'b2' }, { id: 'a3', from: 'b2', to: 'b1' }]);
    expect('arrows' in plan({ lanes: [lane], entries: es, arrows: [] }).roadmap!).toBe(false);
  });

  test('the view takes days and weeks', () => {
    expect(norm({ items, rmView: { zoom: 'day', range: null } })!.rmView!.zoom).toBe('day');
    expect(norm({ items, rmView: { zoom: 'week', range: null } })!.rmView!.zoom).toBe('week');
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

describe('a bar linked to objectives and features follows their Start and Due (#557)', () => {
  const rm = { lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'bar', label: '', start: '2029-01-01', end: '2029-02-01', links: ['f1', 'f2'] }] };
  const dated = (f1: Record<string, string>, f2: Record<string, string> = {}) => {
    const S = plan(rm); Object.assign(S.items.find(i => i.id === 'f1')!, f1); Object.assign(S.items.find(i => i.id === 'f2')!, f2);
    return { S, C: planCalc(S) };
  };
  const bar = (S: Plan) => showEntry(S, planCalc(S), S.roadmap!.entries[0]!, lane.color, true);

  test('without dates of their own it spans their work, as before, and can be dragged', () => {
    const { S, C } = dated({});
    expect([bar(S).a, bar(S).b, bar(S).grp]).toEqual([...rollup(C, ['f1', 'f2'])!, true]);
  });

  test('their own dates set the span: the earliest Start to the latest Due; an end left unset comes from the work', () => {
    const own = bar(dated({ startBy: '2029-12-01', due: '2030-04-30' }).S);
    expect([own.a, own.b]).toEqual([dn('2029-12-01'), dn('2030-04-30')]);
    // f1 has only a Due, Feb 10, before its work ends: it spans its work's start to its Due; f2's work still ends Mar 15.
    const { S, C } = dated({ due: '2030-02-10' });
    expect(itemSpan(C, C.map.f1!)).toEqual([dn('2030-01-06')!, dn('2030-02-10')!]);
    expect([bar(S).a, bar(S).b]).toEqual([dn('2030-01-06'), dn('2030-03-15')]);
    // Only a Start, after its work ends: the span never turns round.
    const late = dated({ startBy: '2030-04-01' }).C;
    expect(itemSpan(late, late.map.f1!)).toEqual([dn('2030-04-01')!, dn('2030-04-01')!]);
  });

  test('a bar linked to anything but objectives and features follows the plan as before and is not dragged', () => {
    const S = plan({ lanes: [lane], entries: [{ id: 'e1', lane: 'l1', kind: 'bar', label: '', start: '', end: '', links: ['t1', 'f1'] }] });
    const e = bar(S);
    expect([e.a, e.b, 'grp' in e]).toEqual([dn('2030-01-06'), dn('2030-02-28'), false]);
  });

  test('moved, each item shifts by the same days; one without dates gets its span as dates', () => {
    const { C } = dated({ startBy: '2030-01-01', due: '2030-03-31' }), f2 = itemSpan(C, C.map.f2!)!;
    const r = barDrag(C, ['f1', 'f2'], 7, 7)!;
    expect(r.edits).toEqual([{ id: 'f1', startBy: '2030-01-08', due: '2030-04-07' }, { id: 'f2', startBy: isoDay(f2[0] + 7), due: isoDay(f2[1] + 7) }]);
    expect([r.a, r.b]).toEqual([dn('2030-01-08')!, dn('2030-04-07')!]);
  });

  test('resized, the outer end moves: only the items at that end, and any the bar would then cut', () => {
    const { C } = dated({ startBy: '2030-01-01', due: '2030-03-31' }, { startBy: '2030-02-01', due: '2030-03-20' });
    // Its start three days earlier: only f1 starts first.
    expect(barDrag(C, ['f1', 'f2'], -3, 0)!.edits).toEqual([{ id: 'f1', startBy: '2029-12-29', due: '2030-03-31' }]);
    // Its end ten days earlier, Mar 21: f1 ends last and moves; f2, due Mar 20, stays.
    expect(barDrag(C, ['f1', 'f2'], 0, -10)!.edits).toEqual([{ id: 'f1', startBy: '2030-01-01', due: '2030-03-21' }]);
    // Its start past Feb 1: f2's Start is cut to it too.
    expect(barDrag(C, ['f1', 'f2'], 40, 0)!.edits).toEqual([{ id: 'f1', startBy: '2030-02-10', due: '2030-03-31' }, { id: 'f2', startBy: '2030-02-10', due: '2030-03-20' }]);
  });

  test('a drag that would put a Due before its Start, or turn the bar round, is refused', () => {
    const { C } = dated({ startBy: '2030-01-01', due: '2030-03-31' }, { startBy: '2030-03-01', due: '2030-03-10' });
    // The bar's end to Feb 27 would cut f2's Due before its Start, Mar 1.
    expect(barDrag(C, ['f1', 'f2'], 0, -32)).toBeNull();
    expect(barDrag(C, ['f1'], 100, 0)).toBeNull();
    expect(barDrag(C, ['f1'], 0, 0)).toBeNull();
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
  const ent = (id: string, kind: RmShown['kind'], label: string, a: number, b = a, o: Partial<RmShown> = {}): RmShown =>
    ({ id, kind, label, sub: '', a, b, color: 'blue', rag: 'green', auto: true, linked: false, gone: false, open: [], state: 'open', ...o });
  const layAll = (entries: RmShown[], o: Partial<RmShownAll> = {}) => {
    const v: RmShownAll = { lanes: [{ id: 'l', name: 'L', color: 'blue', folded: false, entries }], rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month', ...o };
    return rmLayout(v, RMS.LW + 1000, s => s.length * 10);
  };
  const lay = (...entries: RmShown[]) => Object.fromEntries(layAll(entries).lanes[0]!.placed.map(p => [p.e.id, p]));
  const top = RMS.HEAD;
  test('a label that fits goes inside its bar, and the next bar shares the row', () => {
    const P = lay(ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 21, 40));
    expect(P.a!.inside).toBe(true);
    expect(P.b!.y).toBe(P.a!.y);
  });
  test("a label that doesn't fit goes above its bar, and a bar it would cover goes to the next row", () => {
    const P = lay(ent('a', 'bar', 'A long label', 0, 1), ent('b', 'bar', 'abc', 5, 30));
    expect([P.a!.inside, P.a!.lp]).toEqual([false, 'above']);
    expect(P.a!.y).toBe(top + RMS.PAD + RMS.LH + 2);
    expect(P.b!.y).toBe(P.a!.y + RMS.BAR + RMS.GAP);
  });
  test('bars in a row line up, the row as tall as its tallest bar and label', () => {
    const P = lay(ent('a', 'bar', 'A long label', 0, 1), ent('c', 'bar', 'abc', 20, 40, { h: 52 }), ent('d', 'bar', 'abc', 0, 40));
    expect(P.c!.y).toBe(P.a!.y);
    expect(P.d!.y).toBe(P.c!.y + 52 + RMS.GAP);
  });
  test('markers go under every bar, and markers whose labels would overlap stack', () => {
    const P = lay(ent('a', 'bar', 'abc', 0, 30), ent('b', 'bar', 'abc', 10, 40), ent('m', 'ms', 'First marker', 20), ent('n', 'ms', 'Second marker', 22), ent('o', 'ms', 'x', 80));
    const barsEnd = Math.max(P.a!.y, P.b!.y) + RMS.BAR;
    for (const k of ['m', 'n', 'o']) expect(P[k]!.y).toBeGreaterThan(barsEnd);
    // Under m's symbol and its label line.
    expect(P.n!.y).toBeGreaterThanOrEqual(P.m!.y + P.m!.h + RMS.LH);
    expect(P.o!.y).toBe(P.m!.y);
  });
  test('an entry placed by hand goes where it was put, over a bar if that is where, and the lane grows to hold it', () => {
    const L = layAll([ent('a', 'bar', 'abc', 0, 30), ent('s', 'sym', '', 10, 10, { y: RMS.PAD, h: 30 }), ent('far', 'bar', 'abc', 0, 30, { y: 300 })]);
    const P = Object.fromEntries(L.lanes[0]!.placed.map(p => [p.e.id, p]));
    expect(P.a!.y).toBe(top + RMS.PAD);
    expect(P.s!.y).toBe(P.a!.y);
    expect(P.far!.y).toBe(top + 300);
    expect(L.lanes[0]!.h).toBe(300 + RMS.BAR + RMS.PAD);
  });
  test('a marker\'s name set in its symbol goes beside it when the symbol can\'t hold it (#603)', () => {
    const P = lay(ent('m', 'ms', 'Go/no-go', 10, 10, { lp: 'in' }), ent('big', 'sym', 'Go', 30, 30, { lp: 'in', h: 60 }), ent('n', 'ms', 'Next', 13, 13, { lp: 'right' }));
    expect(P.m!.lp).toBe('right');
    // Its room is the room beside it, so the next marker's symbol doesn't lie on the name.
    expect(P.n!.y).not.toBe(P.m!.y);
    expect(P.big!.lp).toBe('in');
  });
  test('a line runs between its days and heights; a note starts at its day', () => {
    const P = lay(ent('ln', 'line', '', 10, 30, { y: 5, y2: 60, h: 3 }), ent('t', 'text', 'Note', 40, 40, { h: 26 }));
    expect([P.ln!.x, P.ln!.y, P.ln!.x2, P.ln!.y2, P.ln!.h]).toEqual([105, top + 5, 305, top + 60, 3]);
    expect([P.t!.x, P.t!.w]).toEqual([400, 80]);
  });
  test('an arrow goes straight across to the next entry in its row, its head at the target', () => {
    const L = layAll([ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 40, 60)], { arrows: [{ id: 'r', from: 'a', to: 'b' }, { id: 'x', from: 'a', to: 'gone' }] });
    expect(L.arrows.map(a => a.a.id)).toEqual(['r']);
    const P = Object.fromEntries(L.lanes[0]!.placed.map(p => [p.e.id, p])), cy = P.a!.y + RMS.BAR / 2;
    expect(L.arrows[0]!.d).toBe(`M202,${cy} H392`);
    expect(L.arrows[0]!.head.split(' ')[0]).toBe(`398,${cy}`);
  });
  test('to a lower row, an arrow drops from where the bar ends and goes across into the next, or down into one already started', () => {
    // a ends at 200px; its arrow point reaches back 10px, so the drop is at 186.
    const L = layAll([ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 40, 60, { y: 100 }), ent('c', 'bar', 'abc', 10, 40, { y: 200 })],
      { arrows: [{ id: 'ab', from: 'a', to: 'b' }, { id: 'ac', from: 'a', to: 'c' }] });
    const P = Object.fromEntries(L.lanes[0]!.placed.map(p => [p.e.id, p])), bot = P.a!.y + RMS.BAR, [ab, ac] = L.arrows;
    expect(ab!.d).toBe(`M186,${bot} V${P.b!.y + RMS.BAR / 2} H392`);
    expect(ac!.d).toBe(`M186,${bot} V${P.c!.y - 8}`);
    expect(ac!.head.split(' ')[0]).toBe(`186,${P.c!.y - 2}`);
  });
  test('an arrow moved by hand stands its leg on its day, leaving and entering the entries by their sides', () => {
    // a: 0 to 200px, b: 400 to 600px placed lower; the leg moved to day 30 stands at 305px, between them.
    const L = layAll([ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 40, 60, { y: 100 })], { arrows: [{ id: 'r', from: 'a', to: 'b', leg: '1970-01-31' }] });
    const P = Object.fromEntries(L.lanes[0]!.placed.map(p => [p.e.id, p])), acy = P.a!.y + RMS.BAR / 2, bcy = P.b!.y + RMS.BAR / 2;
    expect(L.arrows[0]!.d).toBe(`M202,${acy} H305 V${bcy} H392`);
    // Moved within a's width, it drops from a's bottom there.
    const M = layAll([ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 40, 60, { y: 100 })], { arrows: [{ id: 'r', from: 'a', to: 'b', leg: '1970-01-06' }] });
    expect(M.arrows[0]!.d).toBe(`M55,${P.a!.y + RMS.BAR} V${bcy} H392`);
  });
  test('an arrow\'s leg outside the time frame stands on the last day shown, so it can still be dragged (#605)', () => {
    const at = (leg: string) => layAll([ent('a', 'bar', 'abc', 0, 19), ent('b', 'bar', 'abc', 40, 60, { y: 100 })], { arrows: [{ id: 'r', from: 'a', to: 'b', leg }] }).arrows[0]!.d;
    expect(at('1971-06-01')).toBe(at('1970-04-10'));
    expect(at('1969-01-01')).toBe(at('1970-01-01'));
  });
  test('a new line lies under everything in its lane (#605)', () => {
    const l = layAll([ent('a', 'bar', 'abc', 0, 30), ent('m', 'ms', 'Go', 20)]).lanes[0]!, foot = Math.max(...l.placed.map(p => p.y + p.h)) - l.y;
    expect(lineSpot(l)).toBeGreaterThan(foot);
    expect(lineSpot(layAll([]).lanes[0]!)).toBe(12);
  });
  test('a name longer than its bar, or than the chart\'s end, is cut with an ellipsis (#605)', () => {
    expect(fitName('Validation layer', 160, 160)).toBe('Validation layer');
    expect(fitName('Validation layer', 160, 80)).toBe('Validat…');
    expect(fitName('Validation layer', 160, 12)).toBe('');
    // Cut by whole characters: an emoji, or a family of them joined into one, stays or goes.
    expect(fitName('Go 👩‍👩‍👧 live now', 110, 50)).toBe('Go 👩‍👩‍👧…');
    expect(fitName('🚀🚀🚀🚀🚀🚀', 60, 40)).toBe('🚀🚀🚀…');
    const b = { x: 900, w: 60, h: 24, shape: 'rect' as const };
    // In the bar: after the RAG dot, before its end. Beside and above it: up to the chart's right end.
    expect([nameRoom('in', b, 1000), nameRoom('right', b, 1000), nameRoom('above', b, 1000)]).toEqual([30, 34, 98]);
  });
  test('a chart wider than its box opens at the status date, and keeps the days in view when only its first day moves (#605)', () => {
    const at = (lo: number, ppd = 3) => ({ lo, ppd });
    expect(chartScroll(null, at(0), 0, 900, 12000)).toBe(11700);
    expect(chartScroll(null, at(0), 0, 900, 600)).toBe(0);
    expect(chartScroll(at(0), at(0, 24), 500, 900, null)).toBe(0);
    expect(chartScroll(at(100), at(60), 500, 900, 700)).toBe(620);
    expect(chartScroll(at(100), at(100), 500, 900, 5000)).toBeNull();
  });
  test('a time frame always says its year, both when it crosses one (#605)', () => {
    expect(frYear(dn('2026-12-17')!, dn('2027-12-17')!)).toBe('Dec 17, 2026 – Dec 17, 2027');
    expect(frYear(dn('2027-01-01')!, dn('2027-06-30')!)).toBe('Jan 1 – Jun 30, 2027');
  });
  test('arrows lie under every entry', () => {
    expect(ARROW_Z).toBeLessThan(Math.min(...(['bar', 'line', 'ms', 'sym', 'text'] as const).map(kind => zOf({ kind }))));
  });
  test('an entry dropped on others lies on top of them, a bar never over a marker (#601)', () => {
    const one = (...entries: RmShown[]): RmShownAll => ({ lanes: [{ id: 'l', name: 'L', color: 'blue', folded: false, entries }, { id: 'l2', name: 'M', color: 'blue', folded: false, entries: [ent('far', 'bar', 'abc', 0, 60, { y: 10, z: 17 })] }],
      rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' });
    const z = (v: RmShownAll, id: string, to: Parameters<typeof dropZ>[2]) => dropZ(v, id, to, RMS.LW + 1000, s => s.length * 10);
    const v = one(ent('a', 'bar', 'abc', 0, 30), ent('b', 'bar', 'abc', 10, 25), ent('m', 'ms', 'Go', 70, 70, { y: 200 }));
    expect(z(v, 'b', { y: RMS.PAD })).toBe(zOf({ kind: 'bar' }) + 1);
    expect(z(v, 'b', { lane: 'l2', y: 12 })).toBe(18);
    // Clear of the others, or over a marker only, it keeps its layer; so does one that stays stacked.
    expect(z(v, 'b', { y: 100 })).toBeUndefined();
    expect(z(v, 'b', { y: 200, da: 50, db: 50 })).toBeUndefined();
    expect(z(v, 'b', { da: 3, db: 3 })).toBeUndefined();
    // A marker already draws over bars, unless one was brought to the front.
    expect(z(v, 'm', { y: RMS.PAD, da: -55, db: -55 })).toBeUndefined();
    expect(z(one(ent('a', 'bar', 'abc', 0, 30, { z: 25 }), ent('m', 'ms', 'Go', 70)), 'm', { y: RMS.PAD, da: -55, db: -55 })).toBe(26);
    // One sent to the back stays there wherever it is moved: a backdrop under the bars on it.
    expect(z(one(ent('a', 'bar', 'abc', 0, 30), ent('b', 'bar', 'abc', 10, 25, { z: 9, y: 40 })), 'b', { y: RMS.PAD })).toBeUndefined();
  });
  test('a drop belongs to the open lane its middle is in, a line by both its ends (#602)', () => {
    const L = layAll([], { lanes: ['a', 'b', 'c'].map(id => ({ id, name: id, color: 'blue', h: 100, folded: id === 'b', entries: [] })) }).lanes, [a, b, c] = L.map(l => l.y);
    // A line of the last lane dragged up into the first, one end above its top.
    expect(dropIn(L, a! - 10, a! + 50)).toEqual({ lane: 'a', y: -10, y2: 50 });
    expect(dropIn(L, a! + 40, c! + 90)).toEqual({ lane: 'c', y: a! + 40 - c!, y2: 90 });
    // Above the first lane, below the last or on a folded one: the nearest open lane.
    expect(dropIn(L, 0, 4).lane).toBe('a');
    expect(dropIn(L, 9000, 9010).lane).toBe('c');
    expect(dropIn(L, b!, b! + 2).lane).toBe('a');
    expect(dropIn(L, c! - 4, c! - 2).lane).toBe('c');
    // With more open lanes after it too: never the last one for being last.
    const M = layAll([], { lanes: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id, color: 'blue', h: 100, folded: id === 'b', entries: [] })) }).lanes;
    expect(dropIn(M, M[2]!.y - 4, M[2]!.y - 2).lane).toBe('c');
  });
  test('the arrow keys take an entry into the next lane, though its own lane grows with it (#602)', () => {
    const tw = (s: string) => s.length * 10, W = RMS.LW + 1000;
    const start = (e: RmShown): RmShownAll => ({ lanes: ['a', 'b', 'c'].map(id => ({ id, name: id, color: 'blue', folded: false, entries: id === 'b' ? [ent('x', 'bar', 'abc', 0, 30), e] : [] })), rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' });
    // As the chart does it, press after press: the entry moves to the lane and place each one gives.
    const presses = (e: RmShown, by: number, n: number) => {
      let v = start(e);
      for (let i = 0; i < n; i++) {
        const to = nudgeIn(v, e.id, by, W, tw)!, was = v.lanes.flatMap(l => l.entries).find(k => k.id === e.id)!, at = to.lane ?? v.lanes.find(l => l.entries.includes(was))!.id;
        v = { ...v, lanes: v.lanes.map(l => ({ ...l, entries: [...l.entries.filter(k => k !== was), ...(l.id === at ? [{ ...was, y: to.y, ...(e.kind === 'line' ? { y2: to.y2 } : {}) }] : [])] })) };
      }
      return v.lanes.find(l => l.entries.some(k => k.id === e.id))!.id;
    };
    for (const e of [ent('n', 'line', '', 40, 60, { y: 12, y2: 12 }), ent('n', 'bar', 'abc', 5, 20)]) {
      expect([presses(e, -8, 12), presses(e, 8, 12)]).toEqual(['a', 'c']);
      // A nudge stays in the lane, one on its last row too.
      expect([presses(e, -1, 1), presses(e, 1, 1)]).toEqual(['b', 'b']);
    }
  });
  test('where b was, the row closes up, so what it lands on is worked out from the lane as it will be (#601)', () => {
    // b sits under a; c is under b and moves up once b leaves its row, so b dropped a row lower lies on nothing.
    const v: RmShownAll = { lanes: [{ id: 'l', name: 'L', color: 'blue', folded: false, entries: [ent('b', 'bar', 'abc', 0, 30), ent('c', 'bar', 'abc', 5, 30)] }], rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' };
    const low = RMS.PAD + RMS.BAR + RMS.GAP;
    expect(dropZ(v, 'b', { y: low }, RMS.LW + 1000, s => s.length * 10)).toBeUndefined();
    expect(dropZ(v, 'b', { y: RMS.PAD + 4 }, RMS.LW + 1000, s => s.length * 10)).toBe(zOf({ kind: 'bar' }) + 1);
  });
  test('a lane set taller by hand is that tall, and still grows past it to hold its entries', () => {
    const v = (h: number | undefined, entries: RmShown[]): RmShownAll => ({ lanes: [{ id: 'l', name: 'L', color: 'blue', h, folded: false, entries }], rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' });
    const lane = (h: number | undefined, entries: RmShown[] = []) => rmLayout(v(h, entries), RMS.LW + 1000, s => s.length * 10).lanes[0]!;
    expect([lane(undefined).h, lane(200).h, lane(200).auto]).toEqual([RMS.MIN_H, 200, RMS.MIN_H]);
    const tall = lane(200, [ent('far', 'bar', 'abc', 0, 30, { y: 400 })]);
    expect([tall.h, tall.auto]).toEqual([400 + RMS.BAR + RMS.PAD, 400 + RMS.BAR + RMS.PAD]);
  });
  test("on a phone a lane is tall enough for its name under its buttons, up to three lines", () => {
    const h = (name: string, width: number) => rmLayout({ lanes: [{ id: 'l', name, color: 'blue', folded: false, entries: [] }], rag: 'green', auto: true, lo: 0, hi: 100, T: 50, zoom: 'month' }, width).lanes[0]!.h;
    const one = h('Rollout', 360), two = h('Platform and data', 360), three = h('Platform and data ingest for every team and region', 360);
    expect([two - one, three - one]).toEqual([19, 38]);
    expect(h('Platform and data ingest for every team and region', 1200)).toBe(RMS.MIN_H);
  });
  test('days and weeks zoom in: a day is at least 24 and 6 pixels wide', () => {
    const ppd = (zoom: RmShownAll['zoom']) => rmLayout({ lanes: [], rag: 'green', auto: true, lo: 0, hi: 1000, T: 0, zoom }, RMS.LW + 100).ppd;
    expect([ppd('day'), ppd('week'), ppd('month')]).toEqual([24, 6, 3.4]);
  });
});

describe('key dates know their day, and an open decision goes overdue (#571)', () => {
  const rm = { lanes: [lane], entries: [
    { id: 'm', lane: 'l1', kind: 'ms', label: '', start: '', end: '', links: ['m1'] },
    { id: 'd1', lane: 'l1', kind: 'dec', label: 'Pick a tool', start: '2030-01-20', end: '', dec: 'open', from: 'Board' },
    { id: 'd2', lane: 'l1', kind: 'dec', label: 'Old call', start: '2029-12-20', end: '', dec: 'open' },
    { id: 'd3', lane: 'l1', kind: 'dec', label: 'Made', start: '2029-12-01', end: '', dec: 'decided' },
    { id: 'r', lane: 'l1', kind: 'rel', label: 'Beta', start: '2030-02-01', end: '', done: true },
    { id: 'q', lane: 'l1', kind: 'ms', label: 'Loud', start: '2030-02-10', end: '', dates: true }] };
  const S = plan(rm), C = planCalc(S), show = (id: string) => showEntry(S, C, S.roadmap!.entries.find(e => e.id === id)!, lane.color, true);

  test('a marker shows only its name on the chart; its day and details are kept for the list, and drawn when asked for', () => {
    expect(show('m')).toMatchObject({ when: 'Mar 31', quiet: true });
    expect([subLine(show('m')), subText(show('m'))]).toEqual(['', 'Mar 31']);
    expect(show('d1')).toMatchObject({ when: 'Needed by Jan 20', sub: 'from Board', state: 'open', rag: 'amber', quiet: true });
    expect(show('d3')).toMatchObject({ when: 'Decided Dec 1, 2029', state: 'decided', rag: 'green' });
    expect([show('q').quiet, subLine(show('q'))]).toEqual([undefined, 'Feb 10']);
    // With no day to say, a decision says its state itself.
    expect(showEntry(S, C, { ...S.roadmap!.entries[1]!, start: '' }, lane.color, true).sub).toBe('Decision open · from Board');
  });

  test('quiet markers take one line, so two that would have collided on their second lines share a row', () => {
    const v = showRoadmap(S, C, { lanes: [lane], entries: [{ id: 'a', lane: 'l1', kind: 'dec', label: 'A', start: '2030-01-10', end: '', dec: 'open', from: 'A very long name of a steering board' },
      { id: 'b', lane: 'l1', kind: 'dec', label: 'B', start: '2030-01-20', end: '', dec: 'open', from: 'Another very long name of a board' }] }, C.T, { dec: true });
    const ys = (vv: RmShownAll) => rmLayout(vv, RMS.LW + 1000, s => s.length * 6).lanes[0]!.placed.map(p => p.y);
    const loud = { ...v, lanes: v.lanes.map(l => ({ ...l, entries: l.entries.map(e => ({ ...e, quiet: undefined })) })) };
    expect(new Set(ys(v)).size).toBe(1);
    expect(new Set(ys(loud)).size).toBe(2);
  });

  test('a marker\'s name sits beside it: a long one is cut at a word, and its own short name replaces it on the chart only', () => {
    const e = (o: Partial<RmEntry>) => showEntry(S, C, { id: 'x', lane: 'l1', kind: 'ms', label: 'Approve the data retention policy', start: '2030-02-01', end: '', ...o }, lane.color, true);
    expect(e({})).toMatchObject({ lp: 'right', label: 'Approve the data retention policy', short: 'Approve the data retention…' });
    expect(e({ short: 'Retention policy', lp: 'below' })).toMatchObject({ lp: 'below', label: 'Approve the data retention policy', short: 'Retention policy' });
    expect(e({ label: 'Go live' }).short).toBeUndefined();
    expect([clipName('Accreditation package submitted'), clipName('Supercalifragilisticexpialidocious word'), clipName('Short')]).toEqual(['Accreditation package…', 'Supercalifragilisticexpial…', 'Short']);
    // A few characters over is left alone: the cut would save nothing.
    expect(clipName('Vendor support contract signed')).toBe('Vendor support contract signed');
    // Only a key date keeps one, trimmed; a bar's name is never cut.
    const P = plan({ lanes: [lane], entries: [{ id: 'b', lane: 'l1', kind: 'bar', label: 'A bar with quite a long name to it', start: '2030-01-01', end: '2030-01-09', short: 'x' },
      { id: 'k', lane: 'l1', kind: 'ms', label: 'M', start: '2030-01-01', end: '', short: '  Mm  ' }] });
    expect(P.roadmap!.entries.map(x => x.short)).toEqual([undefined, 'Mm']);
    const bar = showEntry(P, planCalc(P), P.roadmap!.entries[0]!, lane.color, true);
    expect([bar.lp, bar.short]).toEqual([undefined, undefined]);
  });

  test('a name beside a marker goes to its left where the right has no room: across the status date line and at the chart\'s end', () => {
    const ms = (id: string, label: string, start: string) => ({ id, lane: 'l1', kind: 'ms', label, start, end: '' });
    const v = showRoadmap(S, C, { lanes: [lane], entries: [ms('now', 'Decide the thing now', '2029-12-29'), ms('far', 'Far', '2030-01-15'), ms('end', 'The very last thing here', '2030-02-27')] as RmEntry[] },
      C.T, { dec: true, view: { zoom: 'month', range: { from: '2029-11-01', to: '2030-02-28' } } });
    const L = rmLayout(v, RMS.LW + 1000, s => s.length * 6), ps = L.lanes[0]!.placed;
    expect(ps.map(p => [p.e.id, p.lp, p.flip ?? false])).toEqual([['now', 'right', true], ['far', 'right', false], ['end', 'right', true]]);
    // One line each, so they share a row.
    expect(new Set(ps.map(p => p.y)).size).toBe(1);
  });

  test('moving a linked milestone, external or release sets its Due in the plan; anything else has no plan date to set', () => {
    const P = norm({ items: [...items, { id: 'x1', type: 'ext', name: 'Vendor API', due: '2030-02-10' }], cal: { asof: '2030-01-01' },
      releases: [{ id: 'r1', name: 'Beta', target: '', status: 'planned', notes: '', due: '2030-03-01' }, { id: 'r2', name: 'GA', target: '', status: 'planned', notes: '' }],
      roadmap: { lanes: [lane], entries: [
        { id: 'm', lane: 'l1', kind: 'ms', label: 'Go live', start: '', end: '', links: ['m1'] },
        { id: 'x', lane: 'l1', kind: 'ext', label: '', start: '', end: '', links: ['x1'] },
        { id: 'r', lane: 'l1', kind: 'rel', label: '', start: '', end: '', links: ['r1'] },
        { id: 'r0', lane: 'l1', kind: 'rel', label: '', start: '', end: '', links: ['r2'] },
        { id: 'own', lane: 'l1', kind: 'ms', label: 'Mine', start: '2030-02-01', end: '' },
        { id: 'gone', lane: 'l1', kind: 'ms', label: '', start: '2030-02-01', end: '', links: ['nope'] },
        { id: 'wrong', lane: 'l1', kind: 'ms', label: '', start: '2030-02-01', end: '', links: ['t1'] }] } })!;
    const Cp = planCalc(P), en = (id: string) => P.roadmap!.entries.find(e => e.id === id)!, sh = (id: string) => showEntry(P, Cp, en(id), lane.color, true);
    // The name is the plan's, whatever the entry calls it.
    expect(markDrag(P, Cp, en('m'), 7)).toEqual({ id: 'm1', rel: false, name: 'Live', was: dn('2030-03-31')!, due: '2030-04-07' });
    expect(markDrag(P, Cp, en('x'), -3)).toEqual({ id: 'x1', rel: false, name: 'Vendor API', was: dn('2030-02-10')!, due: '2030-02-07' });
    expect(markDrag(P, Cp, en('r'), 1)).toEqual({ id: 'r1', rel: true, name: 'Beta', was: dn('2030-03-01')!, due: '2030-03-02' });
    expect(['m', 'x', 'r'].map(id => sh(id).sets)).toEqual([true, true, true]);
    // Not moved, a release with no day, roadmap-only, its item gone, or linked to something that isn't a milestone.
    expect([markDrag(P, Cp, en('m'), 0), markDrag(P, Cp, en('r0'), 5), markDrag(P, Cp, en('own'), 5), markDrag(P, Cp, en('gone'), 5), markDrag(P, Cp, en('wrong'), 5)]).toEqual([null, null, null, null, null]);
    expect(['r0', 'own', 'gone', 'wrong'].map(id => sh(id).sets)).toEqual([undefined, undefined, undefined, undefined]);
  });
  test('an open decision past its day is late and red; a roadmap-only release marked done is released', () => {
    expect(show('d2')).toMatchObject({ state: 'late', rag: 'red', when: 'Needed by Dec 20, 2029' });
    expect(showEntry(S, C, { ...S.roadmap!.entries[2]!, rag: 'green' }, lane.color, true).rag).toBe('green');
    expect(show('r')).toMatchObject({ state: 'released', sub: 'Released', when: 'Feb 1' });
  });

  test('a linked decision still open keeps the roadmap\'s own Needed by; once made, the log says when', () => {
    const at = (status: string) => {
      const P = norm({ items, cal: { asof: '2030-01-01' }, decisions: [{ id: 'x', title: 'Tool', date: '2030-01-05', status, items: [] }],
        roadmap: { lanes: [lane], entries: [{ id: 'e', lane: 'l1', kind: 'dec', label: '', start: '2030-02-01', end: '', links: ['x'] }] } })!;
      return showEntry(P, planCalc(P), P.roadmap!.entries[0]!, lane.color, true);
    };
    expect(at('proposed')).toMatchObject({ a: dn('2030-02-01'), own: true, when: 'Needed by Feb 1' });
    const made = at('decided');
    expect([made.a, made.own, made.when]).toEqual([dn('2030-01-05'), undefined, 'Decided Jan 5']);
  });

  test('the key dates list holds what is not yet met, soonest first, with how far off it is', () => {
    const k = keyDates(showRoadmap(S, C, S.roadmap!, C.T, { dec: true }));
    expect(k.decs.map(x => [x.id, x.day, x.flag, x.away, x.note])).toEqual([['d2', 'Dec 20, 2029', 'late', '12 days overdue', ''], ['d1', 'Jan 20', '', 'in 3 weeks', 'from Board']]);
    expect(k.rels).toEqual([]);
    expect(k.rest.map(x => [x.id, x.away])).toEqual([['q', 'in 6 weeks'], ['m', 'in 3 months']]);
  });

  test('an overdue decision from before the range shown is still listed; what lies past its end is not', () => {
    const v = showRoadmap(S, C, S.roadmap!, C.T, { dec: true, view: { zoom: 'month', range: { from: '2030-01-01', to: '2030-01-31' } } }), k = keyDates(v);
    expect(k.decs.map(x => x.id)).toEqual(['d2', 'd1']);
    expect(k.rest).toEqual([]);
  });

  test('how far off reads in days, weeks and months', () => {
    expect([0, 1, 13, 14, 69, 70, -1, -30].map(d => rmAway(d))).toEqual(['today', 'in 1 day', 'in 13 days', 'in 2 weeks', 'in 10 weeks', 'in 2 months', '1 day ago', '4 weeks ago']);
    expect(rmAway(-3, true)).toBe('3 days overdue');
  });

  test('the legend names only what the chart shows', () => {
    expect(legendOf(showRoadmap(S, C, S.roadmap!, C.T, { dec: true }))).toEqual({ kinds: ['rel', 'ms'], open: true, met: true, late: true, rag: false, pct: false, now: true });
  });
});

describe('a linked bar shows how much of its work is done (#571)', () => {
  test('the share of the tasks under its items, each counted once; a roadmap-only bar has none', () => {
    const S = plan({ lanes: [lane], entries: [{ id: 'a', lane: 'l1', kind: 'bar', label: '', start: '', end: '', links: ['f1'] }, { id: 'b', lane: 'l1', kind: 'bar', label: '', start: '', end: '', links: ['o1', 'f1'] },
      { id: 'c', lane: 'l1', kind: 'bar', label: 'Own', start: '2030-01-01', end: '2030-02-01' }] });
    S.items.find(i => i.id === 't1')!.status = 'done';
    const C = planCalc(S), [a, b, c] = S.roadmap!.entries.map(e => showEntry(S, C, e, lane.color, true));
    expect([a!.pct, b!.pct, c!.pct]).toEqual([50, 33, undefined]);
    expect(legendOf(showRoadmap(S, C, S.roadmap!, C.T, { dec: true }))).toMatchObject({ rag: true, pct: true });
  });
});

describe('Build from the plan (#571)', () => {
  const all = [...items, { id: 'x1', type: 'ext', name: 'Vendor', due: '2030-02-15' }, { id: 'o2', type: 'obj', name: 'Later' }];
  const mk = () => norm({ items: all, cal: { asof: '2030-01-01' }, releases: [{ id: 'r1', name: 'R1', target: '', status: 'planned', notes: '', due: '2030-04-01' }],
    decisions: [{ id: 'dx', title: 'Tool', date: '', status: 'proposed', items: [] }, { id: 'dy', title: 'Made', date: '2030-01-01', status: 'decided', items: [] }] })!;
  const ids = () => { let n = 0; return () => 'n' + ++n };

  test('draws the key dates on top, a lane per objective with a bar per feature, and the dependencies at the foot, all linked', () => {
    const S = mk(), C = planCalc(S), b = rmFromPlan(S, C, { keys: true, bars: 'feat', dec: true }, ids());
    expect(b.lanes.map(l => l.name)).toEqual(['Key dates', 'Ingest', 'External dependencies']);
    expect(b.entries.map(e => [e.kind, e.links![0], b.lanes.find(l => l.id === e.lane)!.name])).toEqual([['rel', 'r1', 'Key dates'], ['ms', 'm1', 'Key dates'], ['dec', 'dx', 'Key dates'],
      ['bar', 'f1', 'Ingest'], ['bar', 'f2', 'Ingest'], ['ext', 'x1', 'External dependencies']]);
    const f1 = b.entries.find(e => e.links![0] === 'f1')!;
    expect([f1.start, f1.end, f1.was, f1.label]).toEqual(['2030-01-06', '2030-02-28', 'Connectors', '']);
    // An objective with no dates is left out and counted; an open decision with none is placed ahead and counted.
    expect([b.undated, b.guessed]).toEqual([1, 1]);
    expect(b.entries.find(e => e.kind === 'dec')!.start).toBe(isoDay(C.T + DEC_AHEAD));
    // What it makes is a roadmap norm() keeps as it is.
    const made = { lanes: b.lanes, entries: b.entries };
    expect(norm({ ...S, roadmap: made })!.roadmap).toEqual(made);
  });

  test('adds nothing twice, so the same call tops a roadmap up; new lanes join the ones there', () => {
    const S = mk(), C = planCalc(S), first = rmFromPlan(S, C, { keys: true, bars: 'feat', dec: true }, ids());
    S.roadmap = { lanes: first.lanes, entries: first.entries };
    expect(rmFromPlan(S, C, { keys: true, bars: 'feat', dec: true }, ids())).toMatchObject({ entries: [], guessed: 0 });
    S.releases.push({ id: 'r2', name: 'R2', target: '', status: 'planned', notes: '', due: '2030-06-01' });
    const more = rmFromPlan(S, planCalc(S), { keys: true, bars: null, dec: true }, ids());
    expect(more.entries.map(e => e.links)).toEqual([['r2']]);
    expect(more.entries[0]!.lane).toBe(first.lanes[0]!.id);
    expect(more.lanes).toEqual(first.lanes);
  });

  test('one bar per objective in one lane; without the Decision log, no decisions; key dates alone make no bars', () => {
    const S = mk(), C = planCalc(S), b = rmFromPlan(S, C, { keys: true, bars: 'obj', dec: false }, ids());
    expect(b.lanes.map(l => l.name)).toEqual(['Key dates', 'Objectives', 'External dependencies']);
    expect(b.entries.filter(e => e.kind === 'bar').map(e => e.links)).toEqual([['o1']]);
    expect(b.entries.some(e => e.kind === 'dec')).toBe(false);
    expect(rmFromPlan(S, C, { keys: true, bars: null, dec: false }, ids()).entries.some(e => e.kind === 'bar')).toBe(false);
  });
});

describe('Add to plan keeps the entry\'s dates (#604)', () => {
  const S = plan({ lanes: [lane], entries: [{ id: 'b', lane: 'l1', kind: 'bar', label: 'Beta programme', start: '2030-01-10', end: '2030-02-22' },
    { id: 'm', lane: 'l1', kind: 'ms', label: 'Go', start: '2030-03-01' }, { id: 'x', lane: 'l1', kind: 'ext', label: 'Vendor', start: '2030-04-01', team: 'Acme', ref: 'A-1', xs: 'committed' }] });
  const [b, m, x] = S.roadmap!.entries;
  test('a bar becomes an objective with its Start and End as target dates, so linked to it the bar stays where it was', () => {
    const it = rmItem(b!, 'o9', 'Beta programme');
    expect([it.type, it.startBy, it.due]).toEqual(['obj', '2030-01-10', '2030-02-22']);
    const P = norm({ ...S, items: [...S.items, it] })!, e = showEntry(P, planCalc(P), { ...b!, links: ['o9'], start: '', end: '' }, lane.color, true);
    expect([e.a, e.b]).toEqual([dn('2030-01-10'), dn('2030-02-22')]);
  });
  test('a milestone and an external keep their date, the external its team, ref and status too', () => {
    const ms = rmItem(m!, 'm9', 'Go'), ext = rmItem(x!, 'x9', 'Vendor');
    expect([ms.type, ms.due]).toEqual(['ms', '2030-03-01']);
    expect([ext.type, ext.due, ext.team, ext.ref, ext.status]).toEqual(['ext', '2030-04-01', 'Acme', 'A-1', 'committed']);
  });
});
