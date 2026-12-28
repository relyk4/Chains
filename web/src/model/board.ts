// The Board view (#374): the plan's tasks in one column per status, for one sprint or all, optionally in swimlanes by
// owner, feature or objective. Objectives and features show only as swimlanes; milestones and externals not at all.
import { byRank, rankPlace } from './backlog';
import { stampStatus } from './core';
import type { Computed, Item, Plan } from './types';
import { DEF_ST, MAX_ST, stOf, type PStatus } from './statuses';

/** A column: one of the plan's statuses (#389) by id, in their order; a task's own status, never its computed one. */
export type BCol = string;
/** The four status categories in Board order, and their names (a plan's own statuses, #389, refine them). */
export const BCOLS = ['todo', 'doing', 'blocked', 'done'] as const;
export type BCat = (typeof BCOLS)[number];
export const BCOL_NAME: Record<BCat, string> = { todo: 'Not started', doing: 'In progress', blocked: 'Blocked', done: 'Done' };
export type BLanes = 'none' | 'owner' | 'feat' | 'obj' | 'label';
/** The highest WIP limit a column takes. */
export const MAX_WIP = 999;

/** The Board's settings kept in the plan as a view field (VIEW_KEYS): its swimlanes, and per column (by status id) a
 * WIP limit, a colour (a hex, as features keep theirs), and whether it is hidden or collapsed. A column's name and
 * order are its status's (S.statuses), never kept here. */
export interface BoardCfg { lanes?: Exclude<BLanes, 'none'>; wip?: Record<BCol, number>; color?: Record<BCol, string>; hidden?: BCol[]; collapsed?: BCol[] }
const okCol = (c: string) => /^[\w-]{1,64}$/.test(c);
const cols = (v: unknown): BCol[] => Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && okCol(c)))].slice(0, MAX_ST) : [];

/** A stored Board setting as the page uses it; null when nothing is set. Anything unknown is dropped. */
export function normBoard(v: unknown): BoardCfg | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as { lanes?: unknown; wip?: Partial<Record<string, unknown>>; color?: Partial<Record<string, unknown>>; hidden?: unknown; collapsed?: unknown };
  const out: BoardCfg = {};
  if (b.lanes === 'owner' || b.lanes === 'feat' || b.lanes === 'obj' || b.lanes === 'label') out.lanes = b.lanes;
  // Keyed by status id; a limit on a status since removed is kept harmlessly until the plan has it again.
  const wip: Record<BCol, number> = {};
  for (const [c, v] of Object.entries(b.wip && typeof b.wip === 'object' ? b.wip : {}).slice(0, MAX_ST)) { const n = Math.floor(Number(v)); if (okCol(c) && n > 0) wip[c] = Math.min(n, MAX_WIP) }
  if (Object.keys(wip).length) out.wip = wip;
  const color: Record<BCol, string> = {};
  for (const [c, v] of Object.entries(b.color && typeof b.color === 'object' ? b.color : {}).slice(0, MAX_ST)) if (okCol(c) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) color[c] = v.toLowerCase();
  if (Object.keys(color).length) out.color = color;
  const hidden = cols(b.hidden), collapsed = cols(b.collapsed);
  if (hidden.length) out.hidden = hidden;
  if (collapsed.length) out.collapsed = collapsed;
  return Object.keys(out).length ? out : null;
}

/** The sprint pick: every task, or the tasks without a sprint; else a sprint's name. */
export const ALL = '', NO_SPRINT = '-';

/** The sprints to pick from: the team Calendar's, in date order, then names only tasks carry, in plan order. */
export function sprintNames(C: Computed, cal: readonly string[] | null): string[] {
  const out = new Set(cal ?? []);
  for (const t of C.order) if (t.sprint) out.add(t.sprint);
  return [...out];
}

/** The tasks the Board shows: the filter's (C.fs), in the sprint picked, in rank order (S.prio, as the Backlog), then
 * plan order. */
export function boardTasks(C: Computed, sprint: string): Item[] {
  return byRank(C, C.order.filter(t => t.type === 'task' && (!C.fs || C.fs.has(t.id)) && (sprint === ALL || (sprint === NO_SPRINT ? !t.sprint : t.sprint === sprint))));
}

/** A swimlane; item: the objective or feature it is (lanes by feature or objective), for its own dates (#557). */
export interface BLane { id: string; name: string; cells: Record<BCol, Item[]>; n: number; item?: string }
const NONE_NAME: Record<BLanes, string> = { none: '', owner: 'No owner', feat: 'No feature', obj: 'No objective', label: 'No label' };
/** The nearest ancestor of a type, or null. */
function up(C: Computed, n: Item, type: 'feat' | 'obj'): Item | null {
  for (let p = n.parent ? C.map[n.parent] : undefined; p; p = p.parent ? C.map[p.parent] : undefined) if (p.type === type) return p;
  return null;
}
/** A task's column: its status's id. */
export const colOf = (L: readonly PStatus[], t: Item): BCol => stOf(L, t).id;

/** The tasks in swimlanes, each split into the columns. One lane for 'none'. Owners go A to Z, features and objectives
 * in plan order; the lane for tasks without one comes last. Lanes without tasks are left out. */
export function boardLanes(C: Computed, ts: readonly Item[], by: BLanes, L: readonly PStatus[] = DEF_ST): BLane[] {
  const lanes = new Map<string, BLane>();
  let none: BLane | null = null;
  const mkLane = (id: string, name: string): BLane => ({ id, name, cells: Object.fromEntries(L.map(s => [s.id, []])), n: 0 });
  for (const t of ts) {
    let lane: BLane;
    const g = by === 'feat' || by === 'obj' ? up(C, t, by) : null, key = by === 'owner' ? t.owner.trim() : by === 'label' ? t.labels?.[0] ?? '' : g?.id ?? '';
    if (by === 'none') lane = none ??= mkLane('all', '');
    else if (!key) lane = none ??= mkLane('-', NONE_NAME[by]);
    else {
      const id = (by === 'owner' ? 'o:' : by === 'label' ? 'l:' : 'g:') + (by === 'label' ? key.toLowerCase() : key);
      lane = lanes.get(id) ?? mkLane(id, by === 'owner' || by === 'label' ? key : `${C.lbl[g!.id] ?? ''} ${g!.name || 'Untitled'}`.trim());
      if (g) lane.item = g.id;
      lanes.set(id, lane);
    }
    lane.cells[colOf(L, t)]!.push(t); lane.n++;
  }
  const out = [...lanes.values()];
  if (by === 'owner' || by === 'label') out.sort((a, b) => a.name.localeCompare(b.name));
  else if (by === 'feat' || by === 'obj') {
    // Plan order (#606): features as C.feats lists them, objectives as the plan's root does; never the tasks' rank.
    const pos = new Map((by === 'feat' ? C.feats : C.kids.root ?? []).map((g, i) => [g.id, i]));
    out.sort((a, b) => (pos.get(a.item!) ?? 0) - (pos.get(b.item!) ?? 0));
  }
  return none ? [...out, none] : out;
}

/** Each column's tasks across every lane, for its count and WIP limit. */
export function colCounts(lanes: readonly BLane[], L: readonly PStatus[] = DEF_ST): Record<BCol, number> {
  const c: Record<BCol, number> = Object.fromEntries(L.map(s => [s.id, 0]));
  for (const l of lanes) for (const s of L) c[s.id]! += l.cells[s.id]?.length ?? 0;
  return c;
}

/** The column one step left (-1) or right (1) of col; null past either end. */
export const stepCol = (L: readonly PStatus[], col: BCol, d: -1 | 1): BCol | null => { const i = L.findIndex(s => s.id === col); return i < 0 ? null : L[i + d]?.id ?? null };

/** The columns shown: the plan's statuses, in their order, less the hidden ones. */
export const shownCols = (L: readonly PStatus[], b: BoardCfg | undefined): PStatus[] => L.filter(s => !b?.hidden?.includes(s.id));

/** Drops task id into column `col` at `at` of `cell` (its tasks as shown, without id): sets its status if the column
 * is another, and ranks it (S.prio) only when `at` is given and its place would differ from where it lands anyway. Call inside
 * mutate(). */
export function boardPlace(S: Plan, C: Computed, L: readonly PStatus[], cell: readonly string[], id: string, col: BCol, at: number | null) {
  const t = S.items.find(x => x.id === id);
  if (!t || t.type !== 'task') return;
  if (stOf(L, t).id !== col) stampStatus(t, col, L);
  const pos = new Map(C.order.map((x, i) => [x.id, i]));
  const own = byRank(C, [...cell, id].map(x => C.map[x]!).filter(Boolean).sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0)));
  if (at !== null && own.findIndex(x => x.id === id) !== at) rankPlace(S, C, cell, id, cell[at] ?? null, true);
}
