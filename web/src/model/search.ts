// The open plan's side of search (#242): every item and release with what the shared rule (shared/search.ts) matches,
// in outline order, and the ranking. Pure: the page's search box and Find on map both read it.
import { matches, snippet, type Fields, type Query } from '../../../shared/search';
import { KIND, LBL, RST, tkKey } from './core';
import { tasksUnder } from './compute';
import type { Computed, Plan } from './types';

export interface PlanHit { kind: 'item' | 'rel'; id: string; type?: string; eff?: string; code: string; name: string; owner: string; st: string; f: Fields; notes: string }

/** Everything findable in the open plan: items in outline order, then releases. */
export function planPool(S: Plan, C: Computed): PlanHit[] {
  const out: PlanHit[] = [], ord: Record<string, number> = {}, pn = (S.title || '').toLowerCase(); let i = 0;
  const walk = (p: string) => (C.kids[p] || []).forEach(n => { ord[n.id] = i++; walk(n.id) }); walk('root');
  const relName = new Map(S.releases.map(r => [r.id, r.name || '']));
  for (const n of [...S.items].sort((a, b) => (ord[a.id] ?? 1e9) - (ord[b.id] ?? 1e9))) {
    const code = C.code[n.id] || '', lbl = C.lbl[n.id] || code, ts = n.type === 'obj' || n.type === 'feat' ? tasksUnder(C, n) : null, eff = C.eff[n.id] || '';
    const st = ts ? `${ts.filter(t => t.status === 'done').length}/${ts.length} done` : LBL[eff] || '';
    const rel = relName.get(C.relOf[n.id] || n.rel) ?? '', df = C.df[n.id] || {};
    const hay = [n.name, lbl, code, tkKey(n), n.owner, n.team, KIND[n.type], LBL[eff], rel].join('\n').toLowerCase();
    out.push({ kind: 'item', id: n.id, type: n.type, eff, code: lbl, name: n.name || '', owner: n.owner || '', st, notes: n.notes || '',
      f: { type: n.type, status: [n.status, eff, (LBL[eff] || '').toLowerCase()], owner: (n.owner || '').toLowerCase(), release: rel.toLowerCase(), plan: pn, hay, notes: (n.notes || '').toLowerCase(), late: !!(df.ls || df.od), risk: !!df.rk } });
  }
  for (const r of S.releases) {
    const x = C.rel.find(s => s.r.id === r.id), hay = [r.name, 'release', r.target, RST[r.status]].join('\n').toLowerCase();
    out.push({ kind: 'rel', id: r.id, code: '', name: r.name || 'Untitled release', owner: '', st: RST[r.status] || '', notes: r.notes || '',
      f: { type: 'rel', status: [r.status, (RST[r.status] || '').toLowerCase()], owner: '', release: (r.name || '').toLowerCase(), plan: pn, hay, notes: (r.notes || '').toLowerCase(), late: !!x?.od, risk: !!x?.rk } });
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

/** The notes snippet a hit shows: only when a word matched there and not elsewhere. */
export const hitSnippet = (h: PlanHit, q: Query) => snippet(h.notes, h.f.hay, q.words);
