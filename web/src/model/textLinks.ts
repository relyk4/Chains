// Links typed into text (#353, decision 114): `[[item:<id>]]`, `[[dec:<id>]]`, `[[raid:<id>]]`. The token, the trigger
// that opens the picker as `#` or `[[` is typed, and the picker's fuzzy ranking. Pure: LinkTextArea and LinkText read it.
import { GONE, LINK_RE as RE } from '../../../shared/links';
import { DST, live, RAIDT, tkKey } from './core';
import type { Computed, Item, Plan } from './types';

export type LinkKind = 'item' | 'dec' | 'raid';
/** A run of text or a link; at: where it starts in the text (a stable key while the text is drawn). */
export type Seg = { t: 'text'; s: string; at: number } | { t: 'link'; kind: LinkKind; id: string; at: number };

export const linkToken = (kind: LinkKind, id: string) => `[[${kind}:${id}]]`;
export const hasLinks = (s: string) => s.includes('[[') && new RegExp(RE.source).test(s);

/** Text split into plain runs and links; text without links comes back as one run. */
export function parseLinks(s: string): Seg[] {
  const out: Seg[] = []; let at = 0;
  for (const m of s.matchAll(RE)) {
    if (m.index > at) out.push({ t: 'text', s: s.slice(at, m.index), at });
    out.push({ t: 'link', kind: m[1] as LinkKind, id: m[2]!, at: m.index });
    at = m.index + m[0].length;
  }
  if (at < s.length || !out.length) out.push({ t: 'text', s: s.slice(at), at });
  return out;
}

/** The ids of the items the text links to, once each, in order. */
export const linkedItems = (s: string) => [...new Set(parseLinks(s).flatMap(x => x.t === 'link' && x.kind === 'item' ? [x.id] : []))];

/** The picker's trigger before the caret: `#` or `[[` at the start of a word (text start, after a space or an opening
 * bracket), followed by the query typed so far, which holds no space. null when there's none. */
export function linkTrigger(s: string, caret: number): { start: number; q: string } | null {
  let i = caret;
  while (i > 0 && caret - i < 64 && !/[\s#[]/.test(s[i - 1]!)) i--;
  const ok = (p: number) => p === 0 || /[\s([{]/.test(s[p - 1]!);
  if (s.slice(i - 2, i) === '[[' && ok(i - 2)) return { start: i - 2, q: s.slice(i, caret) };
  if (s[i - 1] === '#' && ok(i - 1)) return { start: i - 1, q: s.slice(i, caret) };
  return null;
}

/** The people whose shown name has q in it, as the server matches them. */
export const whoFits = <P extends { name: string }>(ps: readonly P[], q: string): P[] => ps.filter(p => p.name.toLowerCase().includes(q.toLowerCase()));

/** The same for people: `@` at the start of a word, in a field that mentions people (#693). */
export function mentionTrigger(s: string, caret: number): { start: number; q: string } | null {
  let i = caret;
  while (i > 0 && caret - i < 64 && !/[\s@]/.test(s[i - 1]!)) i--;
  return s[i - 1] === '@' && (i === 1 || /[\s([{]/.test(s[i - 2]!)) ? { start: i - 1, q: s.slice(i, caret) } : null;
}

/** Text split into plain runs and the mentions in it (hit): names are what may follow an @, in lower case, longest first. */
export function splitMentions(s: string, names: readonly string[]): { s: string; hit: boolean; at: number }[] {
  const out: { s: string; hit: boolean; at: number }[] = [], low = s.toLowerCase(), by = [...names].sort((a, b) => b.length - a.length);
  let from = 0;
  for (let i = low.indexOf('@'); i >= 0; i = low.indexOf('@', i + 1)) {
    if (i && /[\w@]/.test(s[i - 1]!)) continue;
    const n = by.find(x => low.startsWith(x, i + 1) && !/\w/.test(s[i + 1 + x.length] ?? ''));
    if (!n) continue;
    if (i > from) out.push({ s: s.slice(from, i), hit: false, at: from });
    out.push({ s: s.slice(i, i + 1 + n.length), hit: true, at: i });
    from = i + 1 + n.length; i = from - 1;
  }
  if (from < s.length || !out.length) out.push({ s: s.slice(from), hit: false, at: from });
  return out;
}

/** The @words that reached nobody: "@Mo" when no name in names follows that @. */
export const missedMentions = (s: string, names: readonly string[]) =>
  splitMentions(s, names).filter(x => !x.hit).flatMap(x => [...x.s.matchAll(/(?:^|[\s([{])(@[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*)/gu)].map(m => m[1]!));

/** One thing the picker offers: key, the ticket key or outline number; type, the prefix it shows. */
export interface LinkHit { kind: LinkKind; id: string; key: string; code: string; name: string; type: string }

/** How well q matches s, letters in order (lower is better), or -1: a prefix beats a substring, which beats a scattered
 * match; the scattered ones rank by how spread out they are. */
export function fuzzy(q: string, s: string): number {
  if (!q) return 0;
  const a = q.toLowerCase(), b = s.toLowerCase();
  if (b.startsWith(a)) return 0;
  const sub = b.indexOf(a);
  if (sub >= 0) return 1 + (/\W/.test(b[sub - 1]!) ? 0 : 1);
  let j = 0, first = -1, last = 0;
  for (let i = 0; i < b.length && j < a.length; i++) if (b[i] === a[j]) { if (first < 0) first = i; last = i; j++ }
  return j < a.length ? -1 : 3 + (last - first) / b.length;
}

/** The hits for q, best first by their best field (key, outline number, name), at most max; ties keep the pool's order. */
export function rankLinks(pool: LinkHit[], q: string, max = 8): LinkHit[] {
  const sc = (h: LinkHit) => { const xs = [h.key, h.code, h.name].map(f => (f ? fuzzy(q, f) : -1)).filter(x => x >= 0); return xs.length ? Math.min(...xs) : -1 };
  return pool.map((h, i) => [sc(h), i, h] as const).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map(x => x[2]);
}

/** Everything linkable in the open plan: items in outline order (milestones, externals, then the tree), then live
 * decisions and RAID entries while their log is on. */
export function linkPool(S: Plan, C: Computed, decOn: boolean, raidOn: boolean): LinkHit[] {
  const out: LinkHit[] = [], seen = new Set<string>();
  const add = (n: Item) => { if (seen.has(n.id)) return; seen.add(n.id); out.push({ kind: 'item', id: n.id, key: tkKey(n), code: C.lbl[n.id] || C.code[n.id] || '', name: n.name || '', type: '' }) };
  [...C.mss, ...C.exts].forEach(add);
  const walk = (p: string) => (C.kids[p] || []).forEach(n => { add(n); walk(n.id) });
  walk('root');
  if (decOn) for (const d of live(S.decisions)) out.push({ kind: 'dec', id: d.id, key: '', code: '', name: d.title || 'Untitled decision', type: `Decision, ${DST[d.status].toLowerCase()}` });
  if (raidOn) for (const r of live(S.raid)) out.push({ kind: 'raid', id: r.id, key: '', code: '', name: r.title || `Untitled ${RAIDT[r.type].toLowerCase()}`, type: RAIDT[r.type] });
  return out;
}

/** What a link shows: its key or name, and its type, or null when what it points at is gone. Archived entries still
 * resolve (they're out of the picker, not deleted). */
export function linkLabel(S: Plan, C: Computed, kind: LinkKind, id: string): { text: string; type: string } | null {
  if (kind === 'item') { const n = C.map[id]; return n ? { text: tkKey(n) || n.name || C.lbl[id] || 'Untitled', type: '' } : null }
  if (kind === 'dec') { const d = S.decisions?.find(x => x.id === id); return d ? { text: d.title || 'Untitled decision', type: 'Decision' } : null }
  const r = S.raid?.find(x => x.id === id);
  return r ? { text: r.title || `Untitled ${RAIDT[r.type].toLowerCase()}`, type: RAIDT[r.type] } : null;
}

/** A link's chip text: its label with the type in front for a decision or RAID entry, or '' when it's gone. */
export function chipText(S: Plan, C: Computed, kind: LinkKind, id: string): string {
  const x = linkLabel(S, C, kind, id);
  return x ? (x.type ? `${x.type}: ${x.text}` : x.text) : '';
}

/** The chip text of every link in text, keyed `kind:id`, to keep with something that must not change after (a saved
 * Status report): a later rename or delete then leaves it as it was. */
export function freezeLinks(text: string, S: Plan, C: Computed): Record<string, string> {
  const out: Record<string, string> = {};
  for (const x of parseLinks(text)) if (x.t === 'link') out[`${x.kind}:${x.id}`] = chipText(S, C, x.kind, x.id);
  return out;
}

/** An entry's linked items with those its text links to added, once each and only while they exist; the same array when
 * nothing is new. Removing a link from the text doesn't unlink (#353). */
export function withTextLinks(items: string[], text: string, S: Plan): string[] {
  const add = linkedItems(text).filter(x => !items.includes(x) && S.items.some(t => t.id === x));
  return add.length ? [...items, ...add] : items;
}

/** text with each link written out for a person to read where chips can't be drawn (a Grid cell, a tooltip, CSV and
 * Jira CSV exports, report rows, search): an item as `KEY name` or its name, a decision or RAID entry as `Type: title`,
 * a deleted one as `(item gone)` and so on. Text without links comes back as it is. Items come from C.map, so a Grid
 * of thousands of linked notes stays linear. */
export function linksText(text: string, S: Plan, C: Computed): string {
  if (!hasLinks(text)) return text;
  return parseLinks(text).map(x => {
    if (x.t === 'text') return x.s;
    if (x.kind === 'item') { const n = C.map[x.id]; if (!n) return `(${GONE.item})`; const k = tkKey(n), nm = n.name || 'Untitled'; return k ? `${k} ${nm}` : nm }
    if (x.kind === 'dec') { const d = S.decisions?.find(e => e.id === x.id); return d ? `Decision: ${d.title || 'Untitled decision'}` : `(${GONE.dec})` }
    const r = S.raid?.find(e => e.id === x.id);
    return r ? `${RAIDT[r.type]}: ${r.title || 'Untitled'}` : `(${GONE.raid})`;
  }).join('');
}
