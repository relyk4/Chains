// What an item's own map shows (#754): its direct links or its whole chain, as rows in the map's order and the steps they
// span. A feature or objective stands for its tasks.
import { downOf, rowsVisible, tasksUnder, upOf } from './compute';
import type { Computed, Item, Plan } from './types';

/** More rows than this start out cut short. */
export const MAP_ROWS = 12;
export interface ItemRows {
  rows: Item[];
  /** Rows left out by the cut. */
  more: number;
  /** The first to the last step the rows reach. */
  steps: number[];
  /** How much is upstream and downstream of it, over the whole chain. */
  up: number; down: number;
}

/** whole: the chain, else only what it is linked to directly. all: every row; otherwise at most MAP_ROWS of them, its own
 * and the directly linked ones before the rest. */
export function itemRows(S: Plan, C: Computed, it: Item, whole: boolean, all: boolean): ItemRows {
  const own = it.type === 'ms' || it.type === 'ext' ? [it] : tasksUnder(C, it), base = new Set(own.map(n => n.id));
  const up = upOf(C, base), down = downOf(C, base); for (const id of base) { up.delete(id); down.delete(id) }
  const near = new Set(base); for (const n of own) { for (const l of C.links(n)) near.add(l.id); for (const d of C.succ[n.id] ?? []) near.add(d) }
  const show = whole ? new Set([...base, ...up, ...down]) : near;
  // The map's order, with every row open and no filter: a row shows only with its parents, so they are kept for the walk.
  const keep = new Set(show);
  for (const id of show) for (let p = C.map[C.map[id]?.parent ?? '']; p; p = C.map[p.parent ?? '']) keep.add(p.id);
  const full = rowsVisible(S, { ...C, fs: null, hr: null }, { col: new Set(), keep }).filter((r): r is Item => show.has(r.id));
  let rows = full;
  if (!all && full.length > MAP_ROWS) {
    const rank = (r: Item) => base.has(r.id) ? 0 : near.has(r.id) ? 1 : 2;
    const pick = new Set([...full].sort((a, b) => rank(a) - rank(b)).slice(0, MAP_ROWS).map(r => r.id));
    rows = full.filter(r => pick.has(r.id));
  }
  // A milestone or external sits on the gate after its step, so gate 0 needs no step before the first.
  const at = rows.map(r => Math.max(1, C.step[r.id]!)), lo = Math.min(...at), n = at.length ? Math.max(...at) - lo + 1 : 0;
  return { rows, more: full.length - rows.length, steps: Array.from({ length: n }, (_, i) => lo + i), up: up.size, down: down.size };
}
