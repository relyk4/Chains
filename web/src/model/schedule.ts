// Auto-schedule suggestion (#408): start-by and due dates for the plan's open tasks from their estimates, their owners'
// time and their dependencies, as a preview the PM accepts (one Undo step) or discards; nothing changes until then.
// Pure, so it is tested without a page.
//
// - A task takes ceil(SP ÷ SP per day) working days; one without SP keeps the working days its dates span, else one.
// - Working days are Monday to Friday less team holidays, and less the owner's days out (OOO data, #200) when known.
//   Team holidays are the federal ones (computed, so known without a sign-in, #593) with the admins' changes when known.
// - An owner works on one task at a time, in priority order (the priority list, then the outline); unowned tasks
//   don't wait for anyone.
// - A link holds a task the way its type says: finish-to-start (FS) starts after the other finishes, SS starts no
//   earlier, FF and SF finish no earlier than it finishes or starts. A link to a feature or objective is to its tasks; to
//   an open milestone or external item, to its due date. A link's lag is in map steps, not days, so it is left out.
// - Done tasks stay as they are. A task in progress keeps its start and finishes its estimate from there (today at the
//   earliest); one not started starts today at the earliest.
import { holidays, isWorkday, isoDay, type HolidayOverrides } from '../../../shared/dates';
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
  /** The admins' changes to the federal holidays (off for everyone); none when not known. */
  holidayChanges?: HolidayOverrides;
  /** The days (day numbers) a task's owner is out; none when not known. */
  outFor?: (t: Item) => ReadonlySet<number>;
}

const NONE: ReadonlySet<number> = new Set();

export function suggestSchedule(C: Computed, o: ScheduleOpts): Schedule {
  const tasks = C.order, idx = new Map(tasks.map((t, i) => [t.id, i]));
  const prio = (t: Item) => (C.rank[t.id] ? C.rank[t.id]! : 1e9 + idx.get(t.id)!), byPrio = (a: Item, b: Item) => prio(a) - prio(b);
  const outs = new Map<string, ReadonlySet<number>>(tasks.map(t => [t.id, o.outFor?.(t) ?? NONE]));
  const offByYear = new Map<number, ReadonlySet<string>>();
  const workday = (d: number) => {
    const s = isoDay(d), y = +s.slice(0, 4);
    let off = offByYear.get(y);
    if (!off) offByYear.set(y, off = new Set(holidays(y, o.holidayChanges).map(h => h.date)));
    return isWorkday(s, off);
  };
  const work = (d: number, t: Item) => workday(d) && !outs.get(t.id)!.has(d);
  const next = (d: number, t: Item) => { while (!work(d, t)) d++; return d };
  /** The last day of n working days from start (a working day). */
  const finishOf = (start: number, n: number, t: Item) => { let d = start; for (let c = 1; c < n; c++) d = next(d + 1, t); return d };
  let guessed = 0;
  const days = (t: Item) => {
    if ((t.sp ?? 0) > 0) return Math.max(1, Math.ceil(t.sp! / o.spPerDay));
    const a = dn(t.startBy), b = dn(t.due);
    if (a !== null && b !== null && b >= a) { let n = 0; for (let d = a; d <= b; d++) if (workday(d)) n++; return Math.max(1, n) }
    guessed++;
    return 1;
  };
  const span = new Map<string, [number, number]>();
  for (const t of tasks) if (t.status === 'done') { const f = dn(t.doneOn) ?? dn(t.due) ?? o.today - 1; span.set(t.id, [dn(t.startedOn) ?? dn(t.startBy) ?? f, f]) }
  const open = tasks.filter(t => t.status !== 'done'), isOpen = new Set(open.map(t => t.id));
  // What holds each open task: the tasks a link names (a feature's or objective's tasks), or the fixed day of an open
  // milestone or external item.
  const holds = new Map(open.map(t => [t.id, C.links(t).flatMap(l => {
    const n = C.map[l.id];
    if (!n) return [];
    if (n.type === 'ms' || n.type === 'ext') { const d = dn(n.due); return !C.done(n.id) && d !== null ? [{ type: l.type, ids: [] as string[], day: d }] : [] }
    return [{ type: l.type, ids: tasksUnder(C, n).map(x => x.id).filter(id => id !== t.id), day: null as number | null }];
  })]));
  // Ready queue: a task is ready once every open task holding it is placed.
  const waits = new Map<string, number>(), after = new Map<string, string[]>();
  for (const t of open) {
    const pre = new Set(holds.get(t.id)!.flatMap(h => h.ids.filter(id => isOpen.has(id))));
    waits.set(t.id, pre.size);
    for (const id of pre) { const a = after.get(id); if (a) a.push(t.id); else after.set(id, [t.id]) }
  }
  const free = new Map<string, number>(), owner = (t: Item) => (t.ownerId !== undefined ? '#' + t.ownerId : t.owner.trim().toLowerCase());
  const place = (t: Item) => {
    const n = days(t), who = owner(t), hs = holds.get(t.id)!, doing = t.status === 'doing';
    let start = doing ? dn(t.startedOn) ?? dn(t.startBy) ?? o.today : o.today;
    const fin = (s: number) => finishOf(s, n, t);
    if (!doing) {
      for (const h of hs) for (const [ps, pf] of h.ids.length ? h.ids.flatMap(id => (span.has(id) ? [span.get(id)!] : [])) : [[h.day!, h.day!] as [number, number]]) {
        if (h.type === 'FS') start = Math.max(start, pf + 1);
        else if (h.type === 'SS') start = Math.max(start, ps);
      }
      if (who) start = Math.max(start, free.get(who) ?? start);
    }
    start = next(start, t);
    if (!doing) {
      // Finish-to-finish and start-to-finish move the start on until the finish is late enough.
      const late = hs.flatMap(h => (h.type === 'FF' || h.type === 'SF' ? (h.ids.length ? h.ids.flatMap(id => (span.has(id) ? [span.get(id)![h.type === 'FF' ? 1 : 0]] : [])) : [h.day!]) : []));
      const need = Math.max(-Infinity, ...late);
      while (fin(start) < need) start = next(start + 1, t);
    }
    const end = doing ? Math.max(fin(start), next(o.today, t)) : fin(start);
    span.set(t.id, [start, end]);
    if (who) free.set(who, Math.max(free.get(who) ?? 0, end + 1));
    for (const id of after.get(t.id) ?? []) waits.set(id, waits.get(id)! - 1);
  };
  // Work already in progress is booked onto its owner first; then the rest, the first ready one in priority order, or
  // with a loop of links the first one left.
  const left = new Set(open.sort(byPrio).map(t => t.id));
  for (const t of open) if (t.status === 'doing') { place(t); left.delete(t.id) }
  while (left.size) {
    let pick: Item | undefined;
    for (const id of left) if (!waits.get(id)) { pick = C.map[id]; break }
    pick ??= C.map[left.values().next().value!]!;
    place(pick); left.delete(pick.id);
  }
  const changes = open.flatMap((t): Suggestion[] => {
    const [a, b] = span.get(t.id)!, s = isoDay(a), d = isoDay(b);
    return s === t.startBy && d === t.due ? [] : [{ id: t.id, startBy: [t.startBy, s], due: [t.due, d] }];
  });
  const dues = open.map(t => dn(t.due)).filter((d): d is number => d !== null);
  return { changes, finish: open.length ? Math.max(...open.map(t => span.get(t.id)![1])) : null, was: dues.length ? Math.max(...dues) : null, guessed };
}

/** Puts the suggested dates on the tasks. Call inside mutate(), so accepting is one Undo step. */
export function applySchedule(S: Plan, changes: readonly Suggestion[]): void {
  const by = new Map(changes.map(c => [c.id, c]));
  for (const t of S.items) { const c = by.get(t.id); if (c) { t.startBy = c.startBy[1]; t.due = c.due[1] } }
}
