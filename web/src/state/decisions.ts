// The Decision log (#330): the plan's optional `decisions`, changed through mutate() (soft() while typing), so Undo,
// autosave, versions and the change log see them. Its module (server/modules.ts) has no paths of its own: while it is
// off the page hides the log and the plan keeps its decisions as they are.
import { today } from '../../../shared/dates';
import { LOG_MAX, nid, replacedVia } from '../model/core';
import { withTextLinks } from '../model/textLinks';
import type { DecStatus, Plan } from '../model/types';
import { mutate, onThisPlan, setView, soft, store, toast } from './store';
import { usePlanModOn } from './planModules';

/** Is the Decision log on? */
export const useDecOn = () => usePlanModOn('decisions');

const find = (S: Plan, id: string) => S.decisions?.find(d => d.id === id);

/** The open plan's Decision log in the main area; sel: the decision to show in its details panel. */
export function showDecisions(sel?: string | null) {
  setView({ decisions: true, raid: false, report: false, roadmap: false, calendar: false, poker: false, retro: false, tool: null, pio: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false, ...(sel === undefined ? {} : { selDec: sel }) });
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
export const typeDecision = (id: string, f: DecText, v: string) => soft(S => { const d = find(S, id); if (d) { d[f] = f === 'date' ? v : v.slice(0, LOG_MAX[f]); d.items = withTextLinks(d.items, d[f], S) } });
/** A new status; leaving Superseded forgets the replacement. */
export function setDecStatus(id: string, st: DecStatus) {
  mutate(S => { const d = find(S, id); if (!d) return; d.status = st; if (st !== 'superseded') delete d.supersededBy });
}
/** Superseded by another decision of the plan ('' : no replacement named), never one it replaces itself (#633). */
export function supersede(id: string, by: string) {
  mutate(S => { const d = find(S, id); if (!d || by === id || (by && (!find(S, by) || replacedVia(S.decisions, id).has(by)))) return; d.status = 'superseded'; if (by) d.supersededBy = by; else delete d.supersededBy });
}
/** Link the decision to a plan item, or unlink it. */
export function linkDecision(id: string, item: string, on: boolean) {
  mutate(S => { const d = find(S, id); if (!d) return; d.items = on ? [...new Set([...d.items, item])] : d.items.filter(x => x !== item) });
}
/** Archive the decision (#355), or bring it back: archived ones leave search and the Status report. */
export function archiveDecision(id: string, on: boolean) {
  mutate(S => { const d = find(S, id); if (!d) return; if (on) d.archived = true; else delete d.archived });
}
/** Delete it; decisions it replaced keep their Superseded status without a replacement. A toast's Undo puts it back
 * where it was, with those replacements (links to items deleted since dropped). */
export function deleteDecision(id: string) {
  const all = store.get().plan.S.decisions ?? [], at = all.findIndex(d => d.id === id), was = all[at];
  if (!was) return;
  const replaced = all.filter(d => d.supersededBy === id).map(d => d.id);
  mutate(S => {
    const rest = (S.decisions ?? []).filter(d => d.id !== id);
    for (const d of rest) if (d.supersededBy === id) delete d.supersededBy;
    if (rest.length) S.decisions = rest; else delete S.decisions;
  });
  if (store.get().v.selDec === id) setView({ selDec: null });
  toast(`Deleted ${was.title.trim() || 'the decision'}`, { label: 'Undo', run: onThisPlan(() => {
    if (find(store.get().plan.S, id)) { toast('That decision is already back.'); return }
    mutate(S => {
      const xs = S.decisions ??= [], has = new Set(S.items.map(t => t.id));
      xs.splice(Math.min(at, xs.length), 0, { ...was, items: was.items.filter(x => has.has(x)) });
      for (const d of xs) if (replaced.includes(d.id) && d.status === 'superseded' && !d.supersededBy) d.supersededBy = id;
    });
    showDecisions(id);
  }) });
}
