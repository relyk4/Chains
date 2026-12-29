// The open plan's side of search (#242): every item, release, decision and RAID entry with what the shared rule (shared/search.ts) matches,
// in outline order, and the ranking. Pure: the page's search box and Find on map both read it.
import { itemOnly, matches, snippet, type Fields, type Query } from '../../../shared/search';
import { DST, live, RAIDS, RAIDT, ROAM, RST, raidLate } from './core';
import { fieldsOf } from './query';
import { linksText } from './textLinks';
import { itemState, rowsVisible, stateSay, tasksUnder } from './compute';
import { tlItemDates } from './timeline';
import { DEFAULT_ID } from './gridCols';
import { viewKeeps, viewTree } from './gridView';
import type { Computed, GridView, Item, Plan, Row } from './types';

export interface PlanHit { kind: 'item' | 'rel' | 'dec' | 'raid'; id: string; type?: string; eff?: string; code: string; name: string; owner: string; st: string; f: Fields; notes: string }

/** Everything findable in the open plan: items in outline order, then releases, then decisions while the Decision log is on (#330),
 * then RAID entries while Risks & issues is on (#328); day (YYYY-MM-DD) decides which are late. */
export function planPool(S: Plan, C: Computed, decOn = false, raidOn = false, day = ''): PlanHit[] {
  const out: PlanHit[] = [], ord: Record<string, number> = {}, pn = (S.title || '').toLowerCase(); let i = 0;
  const walk = (p: string) => (C.kids[p] || []).forEach(n => { ord[n.id] = i++; walk(n.id) }); walk('root');
  const of = fieldsOf(S, C);
  for (const n of [...S.items].sort((a, b) => (ord[a.id] ?? 1e9) - (ord[b.id] ?? 1e9))) {
    const code = C.code[n.id] || '', lbl = C.lbl[n.id] || code, ts = n.type === 'obj' || n.type === 'feat' ? tasksUnder(C, n) : null, eff = itemState(C, n) || '';
    const st = ts ? `${ts.filter(t => t.status === 'done').length}/${ts.length} done` : stateSay(C, n), { f, notes } = of(n);
    out.push({ kind: 'item', id: n.id, type: n.type, eff, code: lbl, name: n.name || '', owner: n.owner || '', st, notes, f });
  }
  for (const r of S.releases) {
    const x = C.rel.find(s => s.r.id === r.id), hay = [r.name, 'release', r.target, RST[r.status]].join('\n').toLowerCase();
    out.push({ kind: 'rel', id: r.id, code: '', name: r.name || 'Untitled release', owner: '', st: RST[r.status] || '', notes: r.notes || '',
      f: { type: 'rel', status: [r.status, (RST[r.status] || '').toLowerCase()], owner: '', release: (r.name || '').toLowerCase(), plan: pn, hay, notes: (r.notes || '').toLowerCase(), late: !!x?.od, risk: !!x?.rk } });
  }
  for (const d of decOn ? live(S.decisions) : []) {
    const notes = linksText([d.decision, d.why, d.options].join('\n'), S, C), hay = [d.title, 'decision', DST[d.status], d.by, d.date].join('\n').toLowerCase();
    out.push({ kind: 'dec', id: d.id, type: 'dec', code: '', name: d.title || 'Untitled decision', owner: d.by, st: DST[d.status], notes,
      f: { type: 'dec', status: [d.status, DST[d.status].toLowerCase()], owner: d.by.toLowerCase(), release: '', plan: pn, hay, notes: notes.toLowerCase() } });
  }
  for (const r of raidOn ? live(S.raid) : []) {
    const st = r.roam ? ROAM[r.roam] : RAIDS[r.status], hay = [r.title, 'raid', RAIDT[r.type], st, r.owner, r.due].join('\n').toLowerCase(), notes = linksText(r.notes, S, C);
    out.push({ kind: 'raid', id: r.id, type: 'raid', code: '', name: r.title || `Untitled ${RAIDT[r.type].toLowerCase()}`, owner: r.owner, st: `${RAIDT[r.type]}, ${st}`, notes,
      f: { type: 'raid', status: [r.status, r.roam ?? ''], owner: r.owner.toLowerCase(), release: '', plan: pn, hay, notes: notes.toLowerCase(), late: !!day && raidLate(r, day) } });
  }
  return out;
}

/** The hits for q, best first: an exact ID, a name starting with the first word, a name holding every word, the rest. */
export function rankHits<T extends { name: string; code: string; f: Fields }>(all: T[], q: Query): T[] {
  const hits = all.filter(h => matches(h.f, q)), ws = q.words;
  if (!ws.length) return hits;
  const sc = (h: T) => { const nm = h.name.toLowerCase(), cd = h.code.toLowerCase(); return ws.some(w => cd === w) ? 0 : nm.startsWith(ws[0]!) ? 1 : ws.every(w => nm.includes(w)) ? 2 : 3 };
  return hits.map((h, i) => [sc(h), i, h] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}

/** The plans whose name holds what is typed, as it stands or as words in any order; a name that starts with it first, and
 * live plans before archived ones. A filter other than plan: is about items. */
export function findPlans<T extends { name: string; archived?: boolean }>(all: readonly T[], q: Query, typed: string): T[] {
  const t = typed.trim().toLowerCase(), words = !itemOnly(q) && (q.words.length > 0 || !!q.f.plan);
  const at = (p: T) => { const n = p.name.toLowerCase(); return n === t ? 0 : n.startsWith(t) ? 1 : n.includes(t) ? 2 : words && (!q.f.plan || n.includes(q.f.plan)) && q.words.every(w => n.includes(w)) ? 3 : -1 };
  return all.flatMap((p, i) => { const s = at(p); return s < 0 ? [] : [[p.archived ? 1 : 0, s, i, p] as const] }).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3]);
}

/** The notes snippet a hit shows: only when a word matched there and not elsewhere. */
export const hitSnippet = (h: PlanHit, q: Query) => snippet(h.notes, h.f.hay, q.words);

const isItem = (r: Row): r is Item => r.type !== 'msh' && r.type !== 'exth' && r.type !== 'nph' && r.type !== 'lane';
/** The items a view draws once its collapsed rows open: those the Filter keeps (on the Grid, its view's filters), and on
 * the Gantt only dated ones while Dated items only is on. */
export function drawable(S: Plan, C: Computed, view: string, prioRows: boolean, gv: GridView): Set<string> {
  if (view === 'grid') {
    const ok = viewKeeps(S, C, gv, gv.id === DEFAULT_ID ? C.fs : null), tree = viewTree(gv);
    return new Set(S.items.filter(it => ok(it) && (!tree || !C.hr || C.hr.has(it.id))).map(it => it.id));
  }
  const only = view === 'gantt' && S.tl.only;
  return new Set(rowsVisible(S, C, { prio: view === 'map' && prioRows, col: new Set() })
    .flatMap(r => isItem(r) && !(only && !tlItemDates(C, r).length) ? [r.id] : []));
}

/** A pick to come back to: an item, release, decision or RAID entry of a plan, a plan, a person or a sprint. */
export interface Recent { kind: 'item' | 'rel' | 'dec' | 'raid' | 'plan' | 'person' | 'sprint' | 'pi'; id: string; plan?: string; name: string; sub: string; team?: number | null }
/** The picks as things are now (#687): a plan under its current name, and nothing of a plan that is archived, deleted or
 * closed to this person (none of those are in plans). nameHere: what an entry of the open plan (cur) is called; null
 * when it is gone. An item of another plan keeps the name it had: only that plan knows better. */
export function freshPicks(picks: readonly Recent[], plans: readonly { id: string; name: string }[], cur: string | null, nameHere: (p: Recent) => string | null): Recent[] {
  const byId = new Map(plans.map(p => [p.id, p.name]));
  return picks.flatMap((p): Recent[] => {
    const id = p.kind === 'plan' ? p.id : p.plan;
    if (id === undefined) return [p];
    const plan = byId.get(id);
    if (p.kind !== 'plan' && id === cur) { const name = nameHere(p); return name === null ? [] : [{ ...p, name }] }
    if (plan === undefined) return [];
    return [p.kind === 'plan' ? { ...p, name: plan } : { ...p, sub: plan }];
  });
}
