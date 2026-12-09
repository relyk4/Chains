// The Board view (#374): the plan's tasks in one column per status, for one sprint or all, optionally in swimlanes by
// owner, feature or objective. Objectives and features show only as swimlanes; milestones and externals not at all.
import type { Computed, Item } from './types';

/** The columns, in board order: a task's own status (Item.status), never its computed one. */
export const BCOLS = ['todo', 'doing', 'blocked', 'done'] as const;
export type BCol = (typeof BCOLS)[number];
export const BCOL_NAME: Record<BCol, string> = { todo: 'Not started', doing: 'In progress', blocked: 'Blocked', done: 'Done' };
export type BLanes = 'none' | 'owner' | 'feat' | 'obj' | 'label';
/** The highest WIP limit a column takes. */
export const MAX_WIP = 999;

/** The Board's settings kept in the plan as a view field (VIEW_KEYS): its swimlanes and each column's WIP limit. */
export interface BoardCfg { lanes?: Exclude<BLanes, 'none'>; wip?: Partial<Record<BCol, number>> }

/** A stored Board setting as the page uses it; null when nothing is set. Anything unknown is dropped. */
export function normBoard(v: unknown): BoardCfg | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as { lanes?: unknown; wip?: Partial<Record<string, unknown>> };
  const out: BoardCfg = {};
  if (b.lanes === 'owner' || b.lanes === 'feat' || b.lanes === 'obj' || b.lanes === 'label') out.lanes = b.lanes;
  const wip: Partial<Record<BCol, number>> = {};
  for (const c of BCOLS) { const n = Math.floor(Number(b.wip?.[c])); if (n > 0) wip[c] = Math.min(n, MAX_WIP) }
  if (Object.keys(wip).length) out.wip = wip;
  return out.lanes || out.wip ? out : null;
}

/** The sprint pick: every task, or the tasks without a sprint; else a sprint's name. */
export const ALL = '', NO_SPRINT = '-';

/** The sprints to pick from: the team Calendar's, in date order, then names only tasks carry, in plan order. */
export function sprintNames(C: Computed, cal: readonly string[] | null): string[] {
  const out = new Set(cal ?? []);
  for (const t of C.order) if (t.sprint) out.add(t.sprint);
  return [...out];
}

/** The tasks the Board shows: the filter's (C.fs), in the sprint picked, in plan order. */
export function boardTasks(C: Computed, sprint: string): Item[] {
  return C.order.filter(t => t.type === 'task' && (!C.fs || C.fs.has(t.id)) && (sprint === ALL || (sprint === NO_SPRINT ? !t.sprint : t.sprint === sprint)));
}

export interface BLane { id: string; name: string; cells: Record<BCol, Item[]>; n: number }
const NONE_NAME: Record<BLanes, string> = { none: '', owner: 'No owner', feat: 'No feature', obj: 'No objective', label: 'No label' };
/** The nearest ancestor of a type, or null. */
function up(C: Computed, n: Item, type: 'feat' | 'obj'): Item | null {
  for (let p = n.parent ? C.map[n.parent] : undefined; p; p = p.parent ? C.map[p.parent] : undefined) if (p.type === type) return p;
  return null;
}
/** A task's column. */
export const colOf = (t: Item): BCol => (BCOLS as readonly string[]).includes(t.status) ? t.status as BCol : 'todo';

/** The tasks in swimlanes, each split into the columns. One lane for 'none'. Owners go A to Z, features and objectives
 * in plan order; the lane for tasks without one comes last. Lanes without tasks are left out. */
export function boardLanes(C: Computed, ts: readonly Item[], by: BLanes): BLane[] {
  const lanes = new Map<string, BLane>();
  let none: BLane | null = null;
  const mkLane = (id: string, name: string): BLane => ({ id, name, cells: { todo: [], doing: [], blocked: [], done: [] }, n: 0 });
  for (const t of ts) {
    let lane: BLane;
    const g = by === 'feat' || by === 'obj' ? up(C, t, by) : null, key = by === 'owner' ? t.owner.trim() : by === 'label' ? t.labels?.[0] ?? '' : g?.id ?? '';
    if (by === 'none') lane = none ??= mkLane('all', '');
    else if (!key) lane = none ??= mkLane('-', NONE_NAME[by]);
    else {
      const id = (by === 'owner' ? 'o:' : by === 'label' ? 'l:' : 'g:') + (by === 'label' ? key.toLowerCase() : key);
      lane = lanes.get(id) ?? mkLane(id, by === 'owner' || by === 'label' ? key : `${C.lbl[g!.id] ?? ''} ${g!.name || 'Untitled'}`.trim());
      lanes.set(id, lane);
    }
    lane.cells[colOf(t)].push(t); lane.n++;
  }
  const out = [...lanes.values()];
  if (by === 'owner' || by === 'label') out.sort((a, b) => a.name.localeCompare(b.name));
  return none ? [...out, none] : out;
}

/** Each column's tasks across every lane, for its count and WIP limit. */
export function colCounts(lanes: readonly BLane[]): Record<BCol, number> {
  const c = { todo: 0, doing: 0, blocked: 0, done: 0 };
  for (const l of lanes) for (const k of BCOLS) c[k] += l.cells[k].length;
  return c;
}

/** The column one step left (-1) or right (1) of col; null past either end. */
export const stepCol = (col: BCol, d: -1 | 1): BCol | null => BCOLS[BCOLS.indexOf(col) + d] ?? null;
