// Auto-schedule suggestion (#408): start-by and due dates for the plan's open tasks from their estimates, their owners'
// time and their dependencies, as a preview the PM accepts (one Undo step) or discards; nothing changes until then.
// Pure, so it is tested without a page.
//
// - A task takes ceil(SP ÷ SP per day) working days; one without SP keeps the working days its dates span, else one.
// - Working days are Monday to Friday, less the owner's days out (OOO data, #200) when known.
// - An owner works on one task at a time, in priority order (the priority list, then the outline); unowned tasks
//   don't wait for anyone.
// - A link holds a task the way its type says: finish-to-start (FS) starts after the other finishes, SS starts no
//   earlier, FF and SF finish no earlier than it finishes or starts. A link to a feature or objective is to its tasks; to
//   an open milestone or external item, to its due date. A link's lag is in map steps, not days, so it is left out.
// - Done tasks stay as they are. A task in progress keeps its start and finishes its estimate from there (today at the
//   earliest); one not started starts today at the earliest.
import { isoDay, weekday } from '../../../shared/dates';
import { dn } from './core';
import { tasksUnder } from './compute';
import type { Computed, Item, Plan } from './types';

/** One task's dates now and as suggested (YYYY-MM-DD, '' for none). */
export interface Suggestion { id: string; startBy: [string, string]; due: [string, string] }
export interface Schedule {
  /** The open tasks whose dates would change, in priority order. */
  changes: Suggestion[];
  /** When the last open task would finish, and when the latest due date is now (day numbers; null for none). */
  finish: number | null; was: number | null;
  /** Open tasks without SP or both dates, given one day. */
  guessed: number;
}

export interface ScheduleOpts {
  today: number; spPerDay: number;
  /** The days (day numbers) a task's owner is out; none when not known. */
  outFor?: (t: Item) => ReadonlySet<number>;
}

const NONE: ReadonlySet<number> = new Set();

export function suggestSchedule(C: Computed, o: ScheduleOpts): Schedule {
  const tasks = C.order, idx = new Map(tasks.map((t, i) => [t.id, i]));
  const prio = (t: Item) => (C.rank[t.id] ? C.rank[t.id]! : 1e9 + idx.get(t.id)!);
  const outs = new Map<string, ReadonlySet<number>>(tasks.map(t => [t.id, o.outFor?.(t) ?? NONE]));
  const work = (d: number, t: Item) => weekday(d) < 5 && !outs.get(t.id)!.has(d);
  const next = (d: number, t: Item) => { while (!work(d, t)) d++; return d };
  /** The last day of n working days from start (a working day). */
  const finishOf = (start: number, n: number, t: Item) => { let d = start; for (let c = 1; c < n; c++) d = next(d + 1, t); return d };
  let guessed = 0;
  const days = (t: Item) => {
    if ((t.sp ?? 0) > 0) return Math.max(1, Math.ceil(t.sp! / o.spPerDay));
    const a = dn(t.startBy), b = dn(t.due);
    if (a !== null && b !== null && b >= a) { let n = 0; for (let d = a; d <= b; d++) if (weekday(d) < 5) n++; return Math.max(1, n) }
    guessed++;
    return 1;
  };
  const span = new Map<string, [number, number]>();
  for (const t of tasks) if (t.status === 'done') { const f = dn(t.doneOn) ?? dn(t.due) ?? o.today - 1; span.set(t.id, [dn(t.startedOn) ?? dn(t.startBy) ?? f, f]) }
  // What holds a task: [type, the other's start and finish] for tasks, or a fixed day for an open milestone or external.
  const holds = (t: Item) => C.links(t).flatMap(l => {
    const n = C.map[l.id];
    if (!n) return [];
    if (n.type === 'ms' || n.type === 'ext') { const d = dn(n.due); return !C.done(n.id) && d !== null ? [{ type: l.type, ids: [] as string[], day: d }] : [] }
    return [{ type: l.type, ids: tasksUnder(C, n).map(x => x.id).filter(id => id !== t.id), day: null as number | null }];
  });
  const free = new Map<string, number>(), owner = (t: Item) => (t.ownerId !== undefined ? '#' + t.ownerId : t.owner.trim().toLowerCase());
  let open = tasks.filter(t => t.status !== 'done').sort((a, b) => prio(a) - prio(b));
  while (open.length) {
    // The first task in priority order whose linked tasks are all placed; with a loop of links, the first anyway.
    const t = open.find(x => holds(x).every(h => h.ids.every(id => span.has(id) || !open.some(y => y.id === id)))) ?? open[0]!;
    open = open.filter(x => x !== t);
    const n = days(t), who = owner(t), hs = holds(t);
    let start = t.status === 'doing' ? dn(t.startedOn) ?? dn(t.startBy) ?? o.today : o.today;
    const fin = (s: number) => finishOf(s, n, t);
    for (const h of hs) for (const [ps, pf] of h.ids.length ? h.ids.flatMap(id => (span.has(id) ? [span.get(id)!] : [])) : [[h.day!, h.day!] as [number, number]]) {
      if (h.type === 'FS') start = Math.max(start, pf + 1);
      else if (h.type === 'SS') start = Math.max(start, ps);
    }
    if (t.status !== 'doing' && who) start = Math.max(start, free.get(who) ?? start);
    start = next(start, t);
    // Finish-to-finish and start-to-finish move the start on until the finish is late enough.
    const late = hs.flatMap(h => (h.type === 'FF' || h.type === 'SF' ? (h.ids.length ? h.ids.flatMap(id => (span.has(id) ? [span.get(id)![h.type === 'FF' ? 1 : 0]] : [])) : [h.day!]) : []));
    const need = Math.max(-Infinity, ...late);
    while (fin(start) < need) start = next(start + 1, t);
    const end = t.status === 'doing' ? Math.max(fin(start), next(o.today, t)) : fin(start);
    span.set(t.id, [start, end]);
    if (who) free.set(who, Math.max(free.get(who) ?? 0, end + 1));
  }
  const openTasks = tasks.filter(t => t.status !== 'done').sort((a, b) => prio(a) - prio(b));
  const changes = openTasks.flatMap((t): Suggestion[] => {
    const [a, b] = span.get(t.id)!, s = isoDay(a), d = isoDay(b);
    return s === t.startBy && d === t.due ? [] : [{ id: t.id, startBy: [t.startBy, s], due: [t.due, d] }];
  });
  const dues = openTasks.map(t => dn(t.due)).filter((d): d is number => d !== null);
  return { changes, finish: openTasks.length ? Math.max(...openTasks.map(t => span.get(t.id)![1])) : null, was: dues.length ? Math.max(...dues) : null, guessed };
}

/** Puts the suggested dates on the tasks. Call inside mutate(), so accepting is one Undo step. */
export function applySchedule(S: Plan, changes: readonly Suggestion[]): void {
  const by = new Map(changes.map(c => [c.id, c]));
  for (const t of S.items) { const c = by.get(t.id); if (c) { t.startBy = c.startBy[1]; t.due = c.due[1] } }
}
