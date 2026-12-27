// The query language on the open plan (#387): an item's searchable fields, as search (model/search.ts) and every view's
// filter (compute.ts fltSet, gridView.ts) match them with the shared rule (shared/search.ts).
import { hasWords, matches, parseQuery, type Fields } from '../../../shared/search';
import { taskState } from './compute';
import { KIND, LBL, tkKey } from './core';
import { grpRisk, isLate } from './grpDates';
import { statuses, stOf } from './statuses';
import { linksText } from './textLinks';
import type { Computed, Item, Plan, SFilter } from './types';

/** The most saved filters a plan or browser keeps; the longest name and query. */
export const MAX_SF = 50, SF_NAME = 80, SF_Q = 200;
/** Stored saved filters made whole: ids kept to [\w-]{1,64} (sid), a name and a query each, one per id. */
export function normFilters(v: unknown, sid: (x: unknown) => string): SFilter[] {
  const out: SFilter[] = [], seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>, name = typeof o.name === 'string' ? o.name.trim().slice(0, SF_NAME) : '', q = typeof o.q === 'string' ? o.q.trim().slice(0, SF_Q) : '';
    if (!o.id || !name || !q) continue;
    const id = sid(o.id); if (seen.has(id)) continue;
    seen.add(id); out.push({ id, name, q });
    if (out.length === MAX_SF) break;
  }
  return out;
}

/** A function giving an item's fields (and its notes as shown), for the plan as computed in C. */
export function fieldsOf(S: Plan, C: Computed, withNotes = true) {
  const relName = new Map(S.releases.map(r => [r.id, r.name || ''])), L = S.statuses ? statuses(S) : null, pn = (S.title || '').toLowerCase();
  return (n: Item): { f: Fields; notes: string } => {
    const code = C.code[n.id] || '', lbl = C.lbl[n.id] || code, eff = n.type === 'task' ? taskState(C, n) : C.eff[n.id] || '';
    const rel = relName.get(C.relOf[n.id] || n.rel) ?? '', df = C.df[n.id] || {}, labels = n.labels ?? [], g = C.gd?.[n.id];
    const own = L && n.type === 'task' ? stOf(L, n).name.toLowerCase() : '';
    const hay = [n.name, lbl, code, tkKey(n), n.owner, n.team, KIND[n.type], LBL[eff], own, rel, ...labels].join('\n').toLowerCase(), notes = withNotes ? linksText(n.notes || '', S, C) : '';
    return { notes, f: {
      type: n.type, status: [n.status, eff, (LBL[eff] || '').toLowerCase(), ...(own ? [own] : [])], owner: (n.owner || '').toLowerCase(), release: rel.toLowerCase(), plan: pn,
      hay, notes: notes.toLowerCase(), late: isLate(C, n), risk: !!df.rk || grpRisk(g), labels: labels.map(l => l.toLowerCase()),
      sprint: n.sprint || '', pi: n.pi || '', due: n.due, start: n.startBy, started: n.startedOn, done: n.doneOn, ...(n.sp !== undefined ? { sp: n.sp } : {}),
    } };
  };
}

/** The items a query keeps, as a test; null when the query is empty. Each item's fields are worked out once. */
export function queryKeep(S: Plan, C: Computed, q: string): ((n: Item) => boolean) | null {
  const pq = parseQuery(q); if (!pq.expr) return null;
  // Notes are only read when a word could match them.
  const of = fieldsOf(S, C, hasWords(pq.expr)), seen = new Map<string, boolean>();
  return n => { let v = seen.get(n.id); if (v === undefined) { v = matches(of(n).f, pq); seen.set(n.id, v) } return v };
}
