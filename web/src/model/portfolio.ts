// The Portfolio page (#379): several plans' objectives, features and releases on one timeline, each with its rollup
// progress and late flags, computed per plan exactly as the plan's own views compute them.
import { dn } from './core';
import { featsOf, planCalc, tasksUnder, tlDates } from './compute';
import type { Computed, Item, Plan } from './types';

/** A row's date flags, as LateFlag shows them: the worst of the open tasks it rolls up. */
export interface PfFlags { od?: number; ls?: number; rk?: number }
export interface PfRow extends PfFlags {
  id: string; kind: 'obj' | 'feat' | 'rel'; name: string;
  /** The span on the timeline (day numbers); both null without dates, equal for a release's one day. */
  a: number | null; b: number | null;
  done: number; total: number;
}
export interface PfPlan extends PfFlags { id: string; name: string; done: number; total: number; pct: number; rows: PfRow[] }
export interface Portfolio { plans: PfPlan[]; lo: number | null; hi: number | null }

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
  const ts = tasksUnder(C, n), [a, b] = span(tlDates(C, n));
  return { id: n.id, kind, name: n.name || 'Untitled', a, b, done: ts.filter(t => C.done(t.id)).length, total: ts.length, ...flags(C, ts) };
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

/** The plans in the order given, and the span of every row's dates (null when none has any). */
export function portfolio(list: readonly { id: string; name: string; S: Plan }[]): Portfolio {
  const plans = list.map(p => pfPlan(p.id, p.name, p.S));
  const ds = plans.flatMap(p => p.rows.flatMap(r => (r.a === null || r.b === null ? [] : [r.a, r.b])));
  const [lo, hi] = span(ds);
  return { plans, lo, hi };
}
