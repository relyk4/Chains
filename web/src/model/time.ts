// Time tracking (#401): a task's original estimate, logged time and remaining time, in hours, with rollups for a
// feature, objective or release. Pure, so norm(), the Grid, the editors and the tests share it.
import { tasksUnder } from './compute';
import type { Computed, Item } from './types';

export type TimeKey = 'est' | 'logged' | 'left';
export const TIME_KEYS: TimeKey[] = ['est', 'logged', 'left'];
/** Whether a column key is one of the time columns. */
export const isTime = (k: string): k is TimeKey => k === 'est' || k === 'logged' || k === 'left';
export const TIME_LBL: Record<TimeKey, string> = { est: 'Estimate', logged: 'Logged', left: 'Remaining' };
/** The most hours one field holds. */
export const MAX_HRS = 99999;
/** Stored hours: a number from 0 to MAX_HRS, kept to two decimals. */
export const okHrs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_HRS;
export const roundHrs = (n: number) => Math.round(n * 100) / 100;
/** Typed hours ("6", "1.5", "4h"); '' for blank; null when not a number of hours in range. */
export function parseHrs(text: string): number | '' | null {
  const t = text.trim().replace(/\s*h(ours?|rs?)?$/i, '');
  if (!t) return '';
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return okHrs(n) ? roundHrs(n) : null;
}
/** Why typed text can't be hours for k; '' when it can, blank included. */
export const hrsWhy = (k: TimeKey, text: string) => parseHrs(text) === null ? `${TIME_LBL[k]} is a number of hours from 0 to ${MAX_HRS}, or blank for none.` : '';
/** Hours as shown: 6h, 1.5h, 0h. */
export const hrs = (n: number) => `${roundHrs(n)}h`;
/** Remaining time: as set, else the estimate less what's logged (never below 0); 0 once done; undefined with neither. */
export function leftOf(it: Item): number | undefined {
  if (it.status === 'done') return it.left !== undefined || it.est !== undefined ? 0 : undefined;
  if (it.left !== undefined) return it.left;
  return it.est === undefined ? undefined : Math.max(0, roundHrs(it.est - (it.logged ?? 0)));
}
/** A task's value for one column: remaining is worked out, the others as stored. */
export const timeOf = (it: Item, k: TimeKey) => k === 'left' ? leftOf(it) : it[k];
export interface TimeSum { est: number; logged: number; left: number; n: number }
/** Totals over tasks; n counts the tasks with any time set (0: show nothing). */
export function timeSum(ts: Item[]): TimeSum {
  const s: TimeSum = { est: 0, logged: 0, left: 0, n: 0 };
  for (const t of ts) {
    if (t.type !== 'task') continue;
    const l = leftOf(t); if (t.est === undefined && t.logged === undefined && l === undefined) continue;
    s.n++; s.est += t.est ?? 0; s.logged += t.logged ?? 0; s.left += l ?? 0;
  }
  s.est = roundHrs(s.est); s.logged = roundHrs(s.logged); s.left = roundHrs(s.left);
  return s;
}
/** Totals in words: "40h estimated, 12h logged, 30h remaining"; '' with no time set. */
export const sumTxt = (s: TimeSum) => s.n ? `${hrs(s.est)} estimated, ${hrs(s.logged)} logged, ${hrs(s.left)} remaining` : '';

// Per computed plan: every feature's and objective's totals, made once and shared by the Grid's cells and sort.
const rolled = new WeakMap<Computed, Map<string, TimeSum>>();
/** A feature's or objective's task totals; the map is built on first use for this C. */
export function rollup(C: Computed, it: Item): TimeSum {
  let m = rolled.get(C);
  if (!m) { m = new Map(); rolled.set(C, m) }
  let s = m.get(it.id);
  if (!s) { s = timeSum(tasksUnder(C, it)); m.set(it.id, s) }
  return s;
}
