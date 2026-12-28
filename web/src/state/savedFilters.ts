// Saved filters (#387): a name and a query, picked from any view's Filter. Private ones are per person and plan in this browser
// (prefs K.qf); shared ones are the plan's `filters`, changed through mutate() so Undo, versions and History see them.
import { nid } from '../model/core';
import { MAX_SF, normFilters } from '../model/query';
import type { SFilter } from '../model/types';
import { cell } from './cell';
import { K, LS, person } from './prefs';
import { mutate, store, toast } from './store';

const mine = cell<{ pid: string; list: SFilter[] }>({ pid: '', list: [] });
function parse(raw: string | null): unknown { try { return raw ? JSON.parse(raw) : [] } catch { return [] } }
const okId = (x: unknown) => { const s = String(x); return /^[\w-]{1,64}$/.test(s) ? s : nid() };
// A different plan opened: load its private filters.
store.subscribe(() => {
  const pid = store.get().cur?.id || '';
  if (pid !== mine.get().pid) mine.set({ pid, list: pid ? normFilters(parse(LS.get(K.qf(person.get(), pid))), okId) : [] });
});
function putMine(list: SFilter[]) { const { pid } = mine.get(); if (pid) LS.set(K.qf(person.get(), pid), JSON.stringify(list)); mine.set({ pid, list }) }

/** This browser's saved filters for the open plan. */
export const useMyFilters = () => mine.use().list;

/** Saves a query under a name, for everyone (in the plan) or this browser; a filter of that name is replaced. */
export function saveFilter(name: string, q: string, share: boolean) {
  const n = name.trim(), x = q.trim(); if (!n || !x) return;
  const other = (f: SFilter) => f.name.toLowerCase() !== n.toLowerCase();
  if (share) {
    if ((store.get().plan.S.filters ?? []).filter(other).length >= MAX_SF) { toast(`A plan keeps at most ${MAX_SF} shared filters.`); return }
    mutate(S => { S.filters = [...(S.filters ?? []).filter(other), { id: nid(), name: n, q: x }] });
  } else {
    const l = mine.get().list.filter(other); if (l.length >= MAX_SF) { toast(`At most ${MAX_SF} saved filters.`); return }
    putMine([...l, { id: nid(), name: n, q: x }]);
  }
}
/** Changes this browser's saved filters in place; fn says whether it changed any (#746). */
export function renameSaved(fn: (list: SFilter[]) => boolean) { const l = structuredClone(mine.get().list); if (fn(l)) putMine(l) }
/** Deletes a saved filter, shared or this browser's. */
export function dropFilter(id: string, shared: boolean) {
  if (shared) mutate(S => { const l = (S.filters ?? []).filter(f => f.id !== id); if (l.length) S.filters = l; else delete S.filters });
  else putMine(mine.get().list.filter(f => f.id !== id));
}
