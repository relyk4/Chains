// Baseline compare (#335): the version of the open plan picked as the baseline, and its comparison with the plan now.
// The pick is this browser's, per plan (decision 109): its version id is kept under K.base(plan id) and fetched again
// when the plan opens. The comparison is recomputed after every change to the plan, outside React, so every view reads
// the same one.
import { norm } from '../model/core';
import { planCalc } from '../model/compute';
import { comparePlans, type Comparison } from '../model/compare';
import type { Computed, Plan } from '../model/types';
import { api } from './api';
import { cell } from './cell';
import { K, LS } from './prefs';
import { store, toast } from './store';

/** What the baseline is: the version's id, its name ('' for autosaved edits) and when it was saved (seconds). */
export interface BaseMeta { vid: number; note: string; ts: number }
interface Baseline extends BaseMeta { plan: string; S: Plan; C: Computed }

const base = cell<Baseline | null>(null);
/** The comparison with the baseline, or null when comparing is off. */
export const compared = cell<(Comparison & { meta: BaseMeta }) | null>(null);

const planUrl = (id: string, p: string) => `/api/plans/${encodeURIComponent(id)}/${p}`;
let asked = 0;

/** Compare the open plan with one of its versions. Resolves once it shows; a failure toasts and leaves the last one. */
export async function compareWith(m: BaseMeta) {
  const id = store.get().cur?.id; if (!id) return;
  const n = ++asked;
  try {
    const v = await api<{ data: unknown }>('GET', planUrl(id, 'versions/' + m.vid)), S = norm(v.data);
    if (!S) throw new Error('that version could not be read');
    if (n !== asked || store.get().cur?.id !== id) return;
    LS.set(K.base(id), JSON.stringify(m));
    base.set({ ...m, plan: id, S, C: planCalc(S) });
  } catch (e) { if (n === asked) toast('Could not compare with that version: ' + (e as Error).message) }
}

/** Turn the comparison off for the open plan. */
export function stopCompare() { asked++; const id = store.get().cur?.id; if (id) LS.del(K.base(id)); base.set(null) }

function readMeta(id: string): BaseMeta | null {
  try { const m = JSON.parse(LS.get(K.base(id)) || 'null') as BaseMeta | null; return m && Number.isInteger(m.vid) ? { vid: m.vid, note: String(m.note || ''), ts: +m.ts || 0 } : null }
  catch { return null }
}

let plan: unknown = null, shown: Baseline | null = null, open: string | null = null;
function update() {
  const s = store.get(), id = s.cur?.id ?? null;
  // Another plan opened: its own baseline, if this browser picked one.
  if (id !== open) {
    open = id; asked++; base.set(null);
    const m = id && readMeta(id);
    if (m) void compareWith(m).then(() => { if (!base.get() && store.get().cur?.id === id) LS.del(K.base(id)) });
  }
  const b = base.get();
  if (b === shown && s.plan === plan) return;
  shown = b; plan = s.plan;
  compared.set(b && b.plan === id ? { ...comparePlans(b.S, s.plan.S, b.C, s.plan.C), meta: { vid: b.vid, note: b.note, ts: b.ts } } : null);
}
store.subscribe(update);
base.subscribe(update);
