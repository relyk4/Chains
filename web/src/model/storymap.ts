// The Story map view (#406, #484): the plan's features as user activities across (grouped under their objectives, the
// backbone) and slices down, by release or by sprint, each cell holding the feature's tasks in that slice in plan order.
// Moving a card writes back its feature (parent), its slice (rel or sprint) and its place among the feature's tasks, in
// one plan edit.
import type { Computed, Item, Plan } from './types';

/** What the rows slice the tasks by. */
export type SmSlice = 'rel' | 'sprint';
/** The Story map's settings kept in the plan as a view field (VIEW_KEYS): the slices and the compact cards. */
export interface StoryCfg { slice?: 'sprint'; dense?: true }

/** A stored Story map setting as the page uses it; null when nothing is set. Anything unknown is dropped. */
export function normStory(v: unknown): StoryCfg | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as { slice?: unknown; dense?: unknown }, out: StoryCfg = {};
  if (s.slice === 'sprint') out.slice = 'sprint';
  if (s.dense === true) out.dense = true;
  return out.slice || out.dense ? out : null;
}

/** A slice row; id '' is the row for tasks in no release or sprint. A sprint row's id is its name (decision on #336). */
export interface SmRow { id: string; name: string; n: number; done: number; sp: number; spDone: number }
export interface SmCol { feat: Item; obj: Item | null; n: number; done: number }
export interface StoryMap { cols: SmCol[]; rows: SmRow[]; cell: (feat: string, row: string) => Item[]; groups: { obj: Item | null; n: number }[] }

/** The cell's container id for the drag layer: feature and slice. */
export const smKey = (feat: string, row: string) => feat + '\n' + row;

/** The map; `sprints` are the sprint names in order (sprintNames), used when slicing by sprint. */
export function storyMap(S: Plan, C: Computed, slice: SmSlice = 'rel', sprints: readonly string[] = []): StoryMap {
  const cols: SmCol[] = [], groups: { obj: Item | null; n: number }[] = [];
  for (const o of S.items.filter(i => i.type === 'obj')) {
    const fs = (C.kids[o.id] ?? []).filter(f => f.type === 'feat');
    if (!fs.length) continue;
    groups.push({ obj: o, n: fs.length });
    for (const f of fs) cols.push({ feat: f, obj: o, n: 0, done: 0 });
  }
  // Features with no objective above them (an imported plan may have some) go under "Other features".
  const other = S.items.filter(f => f.type === 'feat' && C.map[f.parent ?? '']?.type !== 'obj');
  if (other.length) { groups.push({ obj: null, n: other.length }); for (const f of other) cols.push({ feat: f, obj: null, n: 0, done: 0 }) }
  const rows: SmRow[] = [...(slice === 'sprint' ? sprints.map(n => ({ id: n, name: n })) : S.releases.map(r => ({ id: r.id, name: r.name || 'Untitled release' }))),
    { id: '', name: slice === 'sprint' ? 'No sprint' : 'No release' }].map(r => ({ ...r, n: 0, done: 0, sp: 0, spDone: 0 }));
  const by = new Map<string, Item[]>(), rmap = new Map(rows.map(r => [r.id, r])), cmap = new Map(cols.map(c => [c.feat.id, c]));
  // From the plan's items, not C.order: the scheduler leaves out tasks under a feature with no objective, and those
  // belong in Other features. Their release follows the same rule as C.relOf.
  for (const t of S.items) {
    const col = t.type === 'task' ? cmap.get(t.parent ?? '') : undefined;
    if (!col) continue;
    const r = slice === 'sprint' ? t.sprint ?? '' : C.relOf[t.id] ?? (t.rel === '-' ? '' : t.rel || col.feat.rel || ''), row = rmap.get(r) ?? rmap.get('')!;
    const k = smKey(t.parent!, row.id), l = by.get(k), done = t.status === 'done', sp = t.sp ?? 0;
    if (l) l.push(t); else by.set(k, [t]);
    col.n++; row.n++; row.sp += sp;
    if (done) { col.done++; row.done++; row.spDone += sp }
  }
  return { cols, rows, groups, cell: (feat, row) => by.get(smKey(feat, row)) ?? [] };
}

/** Moves task t to feature `feat` and slice `row` ('' for none), inside mutate(). A task follows its feature's
 * release unless it names its own, so the release is written only where it differs from the feature's ('-' opts out). */
export function smMove(S: Plan, t: Item, feat: string, row: string, slice: SmSlice = 'rel') {
  const f = S.items.find(i => i.id === feat && i.type === 'feat');
  if (!f) return;
  t.parent = feat;
  if (slice === 'sprint') { if (row) t.sprint = row; else delete t.sprint; return }
  const fr = S.releases.some(r => r.id === f.rel) ? f.rel : '';
  t.rel = row === fr ? '' : row || '-';
}

/** Puts task t just before or after task `at` in the plan's items, inside mutate(), so it takes that place in its
 * feature's order (the map, the outline and every list read it). */
export function smPlace(S: Plan, t: Item, at: Item, after: boolean) {
  if (t === at) return;
  S.items.splice(S.items.indexOf(t), 1);
  S.items.splice(S.items.indexOf(at) + (after ? 1 : 0), 0, t);
}
