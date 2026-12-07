// Risks & issues (#328): the plan's optional `raid`, changed through mutate() (soft() while typing), so Undo, autosave,
// versions and the change log see them. Its module (server/modules.ts) has no paths of its own: while it is off the page
// hides the log and the flags, and the plan keeps its entries as they are.
import { useMemo } from 'react';
import { today } from '../../../shared/dates';
import { nid, RAIDT, raidLate } from '../model/core';
import type { Plan, Raid, RaidType } from '../model/types';
import { cell } from './cell';
import { useStore } from './hooks';
import { usePlanModOn } from './planModules';
import { mutate, setView, soft, store } from './store';

/** Is Risks & issues on? */
export const useRaidOn = () => usePlanModOn('raid');

const find = (S: Plan, id: string) => S.raid?.find(r => r.id === id);

/** The open plan's Risks & issues log in the main area; sel: the entry to show in its details panel. */
export function showRaid(sel?: string | null) {
  setView({ raid: true, decisions: false, report: false, calendar: false, poker: false, retro: false, pio: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false, ...(sel === undefined ? {} : { selRaid: sel }) });
}
/** A new open entry owned by you, first in the log and open in its panel; items: what it concerns. */
export function addRaid(items: string[] = [], type: RaidType = 'risk') {
  const id = nid();
  mutate(S => { (S.raid ??= []).unshift({ id, type, title: '', owner: store.get().me.trim(), due: '', impact: '', likelihood: '', status: 'open', notes: '', items }) });
  showRaid(id);
  requestAnimationFrame(() => document.getElementById('raid-title')?.focus());
}
export type RaidText = 'title' | 'owner' | 'notes';
/** A text field typed straight into the entry: one Undo step per visit (beginEdit on focus, then soft). */
export const typeRaid = (id: string, f: RaidText, v: string) => soft(S => { const r = find(S, id); if (r) r[f] = v });
/** Change one picked field; ROAM stays on risks only. */
export function setRaid(id: string, f: (r: Raid) => void) {
  mutate(S => { const r = find(S, id); if (!r) return; f(r); if (r.type !== 'risk') delete r.roam });
}
/** Link the entry to a plan item, or unlink it. */
export function linkRaid(id: string, item: string, on: boolean) {
  setRaid(id, r => { r.items = on ? [...new Set([...r.items, item])] : r.items.filter(x => x !== item) });
}
export function deleteRaid(id: string) {
  mutate(S => { const rest = (S.raid ?? []).filter(r => r.id !== id); if (rest.length) S.raid = rest; else delete S.raid });
  if (store.get().v.selRaid === id) setView({ selRaid: null });
}

/** An item's flag: its open entries, how many are past due, and a tip naming them. */
export interface RaidFlagInfo { n: number; late: number; tip: string }
const NONE: ReadonlyMap<string, RaidFlagInfo> = new Map();
/** Today (YYYY-MM-DD), checked each minute, so flags turn red at midnight without a plan change. */
const day = cell(today());
setInterval(() => day.set(today()), 60_000);
/** The flags, on day d, of the items the open entries link to, or of `only` alone. */
function flagsOf(raid: Raid[], d: string, only?: string): Map<string, RaidFlagInfo> {
  const m = new Map<string, RaidFlagInfo>();
  for (const r of raid) {
    if (r.status !== 'open' || (only && !r.items.includes(only))) continue;
    const late = raidLate(r, d), line = `${RAIDT[r.type]}: ${r.title.trim() || 'Untitled'}${late ? ' (overdue)' : ''}`;
    for (const id of only ? [only] : r.items) {
      const f = m.get(id); if (f) { f.n++; if (late) f.late++; f.tip += '\n' + line } else m.set(id, { n: 1, late: late ? 1 : 0, tip: line });
    }
  }
  return m;
}
/** Each linked item's flag while the module is on: for a view that draws every row at once (Map, Gantt). */
export function useRaidFlags(): ReadonlyMap<string, RaidFlagInfo> {
  const on = useRaidOn(), raid = useStore(s => s.plan.S.raid), d = day.use();
  return useMemo(() => on && raid ? flagsOf(raid, d) : NONE, [on, raid, d]);
}
/** One item's flag while the module is on: for a Grid cell. */
export function useRaidFlag(id: string): RaidFlagInfo | undefined {
  const on = useRaidOn(), raid = useStore(s => s.plan.S.raid), d = day.use();
  return useMemo(() => on && raid ? flagsOf(raid, d, id).get(id) : undefined, [on, raid, d, id]);
}
