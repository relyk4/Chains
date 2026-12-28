// The Backlog view (#377): the plan's unfinished tasks as one ranked list, in a section per upcoming sprint and one for
// tasks without a sprint. The rank is the plan's priority list (S.prio, decision 27): ranked tasks first in its order,
// then the rest in plan order. Moving a task here edits S.prio and the task's sprint, nothing else.
import type { Computed, Item, Plan } from './types';

/** The section for tasks without a sprint. */
export const UNPLANNED = '';

/** A section: its sprint (UNPLANNED for none), its tasks in rank order, their story points, and the team's available
 * SP for the sprint from Capacity (null when unknown). */
export interface BkSection { sprint: string; tasks: Item[]; sp: number; cap: number | null }

/** The sprints the Backlog lays out and what each can take: the team Calendar's that haven't ended, in date order, and
 * their available SP. */
export interface BkCal { upcoming: readonly string[]; avail: Readonly<Record<string, number>> }

/** The tasks it lists: not done, in the plan's filter (C.fs), ranked ones first by rank, then the rest in plan order. */
export function backlogTasks(C: Computed): Item[] {
  return byRank(C, C.order.filter(t => t.type === 'task' && t.status !== 'done' && (!C.fs || C.fs.has(t.id))));
}

/** Tasks in rank order: ranked ones first by rank (S.prio), then the rest in the order given. */
export const byRank = (C: Computed, ts: readonly Item[]): Item[] =>
  [...ts.filter(t => C.rank[t.id]).sort((a, b) => C.rank[a.id]! - C.rank[b.id]!), ...ts.filter(t => !C.rank[t.id])];

/** The tasks in sections: each upcoming Calendar sprint (empty ones too, so there is somewhere to drag to), then any
 * other sprint a task names, in rank order of its first task, then Unplanned. */
export function backlogSections(tasks: readonly Item[], cal: BkCal | null): BkSection[] {
  const out = new Map<string, BkSection>();
  const sec = (s: string) => { let x = out.get(s); if (!x) { x = { sprint: s, tasks: [], sp: 0, cap: cal?.avail[s] ?? null }; out.set(s, x) } return x };
  for (const s of cal?.upcoming ?? []) sec(s);
  const none: BkSection = { sprint: UNPLANNED, tasks: [], sp: 0, cap: null };
  for (const t of tasks) { const x = t.sprint ? sec(t.sprint) : none; x.tasks.push(t); x.sp += t.sp ?? 0 }
  return [...out.values(), none];
}

/** Whether putting task id in section `to` before task `before` (null: its end) would leave the list as it is. */
export function backlogSame(list: readonly Item[], id: string, to: string, before: string | null): boolean {
  const t = list.find(x => x.id === id);
  if (!t || (t.sprint || UNPLANNED) !== to) return false;
  const sec = list.filter(x => (x.sprint || UNPLANNED) === to).map(x => x.id), i = sec.indexOf(id);
  return before === null ? i === sec.length - 1 : sec[i + 1] === before;
}

/** Puts task id in sprint `to` (UNPLANNED: none) just before task `before` of that section, as the list shows it
 * (`list`: backlogTasks before the move); the tasks above it in the section are ranked too, if they weren't, so it
 * lands where it was dropped. At the section's end (before null) only it is ranked, after the section's last ranked
 * task. Edits S in place; call inside mutate(). */
export function backlogPlace(S: Plan, C: Computed, list: readonly Item[], id: string, to: string, before: string | null) {
  const t = S.items.find(i => i.id === id);
  if (!t || t.type !== 'task') return;
  if (to) t.sprint = to; else delete t.sprint;
  rankPlace(S, C, list.filter(x => x.id !== id && (x.sprint || UNPLANNED) === to).map(x => x.id), id, before);
}

/** Ranks task id just before `before` in `sec` (the ids of a list as shown, in rank order, without id); the tasks above
 * it in sec are ranked too, if they weren't, so it lands where it was dropped. At the end (before null) only it is
 * ranked, after sec's last ranked task (decision 125); with `all`, sec's unranked tasks are ranked above it, so it is
 * last there too (the Board, #841). Edits S.prio in place; call inside mutate(). */
export function rankPlace(S: Plan, C: Computed, sec: readonly string[], id: string, before: string | null, all = false) {
  const p0 = S.prio.filter(x => x !== id && C.rank[x]);
  if (before === null || !sec.includes(before)) {
    const last = sec.findLast(x => C.rank[x]);
    p0.splice(last === undefined ? p0.length : p0.indexOf(last) + 1, 0, ...(all ? sec.filter(x => !C.rank[x]) : []), id);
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
