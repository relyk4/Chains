// The tour that is showing (#990, decision 281), and the step each was left at: kept per person in this browser.
import { cell } from './cell';
import { K, LS } from './prefs';
import { people } from './team';

/** The entry (model/news.ts) whose tour shows, and which of its steps; null when none does. */
export const tour = cell<{ id: string; step: number } | null>(null);

const key = () => K.newsAt(people.get()?.me.id ?? 0);
function places(): Record<string, unknown> {
  try { const v: unknown = JSON.parse(LS.get(key()) ?? '{}'); return v && typeof v === 'object' ? { ...v } : {} } catch { return {} }
}
/** The step to carry on from; 0 for one not begun, or finished. */
export function leftAt(id: string): number { const n = places()[id]; return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0 }
/** Keeps a tour's place; 0 forgets it. */
export function keepPlace(id: string, step: number) { const { [id]: _, ...rest } = places(); LS.set(key(), JSON.stringify(step ? { ...rest, [id]: step } : rest)) }
