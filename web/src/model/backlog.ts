// The Backlog view (#377, #742): the plan's unfinished tasks, and the current sprint's done ones, as one ranked list, in
// a section per upcoming sprint and one for tasks without a sprint. The rank is the plan's priority list (S.prio, decision 27): ranked tasks first in its order,
// then the rest in plan order. Moving a task here edits S.prio and the task's sprint, nothing else.
import type { Computed, Item, Plan } from './types';

/** The section for tasks without a sprint. */
export const UNPLANNED = '';

/** Story points by where the work stands; blocked work counts as in progress (doing), and on its own in blocked. */
export interface SpSplit { todo: number; doing: number; done: number; blocked: number }
/** A section: its sprint (UNPLANNED for none), its tasks the filter shows, in rank order, and their story points
 * (shownSp). The rest covers all its tasks, filtered or not (#744): how many (n), their points in all (sp) and by status
 * category, how many have no points, and the team's available SP for the sprint from Capacity (null when unknown). */
export interface BkSection { sprint: string; tasks: Item[]; n: number; shownSp: number; sp: number; by: SpSplit; unest: number; cap: number | null }

/** The sprints the Backlog lays out and what each can take: the team Calendar's that haven't ended, in date order, and
 * their available SP. */
export interface BkCal { upcoming: readonly string[]; avail: Readonly<Record<string, number>> }

/** The tasks it lists: not done, or done in the current sprint `now` (#742), so that sprint reads complete; in the
 * plan's filter (C.fs) unless `all`; ranked ones first by rank, then the rest in plan order. */
export function backlogTasks(C: Computed, now: string | null = null, all = false): Item[] {
  return byRank(C, C.order.filter(t => t.type === 'task' && (t.status !== 'done' || !!now && t.sprint === now) && (all || !C.fs || C.fs.has(t.id))));
}

/** Tasks in rank order: ranked ones first by rank (S.prio), then the rest in the order given. */
export const byRank = (C: Computed, ts: readonly Item[]): Item[] =>
  [...ts.filter(t => C.rank[t.id]).sort((a, b) => C.rank[a.id]! - C.rank[b.id]!), ...ts.filter(t => !C.rank[t.id])];

/** The tasks in sections: each upcoming Calendar sprint (empty ones too, so there is somewhere to drag to), then any
 * other sprint a task names, in rank order of its first task, then the Backlog. `shown`: the ids
 * the filter shows (null: all); the sections and their sums don't depend on it, so a filter never hides that a sprint is
 * over its capacity. */
export function backlogSections(tasks: readonly Item[], cal: BkCal | null, shown: ReadonlySet<string> | null = null): BkSection[] {
  const out = new Map<string, BkSection>();
  const make = (sprint: string): BkSection => ({ sprint, tasks: [], n: 0, shownSp: 0, sp: 0, by: { todo: 0, doing: 0, done: 0, blocked: 0 }, unest: 0, cap: cal?.avail[sprint] ?? null });
  const sec = (s: string) => { let x = out.get(s); if (!x) { x = make(s); out.set(s, x) } return x };
  for (const s of cal?.upcoming ?? []) sec(s);
  const none = make(UNPLANNED);
  for (const t of tasks) {
    const x = t.sprint ? sec(t.sprint) : none, sp = t.sp ?? 0;
    if (!shown || shown.has(t.id)) { x.tasks.push(t); x.shownSp += sp }
    x.n++; x.sp += sp; if (t.sp === undefined) x.unest++;
    // A task's stored status is its category, whatever the plan's own statuses are called (#389).
    if (t.status === 'done') x.by.done += sp; else if (t.status === 'doing') x.by.doing += sp;
    else if (t.status === 'blocked') { x.by.doing += sp; x.by.blocked += sp } else x.by.todo += sp;
  }
  return [...out.values(), none];
}

/** Whether putting task id in section `to` before task `before` (null: its end) would leave the list as it is. */
export function backlogSame(list: readonly Item[], id: string, to: string, before: string | null): boolean {
  const t = list.find(x => x.id === id);
  if (!t || (t.sprint || UNPLANNED) !== to) return false;
  const sec = list.filter(x => (x.sprint || UNPLANNED) === to).map(x => x.id), i = sec.indexOf(id);
  return before === null ? i === sec.length - 1 : sec[i + 1] === before;
}

/** Puts task id in sprint `to` (UNPLANNED: none) just before task `before` of that section, or last in it (before null).
 * `list`: every task the Backlog has before the move, those a filter hides too, so none of them ends up below by
 * surprise; the tasks above it in the section are ranked too, if they weren't. Edits S in place; call inside mutate(). */
export function backlogPlace(S: Plan, C: Computed, list: readonly Item[], id: string, to: string, before: string | null) {
  const t = S.items.find(i => i.id === id);
  if (!t || t.type !== 'task') return;
  if (to) t.sprint = to; else delete t.sprint;
  rankPlace(S, C, list.filter(x => x.id !== id && (x.sprint || UNPLANNED) === to).map(x => x.id), id, before);
}

/** Adds new task `it` to the plan in section `to`, ranked last in it (as a drop at its end). Call inside mutate(). */
export function backlogAdd(S: Plan, C: Computed, list: readonly Item[], it: Item, to: string) {
  S.items.push(it);
  backlogPlace(S, C, list, it.id, to, null);
}

/** Ranks task id just before `before` in `sec` (the ids of a list in rank order, without id), or last in it (before null);
 * the tasks above it in sec are ranked too, if they weren't, so it lands where it was dropped. Edits S.prio in place; call
 * inside mutate(). */
export function rankPlace(S: Plan, C: Computed, sec: readonly string[], id: string, before: string | null) {
  const p0 = S.prio.filter(x => x !== id && C.rank[x]);
  if (before === null || !sec.includes(before)) {
    // The list's ranked tasks stay put and its unranked ones, which show after them, follow the last of those.
    const last = sec.findLast(x => C.rank[x]);
    p0.splice(last === undefined ? p0.length : p0.indexOf(last) + 1, 0, ...sec.filter(x => !C.rank[x]), id);
    S.prio = p0;
    return;
  }
  const k = sec.indexOf(before);
  const head = [...sec.slice(0, k), id], inHead = new Set(head);
  const p = p0;
  // Where the moved run goes: where its first ranked task was, else before the next ranked task of the section, else last.
  const anchor = head.find(x => x !== id && C.rank[x]) ?? (sec[k] !== undefined && C.rank[sec[k]] ? sec[k] : undefined);
  const at = anchor === undefined ? p.length : p.indexOf(anchor);
  const rest = p.filter(x => !inHead.has(x)), cut = p.slice(0, at).filter(x => !inHead.has(x)).length;
  rest.splice(cut, 0, ...head);
  S.prio = rest;
}
