// Custom statuses per plan (#389): a plan may rename the task statuses and add its own, each in one of the four fixed
// categories. A task's stored `status` stays its category (todo, doing, blocked, done), so every computation, export
// and old reader keeps working; `st` names which of the category's statuses it is, absent for the category's first.
import type { Item, Plan } from './types';

export type StCat = 'todo' | 'doing' | 'blocked' | 'done';
export const ST_CATS: [StCat, string][] = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
/** One of a plan's task statuses: its id (the category's own for the four defaults), name and category. */
export interface PStatus { id: string; name: string; cat: StCat }
/** The most statuses a plan has, and the longest name. */
export const MAX_ST = 20, ST_NAME = 40;

/** The four every plan without its own list has, one per category, in board order. */
export const DEF_ST: readonly PStatus[] = [
  { id: 'todo', name: 'Not started', cat: 'todo' }, { id: 'doing', name: 'In progress', cat: 'doing' },
  { id: 'blocked', name: 'Blocked', cat: 'blocked' }, { id: 'done', name: 'Done', cat: 'done' },
];
const isCat = (v: unknown): v is StCat => ST_CATS.some(c => c[0] === v);

/** The plan's statuses in order: its own, or the four defaults. */
export const statuses = (S: Pick<Plan, 'statuses'>): readonly PStatus[] => S.statuses ?? DEF_ST;

/** A stored list made whole: ids kept to [\w-]{1,64} (sid), names trimmed and unique in any case, at most MAX_ST, and
 * every category with at least one status (its default added at the end otherwise). undefined when nothing usable is
 * stored or the list is the defaults, so such a plan stores nothing. */
export function normStatuses(v: unknown, sid: (x: unknown) => string): PStatus[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: PStatus[] = [], ids = new Set<string>(), names = new Set<string>();
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>, name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, ST_NAME) : '';
    if (!o.id || !name || !isCat(o.cat)) continue;
    const id = sid(o.id), k = name.toLowerCase();
    if (ids.has(id) || names.has(k)) continue;
    ids.add(id); names.add(k); out.push({ id, name, cat: o.cat });
    if (out.length === MAX_ST) break;
  }
  if (!out.length) return undefined;
  for (const d of DEF_ST) if (!out.some(s => s.cat === d.cat)) out.push(ids.has(d.id) ? { ...d, id: d.id + '-' + out.length } : { ...d });
  return JSON.stringify(out) === JSON.stringify(DEF_ST) ? undefined : out;
}

/** A task's status: its `st` when the plan has it in the task's category, else the category's first. */
export function stOf(L: readonly PStatus[], it: Pick<Item, 'status' | 'st'>): PStatus {
  const own = it.st ? L.find(s => s.id === it.st && s.cat === it.status) : undefined;
  return own ?? L.find(s => s.cat === it.status) ?? L.find(s => s.cat === 'todo') ?? DEF_ST[0]!;
}

/** How many of the plan's tasks have status id. */
export const stUsed = (S: Pick<Plan, 'items'>, L: readonly PStatus[], id: string) => S.items.filter(it => it.type === 'task' && stOf(L, it).id === id).length;
/** The first name given twice, in any case; undefined when all differ. */
export const stDupName = (names: readonly string[]) => names.find((n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) !== i);
/** A category no status in rows has (every task needs somewhere to go), as [category, its name]; undefined when none. */
export const stMissingCat = (rows: readonly Pick<PStatus, 'cat'>[]) => ST_CATS.find(([c]) => !rows.some(r => r.cat === c));

/** Keeps only `st` that names a status of the task's category other than its first (the stored default). */
export function tidySt(L: readonly PStatus[], it: Item) {
  if (it.st === undefined) return;
  if (it.type !== 'task' || stOf(L, it).id !== it.st || L.find(s => s.cat === it.status)?.id === it.st) delete it.st;
}

/** Sets a task's status by id: its category goes in `status`, the status itself in `st` (absent for the first). The
 * caller stamps the dates for the category (stampStatus). Returns the category, or null for an id the plan hasn't. */
export function putSt(L: readonly PStatus[], it: Item, id: string): StCat | null {
  const s = L.find(x => x.id === id); if (!s) return null;
  it.status = s.cat; it.st = s.id; tidySt(L, it);
  return s.cat;
}

/** The status, by name in any case, of a tracker status name (a Jira workflow status); undefined when none has it. */
export const stByName = (L: readonly PStatus[], name: string) => { const k = name.trim().toLowerCase(); return k ? L.find(s => s.name.toLowerCase() === k) : undefined };

/** Replaces the plan's list. Each task keeps the status it had (by id), so reordering moves no task; a status whose
 * category changed takes its tasks along; a removed one's tasks take their category's first. */
export function setStatuses(S: Plan, rows: readonly PStatus[]) {
  const was = statuses(S), had = new Map(S.items.filter(it => it.type === 'task').map(it => [it, stOf(was, it).id]));
  const next = normStatuses(rows, x => String(x));
  if (next) S.statuses = next; else delete S.statuses;
  const L = statuses(S);
  for (const [it, id] of had) if (!putSt(L, it, id)) { delete it.st; tidySt(L, it) }
}
