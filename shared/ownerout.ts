// Tasks whose owner is out (#200), for the server and the page. Out means a whole day of PTO or Holiday; someone away
// for part of a day (OOO with times) is still in. A task is at risk when it isn't done and its dates, from today on,
// share a day with one of its owner's runs of days out. Pure functions, no I/O.
import type { DaySpec } from "./timeoff";

/** One person's working days out in a row, both ends included (weekends and holidays between them don't split it). */
export interface OutRun { person_id: number; start: string; end: string }

/** The runs of days out in one entry's days (each working day of it, in order). */
export function outRuns(person_id: number, days: readonly DaySpec[]): OutRun[] {
  const runs: OutRun[] = [];
  let open: OutRun | null = null;
  for (const d of days) {
    if (d.type === "ooo") { open = null; continue }
    if (open) open.end = d.day;
    else runs.push(open = { person_id, start: d.day, end: d.day });
  }
  return runs;
}

/** The dates a task counts on: from its start (started, else planned) to its due date, either alone when the other is
 * missing, else the sprint given (the current one), clipped to start no earlier than today. A task not done by its
 * due date counts on today. Null when it is done or has neither dates nor a sprint. */
export function taskSpan(t: { status: string; startBy: string; startedOn: string; due: string }, today: string,
  sprint: { start: string; end: string } | null): [string, string] | null {
  if (t.status === "done") return null;
  const a = t.startedOn || t.startBy, b = t.due;
  let from = a || b || sprint?.start, to = b || a || sprint?.end;
  if (!from || !to) return null;
  if (to < from) [from, to] = [to, from];
  // Not done after its dates: it runs on today.
  if (to < today) to = today;
  return [from < today ? today : from, to];
}

/** The first of the runs that shares a day with from–to. */
export const outIn = (runs: readonly OutRun[], from: string, to: string) => runs.find(r => r.start <= to && r.end >= from) ?? null;

/** The person a task's owner is: the one picked (ownerId), else one whose name or sign-in id is the owner text exactly. */
export function ownerOf<P extends { id: number; name: string; login: string }>(it: { owner: string; ownerId?: number }, people: readonly P[]): P | null {
  const o = it.owner.trim();
  return (it.ownerId !== undefined ? people.find(p => p.id === it.ownerId) : undefined)
    ?? (o ? people.find(p => p.name === o || p.login.toLowerCase() === o.toLowerCase()) : undefined) ?? null;
}
