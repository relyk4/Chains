// A sprint's name, wherever a plan or a browser keeps it (#746): items, filters, saved queries, Grid views and roadmap
// entries hold the name (decision 110), so a rename on the Calendar goes through all of them. The server renames in the
// stored plans of the sprint's team; the page renames what only this browser keeps. Several sprints renamed together are
// one map of old names to new, so two that swap names, or a run that is renumbered, don't end up as one. Works on stored
// JSON as it is. Pure.
import { renameInQuery } from '../../../shared/search';

/** Each renamed sprint's old name and its new one. */
export type Names = ReadonlyMap<string, string>;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Renames in the string at o[k], or in the list of strings there; adds the old names found to `hit`. */
function swap(o: Obj, k: string, names: Names, hit: Set<string>): void {
  const v = o[k], to = (x: unknown) => { const n = typeof x === 'string' ? names.get(x) : undefined; if (n !== undefined) hit.add(x as string); return n ?? x };
  if (typeof v === 'string') o[k] = to(v);
  else if (Array.isArray(v) && v.some(x => typeof x === 'string' && names.has(x))) o[k] = [...new Set(v.map(to))];
}
function inQuery(o: Obj, names: Names, hit: Set<string>): void {
  if (typeof o.q === 'string') o.q = renameInQuery(o.q, names, from => hit.add(from));
}
/** A Grid view's Sprint filter and query. */
function inView(v: Obj, names: Names, hit: Set<string>): void { if (isObj(v.filt)) { swap(v.filt, 'sprint', names, hit); inQuery(v.filt, names, hit) } }
const some = (f: (hit: Set<string>) => void): boolean => { const hit = new Set<string>(); f(hit); return hit.size > 0 };

/** Renames sprints in a filter as this browser keeps it, in its saved queries or in its Grid views; whether any was named. */
export const renameInFilter = (f: Obj, names: Names) => some(hit => { swap(f, 'sprints', names, hit); inQuery(f, names, hit) });
export const renameInQueries = (l: unknown, names: Names) => some(hit => { for (const x of list(l)) inQuery(x, names, hit) });
export const renameInViews = (l: unknown, names: Names) => some(hit => { for (const x of list(l)) inView(x, names, hit) });

/** Renames sprints in a stored plan: on every item, in the shared filters and Grid views, and on the roadmap entries
 * labelled with one. Changes `data`; returns the old names it found. */
export function renameInPlan(data: Obj, names: Names): Set<string> {
  const hit = new Set<string>();
  for (const i of list(data.items)) swap(i, 'sprint', names, hit);
  if (isObj(data.roadmap)) for (const e of list(data.roadmap.entries)) { swap(e, 'label', names, hit); swap(e, 'short', names, hit) }
  for (const x of list(data.filters)) inQuery(x, names, hit);
  for (const x of list(data.gridViews)) inView(x, names, hit);
  return hit;
}
