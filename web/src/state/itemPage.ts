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

export type ActTab = 'comments' | 'history' | 'all';
export const actTab = cell<ActTab>('comments');
