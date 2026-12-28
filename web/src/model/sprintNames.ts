// A sprint's name, wherever a plan or a browser keeps it (#746): items, filters, saved queries, Grid views and roadmap
// entries hold the name (decision 110), so a rename on the Calendar goes through all of them. The server renames in the
// stored plans of the sprint's team; the page renames what only this browser keeps. Works on stored JSON as it is. Pure.
import { renameInQuery } from '../../../shared/search';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Puts `to` for `from` in the string at o[k], or in the list of strings there; whether it was there. */
function swap(o: Obj, k: string, from: string, to: string): boolean {
  const v = o[k];
  if (v === from) { o[k] = to; return true }
  if (!Array.isArray(v) || !v.includes(from)) return false;
  o[k] = [...new Set(v.map((x: unknown) => (x === from ? to : x)))];
  return true;
}
function inQuery(o: Obj, from: string, to: string): boolean {
  if (typeof o.q !== 'string') return false;
  const q = renameInQuery(o.q, from, to), hit = q !== o.q;
  o.q = q;
  return hit;
}
/** A Grid view's Sprint filter and query. */
const inView = (v: Obj, from: string, to: string) => { const f = v.filt; if (!isObj(f)) return false; const a = swap(f, 'sprint', from, to); return inQuery(f, from, to) || a };

/** Renames the sprint in a filter as this browser keeps it, in its saved queries or in its Grid views. */
export const renameInFilter = (f: Obj, from: string, to: string) => { const a = swap(f, 'sprints', from, to); return inQuery(f, from, to) || a };
export const renameInQueries = (l: unknown, from: string, to: string) => list(l).map(x => inQuery(x, from, to)).includes(true);
export const renameInViews = (l: unknown, from: string, to: string) => list(l).map(x => inView(x, from, to)).includes(true);

/** Renames the sprint in a stored plan: on every item, in the shared filters and Grid views, and on the roadmap entries
 * labelled with it. Changes `data`; false when nothing named it. */
export function renameInPlan(data: Obj, from: string, to: string): boolean {
  const items = list(data.items).map(i => swap(i, 'sprint', from, to)).includes(true);
  const rm = isObj(data.roadmap) ? list(data.roadmap.entries).map(e => { const a = swap(e, 'label', from, to); return swap(e, 'short', from, to) || a }).includes(true) : false;
  const q = renameInQueries(data.filters, from, to), v = renameInViews(data.gridViews, from, to);
  return items || rm || q || v;
}
