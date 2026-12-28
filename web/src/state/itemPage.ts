// The item page's own view settings (#754), per viewer: which of its sections are closed, and the Activity tab in use.
import { cell } from './cell';
import { K, LS } from './prefs';

function load(): readonly string[] {
  try { const v: unknown = JSON.parse(LS.get(K.itemsec) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] }
}
/** The ids of the sections this viewer has closed; every other one is open. */
export const closedSecs = cell<readonly string[]>(load());
export function openSec(id: string, on: boolean) {
  const l = closedSecs.get().filter(x => x !== id); if (!on) l.push(id);
  closedSecs.set(l); LS.set(K.itemsec, JSON.stringify(l));
}

/** The Dependency map section shows the whole chain, not only the direct links. */
export const mapWhole = cell(LS.get(K.itemmap) === '1');
export function setMapWhole(on: boolean) { mapWhole.set(on); LS.set(K.itemmap, on ? '1' : '0') }
/** That section's zoom, for this visit. */
export const itemZ = cell(1);
/** The link pointed at in it or in Linked tickets ("from>to"), lit in both. */
export const litLink = cell<string | null>(null);
/** Counts links opened from the map: Linked tickets draws its rows afresh, with that one open (edLk). */
export const linkOpens = cell(0);

export type ActTab = 'comments' | 'history' | 'all';
export const actTab = cell<ActTab>('comments');
