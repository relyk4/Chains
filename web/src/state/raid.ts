// Risks & issues (#328): the plan's optional `raid`, changed through mutate() (soft() while typing), so Undo, autosave,
// versions and the change log see them. Its module (server/modules.ts) has no paths of its own: while it is off the page
// hides the log and the flags, and the plan keeps its entries as they are.
import { useMemo } from 'react';
import { today } from '../../../shared/dates';
import { LOG_MAX, nid, raidFlags, type RaidFlagInfo } from '../model/core';
import { withTextLinks } from '../model/textLinks';
import { putIn, trail } from '../model/trail';
import type { Plan, Raid, RaidType } from '../model/types';
import { cell } from './cell';
import { useStore } from './hooks';
import { usePlanModOn } from './planModules';
import { mutate, onThisPlan, setView, soft, store, toast } from './store';

/** Is Risks & issues on? */
export const useRaidOn = () => usePlanModOn('raid');

const find = (S: Plan, id: string) => S.raid?.find(r => r.id === id);
/** Changes one entry as a new object in a new list, so what reads S.raid by reference (the Owner filter, the flags, the
 * sidebar's count) sees the change (#632). */
export function editRaid(S: Plan, id: string, f: (r: Raid) => void) {
  if (S.raid?.some(r => r.id === id)) S.raid = S.raid.map(r => { if (r.id !== id) return r; const x = { ...r }; f(x); return x });
}

/** The open plan's Risks & issues log in the main area; sel: the entry to show in its details panel. */
export function showRaid(sel?: string | null) {
  setView({ raid: true, decisions: false, report: false, roadmap: false, calendar: false, poker: false, retro: false, tool: null, pio: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false, ...(sel === undefined ? {} : { selRaid: sel }) });
}
/** A new open entry owned by you, first in the log and open in its panel; items: what it concerns. */
export function addRaid(items: string[] = [], type: RaidType = 'risk') {
  const id = nid();
  mutate(S => { S.raid = [{ id, type, title: '', owner: store.get().me.trim(), due: '', impact: '', likelihood: '', status: 'open', notes: '', items }, ...S.raid ?? []] });
  showRaid(id);
  requestAnimationFrame(() => document.getElementById('raid-title')?.focus());
}
export type RaidText = 'title' | 'owner' | 'notes';
/** A text field typed straight into the entry: one Undo step per visit (beginEdit on focus, then soft). */
export const typeRaid = (id: string, f: RaidText, v: string) => soft(S => editRaid(S, id, r => { r[f] = v.slice(0, LOG_MAX[f]); r.items = withTextLinks(r.items, r[f], S) }));
/** Change one picked field; ROAM stays on risks only. */
export function setRaid(id: string, f: (r: Raid) => void) {
  mutate(S => editRaid(S, id, r => { f(r); if (r.type !== 'risk') delete r.roam }));
}
/** Link the entry to a plan item, or unlink it. */
export function linkRaid(id: string, item: string, on: boolean) {
  setRaid(id, r => { r.items = on ? [...new Set([...r.items, item])] : r.items.filter(x => x !== item) });
}
/** Archive the entry (#355), or bring it back: archived ones leave the flags, search and the Status report. */
export const archiveRaid = (id: string, on: boolean) => setRaid(id, r => { if (on) r.archived = true; else delete r.archived });
const drop = trail();
/** Delete it, then a toast whose Undo puts it back where it was (links to items deleted since dropped). */
export function deleteRaid(id: string) {
  const all = store.get().plan.S.raid ?? [], was = all.find(r => r.id === id);
  if (!was) return;
  const { order } = drop(store.get().cur?.id ?? '', all.map(r => r.id), [id]);
  mutate(S => { const rest = (S.raid ?? []).filter(r => r.id !== id); if (rest.length) S.raid = rest; else delete S.raid });
  if (store.get().v.selRaid === id) setView({ selRaid: null });
  toast(`Deleted ${was.title.trim() || 'the entry'}`, { label: 'Undo', run: onThisPlan(() => {
    if (find(store.get().plan.S, id)) { toast('That entry is already back.'); return }
    mutate(S => {
      const xs = [...S.raid ?? []], has = new Set(S.items.map(t => t.id));
      putIn(xs, { ...was, items: was.items.filter(x => has.has(x)) }, order);
      S.raid = xs;
    });
    showRaid(id);
  }) });
}

const NONE: ReadonlyMap<string, RaidFlagInfo> = new Map();
/** Today (YYYY-MM-DD), checked each minute, so flags turn red at midnight without a plan change. */
const day = cell(today());
setInterval(() => day.set(today()), 60_000);
/** Each linked item's flag while the module is on: for a view that draws every row at once (Map, Gantt). */
export function useRaidFlags(): ReadonlyMap<string, RaidFlagInfo> {
  const on = useRaidOn(), raid = useStore(s => s.plan.S.raid), d = day.use();
  return useMemo(() => on && raid ? raidFlags(raid, d) : NONE, [on, raid, d]);
}
/** One item's flag while the module is on: for a Grid cell. */
export function useRaidFlag(id: string): RaidFlagInfo | undefined {
  const on = useRaidOn(), raid = useStore(s => s.plan.S.raid), d = day.use();
  return useMemo(() => on && raid ? raidFlags(raid, d, id).get(id) : undefined, [on, raid, d, id]);
}
