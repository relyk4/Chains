// Search (#242), outside the plan store: Find on map's matches (never saved, never in Undo), your recent
// picks and searches in this browser, and the server's answer for other plans and people.
import { api } from './api';
import { drawable } from '../model/search';
import { cell } from './cell';
import { gridViewNow } from './gridViews';
import { expandTo, reveal } from './items';
import { K, LS, person } from './prefs';
import { store } from './store';

/** Find on map: the matching items of plan, in outline order, and the one stepped to. */
interface Hits { plan: string; q: string; ids: string[]; at: number }
export const hits = cell<Hits | null>(null);

/** Highlight every match in the open plan's views, open the rows that hold them, and go to the first. */
export function showHits(q: string, ids: string[]) {
  const plan = store.get().cur?.id; if (!plan || !ids.length) return;
  expandTo(ids);
  hits.set({ plan, q, ids, at: 0 });
  requestAnimationFrame(() => reveal(ids[0]!));
}
/** The matches the view showing draws (Filter, Dated items only), collapsed rows aside. */
const canDraw = () => { const { plan: { S, C }, v } = store.get(); return drawable(S, C, v.view, v.prioRows, gridViewNow()) };
/** Steps to the next (d 1) or previous (d -1) match the view showing can draw, opening the rows that hide it; d 0 stays
 * on the current one if it can be drawn. None can: nothing moves. */
export function stepHit(d: number) {
  const h = hits.get(); if (!h) return;
  const ok = canDraw(), n = h.ids.length, dir = d || 1;
  for (let k = d ? 1 : 0; k <= n; k++) {
    const at = ((h.at + dir * k) % n + n) % n, id = h.ids[at]!;
    if (!ok.has(id)) continue;
    expandTo([id]);
    if (at !== h.at) hits.set({ ...h, at });
    requestAnimationFrame(() => reveal(id));
    return;
  }
}
/** Esc: clears Find on map. true: it was showing. */
export function clearHits() { if (!hits.get()) return false; hits.set(null); return true }
// Another plan opened: its items aren't the matches. Another view: open its rows that hide the current match, or go to
// the next one it draws.
let lastView = store.get().v.view;
store.subscribe(() => {
  const s = store.get(), h = hits.get();
  if (h && h.plan !== s.cur?.id) { hits.set(null); return }
  if (s.v.view === lastView) return;
  lastView = s.v.view;
  if (h) stepHit(0);
});

/** A pick to come back to: an item, release, decision or RAID entry of a plan, a plan, a person or a sprint. */
export interface Recent { kind: 'item' | 'rel' | 'dec' | 'raid' | 'plan' | 'person' | 'sprint' | 'pi'; id: string; plan?: string; name: string; sub: string; team?: number | null }
const MAX_RECENT = 8;
interface Stored { picks: Recent[]; qs: string[] }
const load = (): Stored => { try { const v = JSON.parse(LS.get(K.recent(person.get())) || '{}') as Partial<Stored>; return { picks: Array.isArray(v.picks) ? v.picks : [], qs: Array.isArray(v.qs) ? v.qs.filter(x => typeof x === 'string') : [] } } catch { return { picks: [], qs: [] } } };
export const recent = cell<Stored>(load());
person.subscribe(() => recent.set(load()));
function keep(s: Stored) { LS.set(K.recent(person.get()), JSON.stringify(s)); recent.set(s) }
export function rememberPick(r: Recent, q: string) {
  const s = recent.get(), t = q.trim();
  keep({ picks: [r, ...s.picks.filter(x => !(x.kind === r.kind && x.id === r.id && x.plan === r.plan))].slice(0, MAX_RECENT),
    qs: t ? [t, ...s.qs.filter(x => x !== t)].slice(0, MAX_RECENT) : s.qs });
}

/** GET /api/search: other plans' items, plans by name, people. */
export interface Remote {
  plans: { id: string; name: string }[];
  items: { plan: string; plan_name: string; id: string; type: string; name: string; key: string; owner: string; status: string; snippet: string }[];
  items_total: number;
  people: { id: number; name: string; team_id: number | null }[];
}
export const searchRemote = (q: string, exclude: string, signal: AbortSignal, limit = 200) =>
  api<Remote>('GET', `/api/search?q=${encodeURIComponent(q)}&exclude=${encodeURIComponent(exclude)}&limit=${limit}`, undefined, undefined, signal);
