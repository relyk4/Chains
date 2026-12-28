// Baseline compare (#335): the version of the open plan picked as the baseline, and its comparison with the plan now.
// The pick is this browser's, per plan (decision 109): its version id is kept under K.base(plan id) and fetched again
// when the plan opens. The comparison is recomputed after every change to the plan, outside React, so every view reads
// the same one.
import { norm } from '../model/core';
import { planCalc } from '../model/compute';
import { comparePlans, type Comparison } from '../model/compare';
import type { Computed, Plan } from '../model/types';
import { api, ApiError } from './api';
import { cell } from './cell';
import { K, LS } from './prefs';
import { store, toast } from './store';

/** What the baseline is: the version's id, its name ('' for autosaved edits) and when it was saved (seconds). For a
 * scenario (#409), plan is the live plan compared with instead (vid 0) and rev its rev then. */
export interface BaseMeta { vid: number; note: string; ts: number; plan?: string; rev?: number }
interface Baseline extends Omit<BaseMeta, 'plan'> { live?: string; plan: string; S: Plan; C: Computed }

const base = cell<Baseline | null>(null);
/** The comparison with the baseline, or null when comparing is off. */
export const compared = cell<(Comparison & { meta: BaseMeta }) | null>(null);

const planUrl = (id: string, p: string) => `/api/plans/${encodeURIComponent(id)}/${p}`;
let asked = 0;

/** Compare the open plan with one of its versions. Resolves once it shows; a failure toasts and leaves the last one.
 * Resolves true when the server says the version no longer exists (404). */
export async function compareWith(m: BaseMeta): Promise<boolean> {
  const id = store.get().cur?.id; if (!id) return false;
  const n = ++asked;
  try {
    const v = await api<{ data: unknown; rev?: number; updated?: number }>('GET', m.plan ? `/api/plans/${encodeURIComponent(m.plan)}` : planUrl(id, 'versions/' + m.vid));
    const S = norm(v.data);
    if (!S) throw new Error('that version could not be read');
    if (n !== asked || store.get().cur?.id !== id) return false;
    const meta: BaseMeta = m.plan ? { ...m, ts: v.updated ?? m.ts, rev: v.rev } : m;
    LS.set(K.base(id), JSON.stringify(meta));
    base.set({ ...meta, live: m.plan, plan: id, S, C: planCalc(S) });
    return false;
  } catch (e) {
    if (n === asked) toast.err('Could not compare with that version: ' + (e as Error).message);
    return e instanceof ApiError && e.status === 404;
  }
}

/** Turn the comparison off for the open plan. */
export function stopCompare() { asked++; const id = store.get().cur?.id; if (id) LS.del(K.base(id)); base.set(null) }

function readMeta(id: string): BaseMeta | null {
  try { const m = JSON.parse(LS.get(K.base(id)) || 'null') as BaseMeta | null; return m && Number.isInteger(m.vid) ? { vid: m.vid, note: String(m.note || ''), ts: +m.ts || 0, ...(typeof m.plan === 'string' ? { plan: m.plan } : {}) } : null }
  catch { return null }
}

// The comparison follows the computed plan: C.step is new only when planCalc() ran (an edit, not a view change or a
// soft() keystroke, which keeps C until it recomputes). A result equal to the last one is not published again.
let step: unknown = null, shown: Baseline | null = null, open: string | null = null, last = '';
function update() {
  const s = store.get(), id = s.cur?.id ?? null;
  // Another plan opened: its own baseline, if this browser picked one. Only a version that's gone forgets the pick.
  if (id !== open) {
    open = id; asked++; base.set(null);
    const m = id && readMeta(id);
    if (m) void compareWith(m).then(gone => { if (gone && store.get().cur?.id === id) LS.del(K.base(id)) });
  }
  const b = base.get();
  if (b === shown && s.plan.C.step === step) return;
  shown = b; step = s.plan.C.step;
  if (!b || b.plan !== id) { last = ''; compared.set(null); return }
  const r = comparePlans(b.S, s.plan.S, b.C, s.plan.C), key = JSON.stringify([b.vid, r]);
  if (key === last && compared.get()) return;
  last = key; compared.set({ ...r, meta: { vid: b.vid, note: b.note, ts: b.ts, plan: b.live, rev: b.rev } });
}
store.subscribe(update);
base.subscribe(update);
