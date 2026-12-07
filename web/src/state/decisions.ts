// The Decision log (#330): the plan's optional `decisions`, changed through mutate() (soft() while typing), so Undo,
// autosave, versions and the change log see them. Its module (server/modules.ts) has no paths of its own: while it is
// off the page hides the log and the plan keeps its decisions as they are.
import { today } from '../../../shared/dates';
import { nid } from '../model/core';
import type { DecStatus, Plan } from '../model/types';
import { api } from './api';
import { cell } from './cell';
import { useStore } from './hooks';
import { mutate, setView, soft, store, toast } from './store';
import { moduleOn, people } from './team';

/** Without a sign-in, whether the server locked the Decision log off (--modules-off); asked once the server is up. */
const locked = cell(false);
let asked = false;
store.subscribe(() => {
  const s = store.get();
  if (asked || !s.server.up || s.signin !== null) return;
  asked = true;
  api<{ locked?: string[] }>('GET', '/api/me').then(me => { locked.set(!!me.locked?.includes('decisions')) })
    .catch((e: Error) => toast('Couldn\'t ask the server which modules are on: ' + e.message));
});

/** Is the Decision log on? Behind a sign-in as Settings says; without one unless the server locked it off. */
export function useDecOn() {
  const si = useStore(s => s.signin) !== null, p = people.use(), off = locked.use();
  return si ? moduleOn(p, 'decisions') : !off;
}

const find = (S: Plan, id: string) => S.decisions?.find(d => d.id === id);

/** The open plan's Decision log in the main area; sel: the decision to show in its details panel. */
export function showDecisions(sel?: string | null) {
  setView({ decisions: true, calendar: false, poker: false, retro: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false, ...(sel === undefined ? {} : { selDec: sel }) });
}
/** A new proposed decision dated today, by you, first in the log and open in its panel; items: what it concerns. */
export function addDecision(items: string[] = []) {
  const id = nid();
  mutate(S => { (S.decisions ??= []).unshift({ id, title: '', date: today(), by: store.get().me.trim(), decision: '', why: '', options: '', status: 'proposed', items }) });
  showDecisions(id);
  requestAnimationFrame(() => document.getElementById('dec-title')?.focus());
}
export type DecText = 'title' | 'date' | 'by' | 'decision' | 'why' | 'options';
/** A text field typed straight into the decision: one Undo step per visit (beginEdit on focus, then soft). */
export const typeDecision = (id: string, f: DecText, v: string) => soft(S => { const d = find(S, id); if (d) d[f] = v });
/** A new status; leaving Superseded forgets the replacement. */
export function setDecStatus(id: string, st: DecStatus) {
  mutate(S => { const d = find(S, id); if (!d) return; d.status = st; if (st !== 'superseded') delete d.supersededBy });
}
/** Superseded by another decision of the plan ('' : no replacement named). */
export function supersede(id: string, by: string) {
  mutate(S => { const d = find(S, id); if (!d || by === id || (by && !find(S, by))) return; d.status = 'superseded'; if (by) d.supersededBy = by; else delete d.supersededBy });
}
/** Link the decision to a plan item, or unlink it. */
export function linkDecision(id: string, item: string, on: boolean) {
  mutate(S => { const d = find(S, id); if (!d) return; d.items = on ? [...new Set([...d.items, item])] : d.items.filter(x => x !== item) });
}
/** Delete it; decisions it replaced keep their Superseded status without a replacement. */
export function deleteDecision(id: string) {
  mutate(S => {
    const rest = (S.decisions ?? []).filter(d => d.id !== id);
    for (const d of rest) if (d.supersededBy === id) delete d.supersededBy;
    if (rest.length) S.decisions = rest; else delete S.decisions;
  });
  if (store.get().v.selDec === id) setView({ selDec: null });
}
