// Golden tests: the classic core.js (web/test/classic/) and links.js run in a vm context beside the TS port, on the same plans,
// and every computed result must match. Ids norm() makes up are random, so results are compared after renaming every
// id to its position in the plan.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import * as core from '../src/model/core';
import * as cm from '../src/model/compute';
import * as links from '../src/model/links';
import * as ex from '../src/model/export';
import * as it2 from '../src/model/items';
import { isoDay, today } from '../../shared/dates';
import type { Computed, Flt, Link, Plan, View, ViewCtx } from '../src/model/types';

// The classic page's model, kept as the reference the port must match (it no longer ships).
const JS = join(import.meta.dir, 'classic');
/** Classic code read and compiled once: a plan's cases run it in hundreds of fresh contexts. */
const kept = new Map<string, vm.Script>();
function script(name: string, src = () => readFileSync(join(JS, name), 'utf8')) {
  let s = kept.get(name); if (!s) kept.set(name, s = new vm.Script(src(), { filename: name }));
  return s;
}
/** A fresh classic page model: core.js and links.js with just enough of a document for their load-time code. */
function classic() {
  const ctx: any = {
    document: { querySelector: () => null, addEventListener() {} },
    Store: { relPage: null }, console, Date, Math, JSON, Set, Map, Object, Array, String, Number,
  };
  vm.createContext(ctx);
  for (const f of ['core.js', 'links.js']) script(f).runInContext(ctx);
  return ctx;
}
// Bun's vm doesn't mirror a script's top-level vars onto the context object, so read and write them by evaluating.
const put = (ctx: any, name: string, v: unknown) => { ctx.__v = v; vm.runInContext(name + '=__v', ctx) };
const get = (ctx: any, name: string) => vm.runInContext(name, ctx);

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** Renames every id in the plan (items, then releases) to its position, so made-up ids compare equal. */
function idMap(S: Plan) {
  const m = new Map<string, string>();
  S.items.forEach((i, n) => m.set(i.id, 'I' + n));
  S.releases.forEach((r, n) => m.set(r.id, 'R' + n));
  return m;
}
/** Dates as the classic page wrote them, without the year they now have outside the current one (#611). */
const noYear = (s: string) => s.replace(/\b([A-Z][a-z]{2} \d{1,2}(?:–\d{1,2})?), \d{4}\b/g, '$1');
/** A deep, order-stable copy: Sets sorted, Maps as entries, items and releases by id, functions dropped, ids renamed. */
function canon(v: any, m: Map<string, string>, seen = new WeakSet()): any {
  if (typeof v === 'string') return m.get(v) ?? noYear(v).replace(/\b(i[a-z0-9]{4,})\b/g, s => m.get(s) ?? s);
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (v instanceof Set || v?.constructor?.name === 'Set') return [...v].map(x => canon(x, m, seen)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
  if (v instanceof Map || v?.constructor?.name === 'Map') return [...v].map(([k, x]) => [canon(k, m, seen), canon(x, m, seen)]);
  if (typeof v.id === 'string' && ('deps' in v || 'status' in v && 'name' in v && 'target' in v)) return '#' + (m.get(v.id) ?? v.id);
  if (Array.isArray(v)) return v.map(x => canon(x, m, seen));
  const o: any = {};
  for (const k of Object.keys(v).sort()) { const x = canon(v[k], m, seen); if (x !== undefined) o[m.get(k) ?? k] = x }
  return o;
}
/** Everything C's functions answer, for every item and link. */
function probe(S: Plan, C: any) {
  const out: any = {};
  for (const n of S.items) {
    const r: any = { links: C.links(n), own: C.own(n), isT: C.isT(n.id), isM: C.isM(n.id), isX: C.isX(n.id), isP: C.isP(n.id), isN: C.isN(n.id), endOf: C.endOf?.(n.id) ?? null };
    if (C.isN(n.id)) Object.assign(r, { done: C.done(n.id), started: C.started(n.id), minOf: C.minOf(n.id), whyMin: C.whyMin(n.id), sat: C.links(n).map((l: any) => C.sat(l)) });
    out[n.id] = r;
  }
  return out;
}

interface Case { flt: Flt; sel: string | null; selRel: string | null; focus: string | null; view: View; relHide: string | null; prio: boolean }
/** Runs the classic recalc() and the port on one plan and view state; returns both sides, canonical. */
function both(plan: Plan, c: Case) {
  const old = classic();
  put(old, 'S', clone(plan)); put(old, 'sel', c.sel); put(old, 'selRel', c.selRel); put(old, 'view', c.view);
  old.Core.flt = clone(c.flt); old.Core.focus = c.focus; old.Core.relHide = c.relHide;
  old.Core.recalc();
  const OC = get(old, 'C'), OS = get(old, 'S');
  const oldOut = {
    C: OC, map: get(old, 'map'), kids: get(old, 'kids'), sel: get(old, 'sel'), selRel: get(old, 'selRel'), relHide: old.Core.relHide,
    probe: probe(OS, OC), rows: old.Core.rowsVisible({ prio: c.prio }), steps: old.Core.stepsShown(),
    chain: old.Core.selChain(), focus: old.Core.focusSet(),
    rk: Object.fromEntries(Object.entries(OC.df).map(([k, f]) => [k, old.Core.rkTxt(f)])),
    held: Object.fromEntries(OS.items.map((i: any) => [i.id, [!!old.Core.held(i.id), OC.isN(i.id) && old.Core.lateHeld(i.id), old.Core.lvlOf(i), old.Core.placedIn(i), old.Core.tasksUnder(i)]])),
  };
  const S = clone(plan);
  const v: ViewCtx = { sel: c.sel, selRel: c.selRel, focus: c.focus, flt: clone(c.flt), view: c.view, relHide: c.relHide, relPage: null };
  const R = cm.recalc(S, v), C: Computed = R.C, cv = { ...v, sel: R.sel, selRel: R.selRel, relHide: R.relHide };
  const { map, kids, ...rest }: Partial<Computed> = C;
  // core.js has no objective or feature dates (#557): C.gd is the port's alone.
  delete rest.gd;
  const newOut = {
    C: rest, map, kids, sel: R.sel, selRel: R.selRel, relHide: R.relHide,
    probe: probe(S, C), rows: cm.rowsVisible(S, C, { prio: c.prio }), steps: cm.stepsShown(C, cv.flt),
    chain: cm.selChain(C, cv.sel), focus: cm.focusSet(C, cv),
    rk: Object.fromEntries(Object.entries(C.df).map(([k, f]) => [k, cm.rkTxt(C, f)])),
    held: Object.fromEntries(S.items.map(i => [i.id, [!!cm.held(C, i.id), C.isN(i.id) && cm.lateHeld(C, i.id), cm.lvlOf(C, i), cm.placedIn(C, i), cm.tasksUnder(C, i)]])),
  };
  const m = idMap(S);
  return [canon(oldOut, m), canon(newOut, m)];
}

const NOF: Flt = { hide: [], compact: true };
const base: Case = { flt: NOF, sel: null, selRel: null, focus: null, view: 'map', relHide: null, prio: false };
const ASOF = '2026-12-03';

// ------------------------------------------------------------------ plans
const samplePlan = (): Plan => { const s = classic().Core.sample(); s.cal.asof = ASOF; return s };
const L = (id: string, type: Link['type'] = 'FS', lag = 0, st: Link['st'] = 'auto') => ({ id, type, lag, st, note: '' });
/** Old-format plan: string deps, missing fields, bad values, odd ids that norm() renames. */
const oldFormat = {
  title: '', items: [
    { id: 'o1', type: 'obj', name: 'Obj' },
    { id: 'f 1', type: 'feat', parent: 'o1', name: 'Feat', color: 'red', rel: 'rel one', deps: ['x<1>'] },
    { id: 't1', type: 'task', parent: 'f 1', name: 'A', status: 'weird', deps: ['t2', 't2', { id: 'm/1', type: 'XX', lag: 42 }], earliest: '3.7' },
    { id: 't2', type: 'task', parent: 'f 1', name: 'B', status: 'doing', due: '2026-11-01', startBy: 'soon', deps: [{ id: 't1', type: 'SS', lag: -20, nudge: { x: 5, q: 9, y: 2000 } }] },
    { id: 'm/1', type: 'ms', name: 'Gate', gate: '2', parent: 't1', status: 'done' },
    { id: 'x<1>', type: 'ext', name: 'Ext', status: 'nope', parent: 'f 1', due: '2026-12-10' },
    { id: 7, type: 'task', parent: 'f 1', name: 'Numeric id' },
    { id: 'bad', type: 'thing' }, null,
  ],
  releases: [{ id: 'rel one', name: 'R', status: 'bogus', gate: 3, due: '2026-12-20' }, { name: 'no id' }],
  prio: ['t2', 't2', 'zzz', 'm/1', 7], tl: { zoom: 'eons', only: false, open: 1 }, stepW: { '1': 120, '0': 5, x: 3, '2': -1 }, taskW: 9999,
  sync: { int: 'jira', scope: 'project = X' }, itemIds: 'key', view: 'gantt', cal: { asof: 'nope' },
};
/** Loops: a task cycle, a self-link, a milestone in a cycle, a feature linking its own task. */
const loops = core.norm({
  title: 'Loops', cal: { asof: ASOF }, releases: [], items: [
    { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F', deps: ['a', 'm'] },
    { id: 'a', type: 'task', parent: 'f', name: 'a', deps: ['b', 'a'] }, { id: 'b', type: 'task', parent: 'f', name: 'b', deps: ['c'] },
    { id: 'c', type: 'task', parent: 'f', name: 'c', deps: ['a', 'm'], status: 'blocked' },
    { id: 'm', type: 'ms', name: 'M', deps: ['c'] }, { id: 'x', type: 'ext', name: 'X', deps: ['x', 'b'] },
  ],
})!;
/** Every link type with positive and negative lag, blocked links, milestones and externals of every status, releases. */
const linky = core.norm({
  title: 'Links', cal: { asof: ASOF }, itemIds: 'key', ticketUrl: 'https://t.example/browse/',
  releases: [{ id: 'r1', name: 'R1', status: 'active', due: '2026-12-10', gate: 6 }, { id: 'r2', name: 'R2', status: 'released', due: '2026-11-01' }, { id: 'r3', name: 'R3', due: '2026-12-01' }],
  items: [
    { id: 'o', type: 'obj', name: 'O' }, { id: 'o2', type: 'obj', name: 'O2' },
    { id: 'f', type: 'feat', parent: 'o', name: 'F', rel: 'r1', key: 'F-1', deps: ['x2'] }, { id: 'g', type: 'feat', parent: 'o2', name: 'G', rel: 'r3' },
    { id: 'e', type: 'feat', parent: 'o2', name: 'Empty' },
    { id: 'a', type: 'task', parent: 'f', name: 'a', status: 'done', startBy: '2026-11-01', due: '2026-11-05', startedOn: '2026-11-03', doneOn: '2026-11-09', key: 'A-1' },
    { id: 'b', type: 'task', parent: 'f', name: 'b', deps: [L('a', 'SS', 2), L('m1', 'FS', -1)], status: 'doing', startBy: '2026-11-20', due: '2026-11-30' },
    { id: 'c', type: 'task', parent: 'f', name: 'c', deps: [L('b', 'FF', 1), L('x1', 'SF', 0)], rel: '-', startBy: '2026-11-25', due: '2026-12-20' },
    { id: 'd', type: 'task', parent: 'g', name: 'd', deps: [L('c', 'SF', -3, 'blocked'), L('x3', 'FS', 3)], due: '2026-12-02', startBy: '2026-11-28' },
    { id: 'h', type: 'task', parent: 'g', name: 'h', deps: [L('d', 'FS', 9)], status: 'done', doneOn: '2026-11-15', blocker: 'x' },
    { id: 'k', type: 'task', parent: 'g', name: 'k', blocker: ' waiting ', deps: [L('x4')], earliest: 5, rel: 'r1' },
    { id: 'm1', type: 'ms', name: 'M1', deps: ['a'], due: '2026-11-10' }, { id: 'm2', type: 'ms', name: 'M2', parent: 'g', deps: [L('d', 'SS')], due: '2026-11-29' },
    { id: 'm3', type: 'ms', name: 'M3', status: 'done', gate: 4 }, { id: 'm4', type: 'ms', name: 'M4', parent: 'o2', deps: ['k'], due: '2027-01-01' },
    { id: 'x1', type: 'ext', name: 'X1', status: 'delivered', due: '2026-11-15', doneOn: '2026-11-20', ref: 'https://x.example/1' },
    { id: 'x2', type: 'ext', name: 'X2', status: 'atrisk', due: '2026-12-30' }, { id: 'x3', type: 'ext', name: 'X3', status: 'blocked', due: '2026-11-30', gate: 3 },
    { id: 'x4', type: 'ext', name: 'X4', status: 'committed', due: '2026-12-25', parent: 'f' }, { id: 'x5', type: 'ext', name: 'X5', status: 'pending', ref: 'X-5' },
  ],
  prio: ['d', 'b', 'k'],
})!;
const empty = core.norm({ title: 'Empty', items: [], releases: [], cal: { asof: ASOF } })!;

const plans: [string, () => Plan][] = [
  ['sample', samplePlan], ['sample as of today', () => classic().Core.sample()], ['old format', () => classic().Core.norm(clone(oldFormat))],
  ['loops', () => loops], ['links and lag', () => linky], ['empty', () => empty], ['blank', () => classic().Core.blank()],
];

/** View states that exercise the filter, selection, release focus, every summary focus and Priority rows. */
function cases(p: Plan): [string, Case][] {
  const out: [string, Case][] = [['default', base], ['priority rows', { ...base, prio: true }]];
  for (const hide of [['done'], ['ready', 'doing', 'done'], ['waiting', 'blocked']]) for (const compact of [true, false]) out.push([`filter ${hide} ${compact}`, { ...base, flt: { hide, compact } }]);
  // Not 'waiting': the page counts a task behind a blocked link there (#816), the classic page as Blocked.
  for (const f of ['warn', 'bklink', 'ext', 'late', 'risk', 'blocked', 'ready', 'doing', 'done']) out.push(['focus ' + f, { ...base, focus: f }]);
  for (const it of p.items) out.push(['select ' + it.id, { ...base, sel: it.id, flt: { hide: ['done', 'ready'], compact: true } }]);
  for (const r of p.releases) {
    out.push(['release ' + r.id, { ...base, selRel: r.id, flt: { hide: ['done'], compact: true } }]);
    out.push(['hide the rest ' + r.id, { ...base, selRel: r.id, relHide: r.id }]);
    out.push(['hide the rest off the map ' + r.id, { ...base, selRel: r.id, relHide: r.id, view: 'grid' }]);
  }
  out.push(['gone selection', { ...base, sel: 'nope', selRel: 'gone', relHide: 'gone' }]);
  const collapsed = clone(p); for (const i of collapsed.items) if (i.type !== 'task') i.collapsed = true;
  return out;
}

describe('model matches core.js', () => {
  for (const [name, mkPlan] of plans) {
    const plan = mkPlan();
    test(name, () => {
      for (const [cn, c] of cases(plan)) {
        const [a, b] = both(plan, c);
        expect({ case: cn, ...b }).toEqual({ case: cn, ...a });
      }
      // Collapsed groups and sections only change rowsVisible().
      const col = clone(plan); col.msCollapsed = true; col.extCollapsed = true; for (const i of col.items) if (i.type === 'obj' || i.type === 'feat') i.collapsed = i.id.length % 2 === 0;
      const [a, b] = both(col, base);
      expect(b).toEqual(a);
    }, 60000);
  }

  test('norm() on raw and old-format plans', () => {
    const old = classic();
    for (const raw of [oldFormat, { items: [] }, { items: 'x' }, null, { title: 'x', items: [{ id: 'a b', type: 'task' }], releases: 'no', prio: 'no' }, samplePlan(), linky]) {
      const a = old.Core.norm(clone(raw)), b = core.norm(clone(raw));
      if (a === null) { expect(b).toBeNull(); continue }
      expect(canon(b, idMap(b!))).toEqual(canon(a, idMap(a)));
    }
  });

  test('sample() and blank()', () => {
    const old = classic();
    const a = old.Core.sample(), b = core.sample();
    expect(canon(b, idMap(b))).toEqual(canon(a, idMap(a)));
    const x = old.Core.blank(), y = core.blank();
    expect(canon(y, idMap(y))).toEqual(canon(x, idMap(x)));
  });

  test('date and text helpers', () => {
    const O = classic().Core;
    for (const n of [0, 19000, 20000, 20424, 20454, 20500, 21000]) {
      expect(noYear(core.fd(n))).toBe(O.fd(n)); expect(isoDay(n)).toBe(O.iso(n)); expect(noYear(core.fr(n, n + 3))).toBe(O.fr(n, n + 3)); expect(noYear(core.fr(n, n + 40))).toBe(O.fr(n, n + 40));
      for (const u of ['day', 'week', 'month', 'quarter', 'year']) { expect(core.uStart(n, u)).toBe(O.uStart(n, u)); expect(core.uNext(n, u)).toBe(O.uNext(n, u)); expect(core.uLabel(n, u, false)).toBe(O.uLabel(n, u, false)); expect(core.uLabel(n, u, true)).toBe(O.uLabel(n, u, true)) }
    }
    for (const v of ['2026-12-03', '2026-2-3', '', null, 'x', '1999-12-31']) { expect(core.dn(v)).toBe(O.dn(v)); expect(core.okd(v)).toBe(O.okd(v)) }
    for (const v of [3.6, -12, 'x', '4', null]) expect(core.clampLag(v)).toBe(O.clampLag(v));
    for (const l of [L('a', 'FS', 2), L('a', 'SF', -3, 'blocked'), L('a')]) { expect(core.tag(l)).toBe(O.tag(l)); expect(core.lagTxt(l)).toBe(O.lagTxt(l)) }
    // normNudge() is private in core.js; norm() of the old-format plan covers it. nzSig() is public.
    for (const n of [null, {}, { x: 3, y: -999 }, { a: 0, e: 4 }]) expect(core.nzSig(n)).toBe(O.nzSig(n));
    for (const u of ['https://a.b/c', 'javascript:x', ' http://x y', 'HTTP://OK']) expect(core.okUrl(u)).toBe(O.okUrl(u));
    expect(today()).toBe(O.todayIso());
  });

  test('ticket links', () => {
    const old = classic(); put(old, 'S', clone(linky));
    for (const it of linky.items) expect(core.tkUrl(linky, it)).toBe(old.Core.tkUrl(it));
  });

  test('prioPut()', () => {
    for (const [id, i] of [['d', 0], ['k', null], ['c', 5], ['b', 1]] as [string, number | null][]) {
      const old = classic(); put(old, 'S', clone(linky)); old.Core.recalc(); old.Core.prioPut(id, i);
      const S = clone(linky), C = cm.compute(S); cm.prioPut(S, C, id, i);
      expect(S.prio).toEqual(get(old, 'S').prio);
    }
  });
});

// ------------------------------------------------------------------ downloads
/** csvQ, csv and jiraCsv as written in actions.js, run in a classic context (the rest of actions.js needs the page). */
function classicExport() {
  const ctx = classic(), src = readFileSync(join(JS, 'actions.js'), 'utf8');
  const part = src.slice(src.indexOf('const csvQ='), src.indexOf('const ns={'));
  ctx.Import = { JMARK: ex.JMARK };
  vm.runInContext(part + ';this.__x={csv,jiraCsv,csvQ};', ctx);
  const size = readFileSync(join(JS, 'sizes.js'), 'utf8').match(/const exportText=.*;$/m)![0];
  vm.runInContext(size + ';this.__x.exportText=exportText;', ctx);
  return ctx;
}
describe('downloads match actions.js', () => {
  for (const [name, mkPlan] of plans) test(name, () => {
    const plan = mkPlan(), old = classicExport();
    put(old, 'S', clone(plan)); old.Core.recalc();
    const S = clone(plan), C = cm.recalc(S, { ...base, relPage: null }).C;
    // PI and Sprint (#336), Labels (#382) and Ticket key (#661) are columns the classic CSV doesn't have; the first three
    // are empty in these plans. The date columns' headers were renamed (#562); their cells are as before.
    // State (#816): a task only held up isn't called Blocked, as the classic page did.
    const rows = C.order.filter(t => C.eff[t.id] === 'blocked' && t.status !== 'blocked').reduce((s, t) => s.split('\n').map(l => l.startsWith(C.lbl[t.id]! + ',Task,') ? l.replace(ex.csvQ(cm.stateSay(C, t)), 'Blocked') : l).join('\n'), ex.csv(S, C));
    expect(rows.replace(/(,PI,Sprint,Labels,Ticket key|,,,,[^,"\n]*)$/gm, '').replace(',Target text or team,', ',Target,').replace(',Target start,Target end,Actual start,Actual end,', ',Start by,Due,Started,Done,')).toBe(old.__x.csv());
    // The Jira download gained five columns at the end (#661: the status's own name, sprint, PI, the actual dates), and
    // a description with no notes starts with a line break where the classic one got the formula guard's apostrophe.
    const more = new RegExp(`(,${ex.JIRA_MORE.join(',')}|(,[^,"\\r\\n]*){${ex.JIRA_MORE.length}})(?=\\r\\n|$)`, 'g');
    expect(ex.jiraCsv(S, C).replace(more, '').replaceAll(`"\n${ex.JMARK}`, `"'${ex.JMARK}`)).toBe(old.__x.jiraCsv());
    // The plan file holds the classic file's fields first, in its order and with its values, then the newer ones (#658).
    const mine = JSON.parse(ex.exportText(S)) as Record<string, unknown>, theirs = JSON.parse(old.__x.exportText()) as Record<string, unknown>;
    expect(Object.keys(mine).slice(0, Object.keys(theirs).length)).toEqual(Object.keys(theirs));
    expect(Object.fromEntries(Object.keys(theirs).map(k => [k, mine[k]]))).toEqual(theirs);
  }, 60000);
  test('csvQ()', () => {
    const old = classicExport();
    for (const v of ['=1+1', '-2', '-2+3', '- note', '+x', '@a', 'a,b', 'q"t', 'line\nbreak', '', null, 5, '\tx']) expect(ex.csvQ(v)).toBe(old.__x.csvQ(v));
  });
});

// ------------------------------------------------------------------ links
/** A seeded random number generator, so the routing cases are the same every run. */
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 } }
function port(r: () => number, row: number, v: boolean): links.Port {
  const c = row * 30 + 15, x = Math.round(r() * 800);
  return { x, y: c + (v ? 0 : Math.round((r() - .5) * 10)), c, d: r() < .5 ? 1 : -1, v, vd: 9, hh: 12, sl: 8, m: Math.round(r() * 40), row, ms: v && r() < .5 };
}
describe('links match links.js', () => {
  const O = classic().Links;
  test('route() and poly()', () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const a = port(r, Math.floor(r() * 10), r() < .2), b = port(r, Math.floor(r() * 10), r() < .2);
      const ln = { x: Math.round(r() * 9), y: Math.round((r() - .5) * 9), a: 3, b: -2 }, nz: Record<string, number> = r() < .5 ? { x: 20, y: -30, a: 5, b: 9, s: 4, e: -4 } : {}, M = Math.round(r() * 30);
      const A = O.route(clone(a), clone(b), clone(ln), 30, clone(nz), M), B = links.route(clone(a), clone(b), clone(ln), 30, clone(nz), M);
      expect(clone(B)).toEqual(clone(A));
      expect(links.poly(B.p)).toEqual(O.poly(A.p));
    }
  });
  test('fanOut(), laneOut(), xings() and tagAt()', () => {
    const r = rng(11);
    for (let k = 0; k < 30; k++) {
      const rts = Array.from({ length: 3 + Math.floor(r() * 8) }, () => ({ a: port(r, Math.floor(r() * 6), r() < .3), b: port(r, Math.floor(r() * 6), r() < .3) }));
      // Share some ends, so fanOut() has groups to spread.
      rts.forEach((t, i) => { if (i && r() < .4) { t.a = clone(rts[0]!.a) } });
      const ta = clone(rts), tb = clone(rts);
      O.fanOut(ta, 1, 9); links.fanOut(tb, 1, 9);
      expect(tb).toEqual(ta);
      const gx = (v: number) => [v - 40, v + 40, k % 3 ? 0 : 30], gy = (v: number) => [v - 12, v + 12];
      const mkTasks = (src: any[], route: any) => src.map(t => ({ ...t, ln: {}, R: route(t.a, t.b, {}, 30) }));
      const la = mkTasks(clone(ta), O.route), lb = mkTasks(clone(tb), links.route);
      O.laneOut(la, (t: any) => { t.R = O.route(t.a, t.b, t.ln, 30) }, 9, gx, gy);
      links.laneOut(lb as any, t => { t.R = links.route(t.a, t.b, t.ln, 30) }, 9, gx, gy);
      const strip = (x: any[]) => x.map(t => ({ ln: t.ln, p: t.R.p, ks: t.R.ks, bb: t.bb }));
      expect(strip(lb)).toEqual(strip(la));
      // xings() is private in links.js; laneOut()'s crossing counts above depend on it.
      const kinds = ['obj', 'feat', 'task', 'task', 'ms', 'task'], free = (row: number, x: number) => (row + Math.round(x)) % 3 !== 0, hit = (x: number, y: number) => (Math.round(x) + Math.round(y)) % 5 === 0 ? 1 : 0;
      for (const t of la.keys()) expect(links.tagAt(lb[t]!.R.p, 28, 30, kinds, free, hit)).toEqual(O.tagAt(la[t].R.p, 28, 30, kinds, free, hit));
    }
  });
});

// ------------------------------------------------------------------ item edits (editor footer, Move, Delete)
/** del, placeItem, move and prioMove as written in actions.js, with mut() running its edit in place. */
function classicItems() {
  const ctx = classic();
  script('item edits', () => {
    const src = readFileSync(join(JS, 'actions.js'), 'utf8'), part = src.slice(src.indexOf('function del('), src.indexOf('function go('));
    return 'var sel=null,view="map";function mut(f){f();Core.recalc()};function toast(){};' + part + ';this.__i={del,placeItem,move,prioMove};';
  }).runInContext(ctx);
  return ctx;
}
describe('item edits match actions.js', () => {
  for (const [name, mkPlan] of plans) test(name, () => {
    const plan = mkPlan(), m = idMap(plan);
    const run = (oldFn: (o: any) => void, newFn: (S: Plan, C: Computed) => void) => {
      const old = classicItems(); put(old, 'S', clone(plan)); old.Core.recalc(); oldFn(old);
      const S = clone(plan), C = cm.recalc(S, { ...base, relPage: null }).C; newFn(S, C);
      expect(canon(S, m)).toEqual(canon(get(old, 'S'), m));
    };
    for (const it of plan.items) {
      run(o => o.__i.del(it.id), S => { const p = it2.delPlan(S, it.id); it2.delApply(S, p.gone, p.back) });
      for (const dir of [-1, 1]) {
        run(o => o.__i.move(it.id, dir), (S, C) => { const o = it2.moveSib(S, C, it.id, dir); if (o) it2.placeItem(S, C, it.id, C.map[it.id]!.parent, o.id, dir > 0) });
        if (it.type === 'task') run(o => o.__i.prioMove(it.id, dir), (S, C) => { const at = it2.prioAt(S, C, it.id, dir); if (at !== undefined) it2.prioPut(S, C, it.id, at) });
      }
    }
  }, 60000);
});
