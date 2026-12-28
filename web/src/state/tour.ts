// The tour that is showing (#990, decision 281), and the step each was left at: kept per person in this browser.
import { cell } from './cell';
import { K, LS } from './prefs';
import { people } from './team';

/** The entry (model/news.ts) whose tour shows, and the id of its step; null when none does. */
export const tour = cell<{ id: string; step: string } | null>(null);

const key = () => K.newsAt(people.get()?.me.id ?? 0);
function places(): Record<string, unknown> {
  try { const v: unknown = JSON.parse(LS.get(key()) ?? '{}'); return v && typeof v === 'object' ? { ...v } : {} } catch { return {} }
}
/** The id of the step to carry on from; '' for a tour not begun, or finished. */
export function leftAt(id: string): string { const at = places()[id]; return typeof at === 'string' ? at : '' }
/** Keeps a tour's place; '' forgets it. */
export function keepPlace(id: string, step: string) { LS.set(key(), JSON.stringify({ ...places(), [id]: step || undefined })) }
