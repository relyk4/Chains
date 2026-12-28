// Flow metrics (#383): cumulative flow by status, cycle and lead time, and throughput per week, all from the plan's
// change log (History) replayed through history.ts; nothing new is stored. Tasks only: they carry the four statuses.
// Pure, so every number is tested without a page.
import { dayNum, isoDay, weekday } from '../../../shared/dates';
import { BCOLS, type BCat } from './board';
import { statesAt, type ItemState, type LogRow } from './history';
import type { Item } from './types';

const DAY = 86400;

/** A task done now, with when it was created, first started and last finished (epoch seconds; null when the log
 * doesn't say: made before the log began, or done without going through In progress). */
export interface FlowTask { id: string; name: string; team: string; created: number | null; started: number | null; done: number }

/** The plan's done tasks with their times from the change log (newest first). A task whose finish isn't in the log
 * (done when the plan was made or imported) is left out. */
export function flowTasks(items: readonly Item[], rows: readonly LogRow[]): FlowTask[] {
  const t = new Map<string, { created: number | null; started: number | null; done: number | null }>();
  for (const n of items) if (n.type === 'task' && n.status === 'done') t.set(n.id, { created: null, started: null, done: null });
  // Oldest first, so the first start and the last finish win.
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!, x = t.get(r.item_id);
    if (!x) continue;
    if (r.field === 'Created') x.created = r.ts;
    else if (r.field === 'Status' && r.new === 'In progress') x.started ??= r.ts;
    else if (r.field === 'Status' && r.new === 'Done') x.done = r.ts;
  }
  return items.flatMap(n => { const x = t.get(n.id); return x && x.done !== null ? [{ id: n.id, name: n.name || 'Untitled', team: n.team, created: x.created, started: x.started, done: x.done }] : [] });
}

/** Days from a to b, to one decimal. */
export const daysBetween = (a: number, b: number) => Math.round((b - a) / DAY * 10) / 10;

/** The p-th percentile (0–100) of `xs` by nearest rank; null for none. */
export function percentile(xs: readonly number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(p / 100 * s.length) - 1)]!;
}

/** The average finished per whole week, to one decimal; null when no week is whole. */
export function perWeek(weeks: readonly FlowWeek[]): number | null {
  const w = weeks.filter(x => !x.part);
  return w.length ? Math.round(w.reduce((s, x) => s + x.n, 0) / w.length * 10) / 10 : null;
}

/** Each day from `from` to `to` (YYYY-MM-DD), inclusive. */
export function dayRange(from: string, to: string): string[] {
  const a = dayNum(from), b = dayNum(to), out: string[] = [];
  if (a === null || b === null) return out;
  for (let d = a; d <= b; d++) out.push(isoDay(d));
  return out;
}

export type FlowCounts = Record<BCat, number>;

/** Cumulative flow: how many tasks were in each status at the end of each day, for the tasks `keep` accepts.
 * dayStart: when a day starts (the page's time zone; tests pass UTC). */
export function cumulativeFlow(items: readonly Item[], rows: readonly LogRow[], days: readonly string[], dayStart: (day: string) => number,
  keep: (s: ItemState) => boolean = () => true, base: readonly Item[] = []): FlowCounts[] {
  const at = days.map(d => dayStart(isoDay(dayNum(d)! + 1)));
  return statesAt(items, rows, at, base).map(m => {
    const c: FlowCounts = { todo: 0, doing: 0, blocked: 0, done: 0 };
    for (const s of m.values()) if (s.type === 'task' && keep(s) && (BCOLS as readonly string[]).includes(s.status)) c[s.status as BCat]++;
    return c;
  });
}

/** A week's finished tasks. part: its working days aren't all in the range, or not all over yet. */
export interface FlowWeek { week: string; n: number; part?: true }

/** Throughput: tasks finished in each week (Monday first) from the first Monday on or after `from` to `to`; `done` is
 * each task's finish day. A part week at the start would read as a dip, so it is left out; one at the end is marked. */
export function throughput(done: readonly string[], from: string, to: string, day: string): FlowWeek[] {
  const f = dayNum(from), b = dayNum(to);
  if (f === null || b === null) return [];
  const a = f + (7 - weekday(f)) % 7, out: FlowWeek[] = [], full = Math.min(b, dayNum(day)! - 1);
  for (let w = a; w <= b; w += 7) out.push({ week: isoDay(w), n: 0, ...(w + 4 > full ? { part: true } : {}) });
  for (const d of done) {
    const n = dayNum(d);
    if (n === null || n < a || n > b) continue;
    out[Math.floor((n - a) / 7)]!.n++;
  }
  return out;
}
