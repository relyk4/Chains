// Grid views (#187, decision 101): which view the Grid shows and the unsaved changes to it. Private views and the last
// view used are per person and plan in this browser (prefs K.gviews, K.gview); shared views are the plan's `gridViews`, changed
// through mutate() so Undo, versions and History see them. The "edited" draft is never stored: reloading drops it.
import { DEFAULT_ID, defaultView, sameView } from '../model/gridCols';
import { nid, normViews } from '../model/core';
import { putIn, trail } from '../model/trail';
import type { GridView } from '../model/types';
import { cell } from './cell';
import { K, LS, person } from './prefs';
import { clearFlt, mutate, store, toast } from './store';
import { usePlan } from './hooks';

interface GvState { pid: string; mine: GridView[]; active: string; draft: GridView | null }
const gv = cell<GvState>({ pid: '', mine: [], active: DEFAULT_ID, draft: null });
const okId = (x: unknown) => { const s = String(x); return /^[\w-]{1,64}$/.test(s) ? s : nid() };
function parse(raw: string | null): unknown { try { return raw ? JSON.parse(raw) : [] } catch { return [] } }
// A different plan opened: load its private views and last view.
store.subscribe(() => {
  const pid = store.get().cur?.id || '';
  if (pid !== gv.get().pid) gv.set({ pid, mine: pid ? normViews(parse(LS.get(K.gviews(person.get(), pid))), okId) : [], active: (pid && LS.get(K.gview(person.get(), pid))) || DEFAULT_ID, draft: null });
});

const shared = () => store.get().plan.S.gridViews || [];
const find = (s: GvState, id: string) => s.mine.find(v => v.id === id) || shared().find(v => v.id === id);
const clone = (v: GridView): GridView => JSON.parse(JSON.stringify(v)) as GridView;
function put(p: Partial<GvState>) {
  const s = { ...gv.get(), ...p };
  if (s.pid) { if (p.mine) LS.set(K.gviews(person.get(), s.pid), JSON.stringify(s.mine)); if (p.active) LS.set(K.gview(person.get(), s.pid), s.active) }
  gv.set(s);
}
/** Changes this browser's own views and the open plan's unsaved one in place; fn says whether it changed any (#746). */
export function renameViews(fn: (views: GridView[]) => boolean) {
  const { mine, draft } = structuredClone(gv.get()), a = fn(mine), b = !!draft && fn([draft]);
  if (a || b) put({ mine, draft });
}

/** The view the Grid shows and how it stands: `base` the saved view (Default when the last one is gone), `V` it with
 * any unsaved changes, `own` whether it's mine or shared. */
export interface GridViewNow { V: GridView; base: GridView; own: 'default' | 'mine' | 'shared'; edited: boolean; mine: GridView[]; shared: GridView[] }
export function useGridView(): GridViewNow {
  const s = gv.use(), { S } = usePlan();
  const dv = defaultView(S), base = s.active === DEFAULT_ID ? dv : s.mine.find(v => v.id === s.active) || S.gridViews?.find(v => v.id === s.active) || dv;
  const own: 'default' | 'mine' | 'shared' = base.id === DEFAULT_ID ? 'default' : s.mine.some(v => v.id === base.id) ? 'mine' : 'shared';
  return { V: s.draft ?? base, base, own, edited: !!s.draft, mine: s.mine, shared: S.gridViews || [] };
}
/** The view the Grid shows right now, outside React (Grid's add-row toast). */
const saved = (s: GvState) => { const dv = defaultView(store.get().plan.S); return s.active === DEFAULT_ID ? dv : find(s, s.active) || dv };
export const gridViewNow = () => { const s = gv.get(); return s.draft ?? saved(s) };

/** Changes what the Grid shows: marks the view edited until it's saved or discarded, or changed back. */
export function editGridView(fn: (v: GridView) => void) { const v = clone(gridViewNow()); fn(v); put({ draft: sameView(v, saved(gv.get())) ? null : v }) }
/** Every filter on the Grid's rows: the view's own and, in Default, the toolbar's status, owner and query filter too. */
export function clearGridFilters() { if (gridViewNow().id === DEFAULT_ID) clearFlt(); editGridView(v => { v.filt = {} }) }
export function pickGridView(id: string) { put({ active: id, draft: null }) }
export function discardGridView() { put({ draft: null }) }

function setShared(fn: (vs: GridView[]) => GridView[]) { mutate(S => { const vs = fn(S.gridViews || []); if (vs.length) S.gridViews = vs; else delete S.gridViews }) }
const replace = (vs: GridView[], v: GridView) => vs.map(x => x.id === v.id ? v : x);
/** Saves the changes into the view they were made on; Default can't be changed. */
export function saveGridView() {
  const s = gv.get(), b = find(s, s.active); if (!s.draft || !b) return;
  const v = { ...s.draft, id: b.id, name: b.name };
  if (s.mine.some(x => x.id === b.id)) put({ mine: replace(s.mine, v), draft: null });
  else { setShared(vs => replace(vs, v)); put({ draft: null }) }
  toast(`Saved the view ${b.name}`);
}
export function saveGridViewAs(name: string, share: boolean) {
  const v = { ...clone(gridViewNow()), id: nid(), name: name.trim().slice(0, 80) || 'Untitled view' };
  if (share) { setShared(vs => [...vs, v]); put({ active: v.id, draft: null }) }
  else put({ mine: [...gv.get().mine, v], active: v.id, draft: null });
}
export function renameGridView(id: string, name: string) {
  const s = gv.get(), n = name.trim().slice(0, 80); if (!n) return;
  if (s.mine.some(x => x.id === id)) put({ mine: s.mine.map(x => x.id === id ? { ...x, name: n } : x) });
  else setShared(vs => vs.map(x => x.id === id ? { ...x, name: n } : x));
}
/** A copy, private, opened. */
export function duplicateGridView(id: string) {
  const s = gv.get(), v = find(s, id) ?? (id === DEFAULT_ID ? defaultView(store.get().plan.S) : null); if (!v) return;
  const c = { ...clone(v), id: nid(), name: `${v.name} copy`.slice(0, 80) };
  put({ mine: [...s.mine, c], active: c.id, draft: null });
}
/** Moves a view between my views and the plan's shared views; its id stays, so it stays open. */
export function shareGridView(id: string, on: boolean) {
  const s = gv.get(), v = find(s, id); if (!v) return;
  if (on) { setShared(vs => [...vs, v]); put({ mine: s.mine.filter(x => x.id !== id) }); toast(`${v.name} is now shared with everyone who opens this plan`) }
  else { setShared(vs => vs.filter(x => x.id !== id)); put({ mine: [...s.mine, v] }); toast(`${v.name} is now only in your views`) }
}
const drop = trail();
export function deleteGridView(id: string) {
  const s = gv.get(), v = find(s, id); if (!v) return;
  const own = s.mine.some(x => x.id === id), { order } = drop(store.get().cur?.id ?? '', s.mine.map(x => x.id), [id]);
  if (own) put({ mine: s.mine.filter(x => x.id !== id) }); else setShared(vs => vs.filter(x => x.id !== id));
  if (s.active === id) put({ active: DEFAULT_ID, draft: null });
  // A private view isn't in the plan's Undo, so the toast brings it back, and shows it unless another was picked since; a shared one comes back with Undo.
  toast(`Deleted the view ${v.name}`, own ? { label: 'Undo', run: () => { const now = gv.get(), mine = [...now.mine]; putIn(mine, v, order); put({ mine, ...(s.active === id && now.active === DEFAULT_ID && !now.draft ? { active: id } : {}) }) } } : undefined);
}
