// Labels on items (#382): free-form tags, each shown in a palette colour picked from its name, so the same label has the
// same colour in every view and plan without storing one.
import { shortHash } from '../../../shared/hash';
import { PAL } from '../styles/palette';
import type { Item } from './types';

/** The most labels an item keeps, and the longest label. */
export const MAX_LABELS = 20, MAX_LABEL = 40;
/** A label as compared: trimmed, in any case, a dash the same as a space (Jira labels can't hold spaces). */
export const labKey = (l: string) => l.trim().toLowerCase().replace(/[\s-]+/g, ' ');

/** Stored labels made whole: strings, trimmed, inner spaces kept single, at most MAX_LABEL long, the first of each
 * spelling (in any case) kept, at most MAX_LABELS. Empty for anything else. */
export function normLabels(v: unknown): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    if (typeof x !== 'string') continue;
    const l = x.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim(), k = labKey(l);
    if (!l || seen.has(k)) continue;
    seen.add(k); out.push(l);
    if (out.length === MAX_LABELS) break;
  }
  return out;
}

/** Labels typed in one field, split at commas. */
export const parseLabels = (s: string) => normLabels(s.split(','));

/** A label's colour: a PAL colour picked by its name, in any case. */
export const labelColor = (l: string) => PAL[parseInt(shortHash(labKey(l)), 36) % PAL.length]!;

/** Every label in the items, first spelling of each, A to Z, with how many items carry it. */
export function planLabels(items: readonly Item[]): { l: string; n: number }[] {
  const m = new Map<string, { l: string; n: number }>();
  for (const it of items) for (const l of it.labels ?? []) { const k = labKey(l), e = m.get(k); if (e) e.n++; else m.set(k, { l, n: 1 }) }
  return [...m.values()].sort((a, b) => a.l.localeCompare(b.l));
}

/** Whether an item carries any of these labels (compared by labKey); '' stands for no label at all. */
export function hasLabel(it: Pick<Item, 'labels'>, ks: ReadonlySet<string>): boolean {
  const ls = it.labels ?? [];
  return ls.length ? ls.some(l => ks.has(labKey(l))) : ks.has('');
}
