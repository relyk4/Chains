// The Story map view (#406): the plan's features as user activities across (grouped under their objectives, the
// backbone) and its releases down, each cell holding the feature's tasks in that release. Moving a card writes back:
// its feature (parent) and its release (rel), in one plan edit.
import type { Computed, Item, Plan } from './types';

/** A release row; id '' is the row for tasks in no release. */
export interface SmRow { id: string; name: string }
export interface SmCol { feat: Item; obj: Item | null }
export interface StoryMap { cols: SmCol[]; rows: SmRow[]; cell: (feat: string, rel: string) => Item[]; groups: { obj: Item | null; n: number }[] }

export function storyMap(S: Plan, C: Computed): StoryMap {
  const cols: SmCol[] = [], groups: { obj: Item | null; n: number }[] = [];
  for (const o of S.items.filter(i => i.type === 'obj')) {
    const fs = (C.kids[o.id] ?? []).filter(f => f.type === 'feat');
    if (!fs.length) continue;
    groups.push({ obj: o, n: fs.length });
    for (const f of fs) cols.push({ feat: f, obj: o });
  }
  const rows: SmRow[] = [...S.releases.map(r => ({ id: r.id, name: r.name || 'Untitled release' })), { id: '', name: 'No release' }];
  const by = new Map<string, Item[]>();
  for (const t of C.order) { const k = t.parent + '\n' + (C.relOf[t.id] ?? ''); const l = by.get(k); if (l) l.push(t); else by.set(k, [t]) }
  return { cols, rows, groups, cell: (feat, rel) => by.get(feat + '\n' + rel) ?? [] };
}

/** Moves task t to feature `feat` and release `rel` ('' for none), inside mutate(). A task follows its feature's
 * release unless it names its own, so the release is written only where it differs from the feature's ('-' opts out). */
export function smMove(S: Plan, t: Item, feat: string, rel: string) {
  const f = S.items.find(i => i.id === feat && i.type === 'feat');
  if (!f) return;
  t.parent = feat;
  const fr = S.releases.some(r => r.id === f.rel) ? f.rel : '';
  t.rel = rel === fr ? '' : rel || '-';
}
