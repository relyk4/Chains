// The Portfolio page (#379): several plans' objectives, features and releases on one timeline, each with its rollup
// progress and late flags, computed per plan exactly as the plan's own views compute them; objectives and features
// with their own Start and Due (#557) too.
import { dn } from './core';
import { featsOf, planCalc, tasksUnder, tlDates } from './compute';
import { grpFlagT, grpLate, grpRisk, grpSet } from './grpDates';
import type { Computed, Item, Plan } from './types';

/** An objective's or feature's own dates (#557), as its plan has them: Start and Due (day numbers, null unset), whether
 * it is late or at risk by them, and its flag in words (grpFlagT, '' for none). */
export interface PfOwn { sb: number | null; due: number | null; late: boolean; risk: boolean; flag: string }

/** A row's date flags, as LateFlag shows them: the worst of the open tasks it rolls up. */
export interface PfFlags { od?: number; ls?: number; rk?: number }
export interface PfRow extends PfFlags {
  id: string; kind: 'obj' | 'feat' | 'rel'; name: string;
  /** The span on the timeline (day numbers); both null without dates, equal for a release's one day. */
  a: number | null; b: number | null;
  done: number; total: number;
  /** Its own Start and Due, only when it has either, so a plan without them reads as before. */
  own?: PfOwn;
}
export interface PfPlan extends PfFlags { id: string; name: string; done: number; total: number; pct: number; rows: PfRow[] }
export interface Portfolio { plans: PfPlan[]; lo: number | null; hi: number | null }

/** The axis labels between two day numbers: every month's first day, or fewer when more than `most` months would show
 * (every 3rd or 6th, then whole years). `year` marks the first label and each January. */
export function pfMonths(lo: number, hi: number, most = 120): { at: number; month: number; year: number | null }[] {
  const d = new Date(lo * 864e5), y0 = d.getUTCFullYear(), n = (hi - lo) / 30.4, out: { at: number; month: number; year: number | null }[] = [];
  const step = n <= most ? 1 : n <= most * 3 ? 3 : n <= most * 6 ? 6 : 12 * Math.ceil(n / 12 / most);
  for (let i = 0; ; i += step) {
    const at = Date.UTC(y0, i, 1) / 864e5;
    if (at > hi) return out;
    if (at < lo) continue;
    const m = new Date(at * 864e5), month = m.getUTCMonth();
    out.push({ at, month, year: !out.length || !month ? m.getUTCFullYear() : null });
  }
}

const span = (ds: number[]): [number | null, number | null] => ds.length ? [Math.min(...ds), Math.max(...ds)] : [null, null];

function flags(C: Computed, ts: readonly Item[]): PfFlags {
  const f: PfFlags = {};
  for (const t of ts) {
    if (C.done(t.id)) continue;
    const d = C.df[t.id];
    if (!d) continue;
    for (const k of ['od', 'ls', 'rk'] as const) { const v = d[k]; if (v && v > (f[k] ?? 0)) f[k] = v }
  }
  return f;
}

function itemRow(C: Computed, n: Item, kind: 'obj' | 'feat'): PfRow {
  const ts = tasksUnder(C, n), [a, b] = span(tlDates(C, n)), g = C.gd[n.id];
  const r: PfRow = { id: n.id, kind, name: n.name || 'Untitled', a, b, done: ts.filter(t => C.done(t.id)).length, total: ts.length, ...flags(C, ts) };
  if (g && grpSet(g)) r.own = { sb: g.sb, due: g.due, late: grpLate(g), risk: grpRisk(g), flag: grpFlagT(C, g) };
  return r;
}

/** One plan's rows: each objective, its features under it, then the releases. */
export function pfPlan(id: string, name: string, S: Plan): PfPlan {
  const C = planCalc(S), rows: PfRow[] = [];
  for (const o of S.items.filter(i => i.type === 'obj')) {
    rows.push(itemRow(C, o, 'obj'));
    for (const f of featsOf(C, o)) rows.push(itemRow(C, f, 'feat'));
  }
  for (const x of C.rel) {
    const d = x.due ?? dn(x.r.target);
    rows.push({ id: x.r.id, kind: 'rel', name: x.r.name || 'Untitled release', a: d, b: d, done: x.done, total: x.ts.length,
      ...(x.od ? { od: x.od } : {}), ...(x.rk ? { rk: x.rk } : {}) });
  }
  const ts = S.items.filter(i => i.type === 'task'), done = ts.filter(t => C.done(t.id)).length;
  return { id, name: name || S.title, done, total: ts.length, pct: ts.length ? Math.round(done * 100 / ts.length) : 0, rows, ...flags(C, ts) };
}

/** The plans in the order given, and the span of every row's dates, its own Start and Due included (null when none has
 * any). */
export function portfolio(list: readonly { id: string; name: string; S: Plan }[]): Portfolio {
  const plans = list.map(p => pfPlan(p.id, p.name, p.S));
  const ds = plans.flatMap(p => p.rows.flatMap(r => [r.a, r.b, r.own?.sb ?? null, r.own?.due ?? null].filter((d): d is number => d !== null)));
  const [lo, hi] = span(ds);
  return { plans, lo, hi };
}
