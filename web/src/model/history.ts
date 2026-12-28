// Item history (#378): what each item's status, story points and sprint were at past moments, replayed backwards from
// the plan now through the change log (/api/plans/<id>/changes), so no second history store is needed. A deleted item
// comes back with what the log last said about it, else what the baseline version (one saved before the replay's
// first moment) had. Pure, so the replay is tested without a page.
import { BCOL_NAME } from './board';
import type { Item, ItemType } from './types';

/** A change log row as the server sends it; old and new are the History texts ("In progress", "5", "Sprint 4"). */
export interface LogRow { id: number; ts: number; item_id: string; item_type: string; item_name: string; field: string; old: string; new: string }

/** The History line of a sprint renamed on the Calendar (#746): one for the plan, old name to new, as every item followed. */
export const RENAMED = 'Sprint renamed';
/** What a sprint's name back at `since` (epoch seconds) is now, by the renames in `rows` (newest first) since. */
export function sprintNow(rows: readonly LogRow[], since: number): (name: string) => string {
  const now = new Map<string, string>();
  for (const r of together(rows)) {
    if (r[0]!.ts < since) break;
    if (r[0]!.field === RENAMED) renamed(now, r);
  }
  return n => now.get(n) ?? n;
}
/** The rows one by one, but sprints renamed in one save together: two may have swapped names. */
function together(rows: readonly LogRow[]): LogRow[][] {
  const out: LogRow[][] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && r.field === RENAMED && last[0]!.field === RENAMED && last[0]!.ts === r.ts) last.push(r); else out.push([r]);
  }
  return out;
}
/** Goes back past one save's renames: before it each sprint had r.old, and r.new was no name of it. */
function renamed(now: Map<string, string>, rs: LogRow[]) {
  const to = rs.map(r => now.get(r.new) ?? r.new);
  for (const r of rs) now.delete(r.new);
  rs.forEach((r, i) => now.set(r.old, to[i]!));
}
/** The rows with every sprint under its name now, and the base's items from before them all. */
function followed(rows: readonly LogRow[], base: readonly Item[]): { rows: readonly LogRow[]; base: readonly Item[] } {
  if (!rows.some(r => r.field === RENAMED)) return { rows, base };
  const now = new Map<string, string>(), is = (n: string) => now.get(n) ?? n, out: LogRow[] = [];
  for (const rs of together(rows)) {
    const r = rs[0]!;
    if (r.field === RENAMED) renamed(now, rs);
    else out.push(r.field === 'Sprint' ? { ...r, old: is(r.old), new: is(r.new) } : r);
  }
  return { rows: out, base: base.map(n => (n.sprint && now.has(n.sprint) ? { ...n, sprint: is(n.sprint) } : n)) };
}

/** What an item was at one moment. */
export interface ItemState { id: string; type: ItemType; name: string; status: string; sp?: number; sprint: string; team: string }

const STATUS_KEY: Record<string, string> = Object.fromEntries(Object.entries(BCOL_NAME).map(([k, v]) => [v, k]));
export const TYPE_KEY: Record<string, ItemType> = { objective: 'obj', feature: 'feat', task: 'task', milestone: 'ms', external: 'ext' };

const of = (n: Item): ItemState => ({ id: n.id, type: n.type, name: n.name, status: n.status, sp: n.sp, sprint: n.sprint ?? '', team: n.team });

/** Puts one row's value (its old or new text) on a state; false for a field the replay doesn't follow. */
function put(s: ItemState, field: string, v: string): boolean {
  if (field === 'Status') s.status = STATUS_KEY[v] ?? v;
  else if (field === 'Story points') s.sp = v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v);
  else if (field === 'Sprint') s.sprint = v;
  else if (field === 'Name') s.name = v;
  else if (field === 'Team') s.team = v;
  else return false;
  return true;
}

/** Each deleted item as it was when deleted: the baseline's copy, then every later row's new value, oldest first. */
function atDeletion(rows: readonly LogRow[], base: readonly Item[]): Map<string, ItemState> {
  const gone = new Map<string, ItemState>(), was = new Map(base.map(n => [n.id, n]));
  // Only plan items: a deleted release, decision, RAID or roadmap entry (#397) is no task.
  for (const r of rows) if (r.field === 'Deleted' && (r.item_type === '' || Object.hasOwn(TYPE_KEY, r.item_type))) gone.set(r.item_id, { id: r.item_id, type: TYPE_KEY[r.item_type] ?? 'task', name: r.item_name, status: 'todo', sprint: '', team: '' });
  if (!gone.size) return gone;
  for (const [id, s] of gone) { const b = was.get(id); if (b) gone.set(id, { ...of(b), name: s.name }) }
  // rows come newest first; a deletion row seen marks the rows after it (older) as the item's own history.
  const seen = new Set<string>(), done = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = gone.get(r.item_id);
    if (!s) continue;
    if (r.field === 'Deleted') { seen.add(r.item_id); continue }
    if (r.field === 'Created') { seen.delete(r.item_id); continue }
    if (!seen.has(r.item_id)) continue;
    const f = done.get(r.item_id) ?? new Set<string>();
    if (!f.has(r.field) && put(s, r.field, r.new)) f.add(r.field);
    done.set(r.item_id, f);
  }
  return gone;
}

/** The items' states at each moment in `at` (epoch seconds, oldest first), from `items` now and the change log `rows`
 * (newest first, as the server lists them, reaching back to at least at[0]). was: a version's items from before
 * at[0], for deleted items the log says little about. A sprint renamed since goes by its name now throughout. */
export function statesAt(items: readonly Item[], log: readonly LogRow[], at: readonly number[], was: readonly Item[] = []): Map<string, ItemState>[] {
  const { rows, base } = followed(log, was);
  const cur = new Map(items.map(n => [n.id, of(n)])), gone = atDeletion(rows, base);
  const out: Map<string, ItemState>[] = new Array<Map<string, ItemState>>(at.length);
  let r = 0;
  for (let k = at.length - 1; k >= 0; k--) {
    for (; r < rows.length && rows[r]!.ts >= at[k]!; r++) {
      const row = rows[r]!;
      if (row.field === 'Created') cur.delete(row.item_id);
      // Items a plan was made or imported with have no Created row of their own.
      else if (row.field === 'Plan created') cur.clear();
      else if (row.field === 'Deleted') { const g = gone.get(row.item_id); if (g) cur.set(g.id, { ...g }) }
      else { const s = cur.get(row.item_id); if (s) { const c = { ...s }; if (put(c, row.field, row.old)) cur.set(c.id, c) } }
    }
    out[k] = new Map(cur);
  }
  return out;
}
