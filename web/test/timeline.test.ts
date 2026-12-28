// The timeline's geometry (model/timeline.ts): the header's cells and the bars are on one scale, so a bar starting on a
// day lines up with that day's column in the header, at every zoom.
import { describe, expect, test } from 'bun:test';
import { dn, norm, uNext, uStart, ZO } from '../src/model/core';
import { recalc, rowsVisible } from '../src/model/compute';
import { ganttLanes, markReach, tlGeometry, tlItemDates, tlUnits } from '../src/model/timeline';
import type { Plan, ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'gantt', relHide: null, relPage: null };
const plan = (zoom: string): Plan => norm({ title: 'P', cal: { asof: '2026-12-10' }, tl: { zoom, only: false },
  releases: [{ id: 'r', name: 'R', due: '2027-03-31' }],
  items: [
    { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    { id: 'a', type: 'task', name: 'A', parent: 'f', startBy: '2026-11-03', due: '2026-11-20' },
    { id: 'b', type: 'task', name: 'B', parent: 'f', startBy: '2027-01-15', due: '2027-02-02' },
    { id: 'm', type: 'ms', name: 'M', due: '2027-02-27' },
  ] })!;
const LW = 300, W = 1400, HEAD = 42;

describe.each(Object.keys(ZO))('at the %s zoom', zoom => {
  const S = plan(zoom), C = recalc(S, V).C, L = tlGeometry(S, C, rowsVisible(S, C), W, LW, true, HEAD), U = tlUnits(L);
  const X = (d: number) => (d - L.lo) * L.ppd, lo = U.filter(u => u.cls === 'lo'), up = U.filter(u => u.cls === 'up');
  test('the range starts and ends on whole header cells and fills the width', () => {
    expect(uStart(L.lo, L.z.bot)).toBe(L.lo);
    expect(uStart(L.hi, L.z.bot)).toBe(L.hi);
    expect(L.span).toBeGreaterThanOrEqual(W - LW - 6);
  });
  test('each header row tiles the drawn width with no gap or overlap', () => {
    for (const row of [lo, up]) {
      expect(X(row[0]!.a)).toBe(0);
      row.forEach((u, i) => { if (i) expect(u.a).toBe(row[i - 1]!.b) });
      expect(Math.round(X(row.at(-1)!.b))).toBe(L.span);
    }
  });
  test('every top cell starts where a bottom cell does (weeks cross months, so not at that zoom)', () => {
    const starts = new Set(lo.map(u => u.a));
    for (const u of up) expect(L.z.bot === 'week' || starts.has(u.a)).toBe(true);
  });
  test('a bar\'s start and end, and today\'s line, fall in the header cell of their day', () => {
    const cellOf = (x: number) => lo.find(u => X(u.a) <= x && x < X(u.b));
    for (const d of ['2026-11-03', '2026-11-20', '2027-01-15', '2027-02-27'].map(s => dn(s)!)) {
      const c = cellOf(X(d));
      expect(c && c.a <= d && d < c.b).toBe(true);
    }
    const today = lo.filter(u => u.now);
    expect(today.length).toBe(1);
    expect(cellOf(L.tx - LW)).toBe(today[0]);
  });
  test('the Gantt\'s body is its header plus a row per drawn row, the Milestones heading among them', () => {
    expect(L.ids).toEqual(expect.arrayContaining(['o', 'f', 'a', 'b', 'm']));
    expect(L.list.length).toBe(6);
    expect(L.bh).toBe(HEAD + 6 * L.RH2 + 3);
  });
});

test('Quarters: a plan of a few months fills the box instead of a strip beside empty quarters (#594)', () => {
  const S = plan('quarters'), C = recalc(S, V).C, L = tlGeometry(S, C, rowsVisible(S, C), W, LW, true, HEAD);
  expect(L.hi).toBe(uNext(uStart(L.hi0 + 3, 'quarter'), 'quarter'));
  expect(L.span).toBe(W - LW - 6);
});

describe('objectives\' and features\' own Start and Due (#557)', () => {
  const mk = (only: boolean) => norm({ title: 'P', cal: { asof: '2026-12-10' }, tl: { zoom: 'week', only },
    items: [
      { id: 'o', type: 'obj', name: 'O', due: '2027-06-30' },
      { id: 'f', type: 'feat', name: 'F', parent: 'o', startBy: '2026-08-03', due: '2027-01-29' },
      { id: 'a', type: 'task', name: 'A', parent: 'f', startBy: '2026-11-03', due: '2026-11-20' },
      // a feature with no dated task: only its own dates put it on the timeline
      { id: 'g', type: 'feat', name: 'G', parent: 'o', startBy: '2027-02-01' }, { id: 'b', type: 'task', name: 'B', parent: 'g' },
      { id: 'h', type: 'feat', name: 'H', parent: 'o' }, { id: 'c', type: 'task', name: 'C', parent: 'h' },
    ] })!;
  const geo = (only: boolean) => { const S = mk(only), C = recalc(S, V).C; return { C, L: tlGeometry(S, C, rowsVisible(S, C), W, LW, true, HEAD) } };
  test('the date range reaches the earliest Start and the latest Due, past the tasks\' dates', () => {
    const { L } = geo(false);
    expect(L.lo0).toBe(dn('2026-08-03')!);
    expect(L.hi0).toBe(dn('2027-06-30')!);
  });
  test('Dated items only keeps one with only its own dates and drops one with none', () => {
    const { C, L } = geo(true);
    expect(L.ids).toEqual(['o', 'f', 'a', 'g']);
    expect(tlItemDates(C, C.map.g!)).toEqual([dn('2027-02-01')!]);
    expect(tlItemDates(C, C.map.h!)).toEqual([]);
  });
});

describe('ganttLanes (#399)', () => {
  test('keeps the sections, then a lane per owner A to Z over its tasks in plan order, unassigned last', () => {
    const S = norm({ title: 'P', items: [{ id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
      { id: 'a', type: 'task', name: 'A', parent: 'f', owner: 'Zoe', team: 'Web' }, { id: 'b', type: 'task', name: 'B', parent: 'f', team: 'Data' },
      { id: 'c', type: 'task', name: 'C', parent: 'f', owner: 'Ann', team: 'Web' }, { id: 'd', type: 'task', name: 'D', parent: 'f', owner: ' zoe ', team: 'web' },
      { id: 'e', type: 'task', name: 'E', parent: 'f', owner: 'Ann', ownerId: 7 }, { id: 'm', type: 'ms', name: 'M' }] })!;
    const C = recalc(S, V).C, ids = (by: 'owner' | 'team') => ganttLanes(rowsVisible(S, C, { col: new Set() }), by).map(r => r.type === 'lane' ? `[${r.name}]` : r.id);
    // the same text in any case is one lane; a picked person is their own lane even with the same name
    expect(ids('owner')).toEqual(['__ms', 'm', '[Ann]', 'c', '[Ann]', 'e', '[Zoe]', 'a', 'd', '[No owner]', 'b']);
    expect(ids('team')).toEqual(['__ms', 'm', '[Data]', 'b', '[Web]', 'a', 'c', 'd', '[No team]', 'e']);
  });
});

test('marks closer than 24px on one row share the space between them (#676)', () => {
  const at = (d: number, days: number[]) => markReach(d, days, 2.5);
  expect(at(10, [10])).toEqual({ l: undefined, r: undefined });
  expect(at(10, [10, 17])).toEqual({ l: undefined, r: 8.75 });
  expect(at(17, [10, 17, 19])).toEqual({ l: 8.75, r: 2.5 });
  expect(at(10, [10, 10, 40])).toEqual({ l: undefined, r: undefined });
});
