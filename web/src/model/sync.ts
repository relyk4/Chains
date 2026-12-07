// A plan's live sync (sync.js): a server pull turned into Jira-CSV rows, run through the import's matcher, then the
// fields the tracker owns follow it. Never deletes: issues gone from the pull are only reported (syncGone).
import { hasPs, okUrl, tkUrl } from './core';
import { buildImport, IFIELDS, impApply, type FieldMap, type ImportSrc, type Matched } from './import';
import type { Item, Plan } from './types';

export interface SyncRec {
  key: string; title: string; type: string; parent_key?: string; status?: string; status_category?: string; assignee?: string;
  start?: string; due?: string; done?: string; blocks?: string[]; labels?: string[]; release?: string; sprint?: string; url?: string;
}
/** GET/POST api/plans/:id/sync. records is absent before a first pull; running while one is in flight. A type, not an
 * interface, so an error reply's body (a Record) can be read as one. */
export type SyncState = { int?: string; scope?: string; label: string; ts?: number; records?: SyncRec[]; owns?: string[]; error?: string; running?: boolean };

/** Rows in the Jira CSV's columns, with the import's field map set directly instead of guessed. */
function syncRows(st: SyncState & { records: SyncRec[] }): ImportSrc {
  const cat = new Map([['todo', 'To Do'], ['doing', 'In Progress'], ['done', 'Done']]), m: FieldMap = Object.fromEntries(IFIELDS.map(([f]) => [f, -1]));
  Object.assign(m, { key: 0, name: 1, type: 2, parent: 3, status: 4, cat: 5, owner: 6, startBy: 7, due: 8, doneOn: 9, blocks: 10, labels: 11, rel: 12, sprint: 13 });
  const rows = st.records.map(r => [r.key, r.title, r.type, r.parent_key, r.status, cat.get(r.status_category ?? '') || '', r.assignee, r.start, r.due, r.done, (r.blocks || []).join(','), (r.labels || []).join(','), r.release, r.sprint].map(v => String(v ?? '')));
  return { head: ['Issue key', 'Summary', 'Issue Type', 'Parent', 'Status', 'Status Category', 'Assignee', 'Start date', 'Due date', 'Resolved', 'Outward issue link (Blocks)', 'Labels', 'Fix Version/s', 'Sprint'], rows, m, place: { feat: { name: 'Ungrouped' }, obj: { name: 'From ' + st.label } } };
}
/** Applies a pull to plan P. Fields the tracker owns (st.owns) follow it even when it blanked them; plan-only things stay. */
export function syncApply(P: Plan, st: SyncState & { records: SyncRec[] }): Matched {
  const x = impApply(P, buildImport(syncRows(st))), by = new Map(st.records.map(r => [r.key.toLowerCase(), r])), own = new Set(st.owns || []);
  const rec = (it: Item) => by.get(String(it.key || '').trim().toLowerCase());
  for (const [e, it] of x.upd) { if (!rec(e)) continue; if (own.has('owner') && e.owner !== (it.owner || '')) { e.owner = it.owner || ''; delete e.ownerId } if (own.has('due')) e.due = it.due || ''; if (own.has('startBy')) e.startBy = it.startBy || ''
    // Back in the backlog: a blank sprint clears it (#336).
    if (own.has('sprint') && hasPs(e.type)) { if (it.sprint) e.sprint = it.sprint; else delete e.sprint } }
  for (const it of [...x.upd.map(u => u[0]), ...x.add]) { const r = rec(it); if (r && okUrl(r.url) && !it.url && tkUrl(P, it) !== r.url) it.url = r.url! }
  return x;
}
/** Items with a ticket key that the last pull didn't return: deleted, moved or outside the scope now. */
export function syncGone(P: Plan, st: { records: SyncRec[] }) {
  const ks = new Set(st.records.map(r => r.key.toLowerCase()));
  return P.items.filter(i => (i.type === 'task' || i.type === 'feat' || i.type === 'obj') && String(i.key || '').trim() && !ks.has(i.key.trim().toLowerCase()));
}

const SYST: Record<string, string> = { todo: 'Not started', doing: 'In progress', done: 'Done' };
export interface Change { item_id: string; key: string; status?: string; assignee?: string; due?: string; blocks?: string[] }
/** What Send changes would write: status (not Blocked), owner, due and Blocks links per keyed task; keyless tasks to create. */
export function syncPending(S: Plan, st: { records: SyncRec[] }, canCreate: boolean) {
  const by = new Map(st.records.map(r => [r.key.toLowerCase(), r])), ch: Change[] = [], make: { item_id: string }[] = [], say: string[] = [];
  for (const it of S.items) {
    if (it.type !== 'task') continue; const k = String(it.key || '').trim();
    if (!k) { if (canCreate) { make.push({ item_id: it.id }); say.push(`New issue: ${it.name || 'Untitled'}`) } continue }
    const r = by.get(k.toLowerCase()); if (!r) continue; const c: Change = { item_id: it.id, key: r.key }, w: string[] = [];
    if (SYST[it.status] && it.status !== r.status_category) { c.status = it.status; w.push('status ' + SYST[it.status]) }
    if ((it.owner || '') !== (r.assignee || '')) { c.assignee = it.owner; w.push('assignee ' + (it.owner || 'none')) }
    if ((it.due || '') !== (r.due || '')) { c.due = it.due; w.push('due ' + (it.due || 'none')) }
    const has = new Set((r.blocks || []).map(b => b.toLowerCase())), bl = S.items.filter(t => t.type === 'task' && String(t.key || '').trim() && t.deps.some(l => l.id === it.id)).map(t => t.key.trim()).filter(b => !has.has(b.toLowerCase()));
    if (bl.length) { c.blocks = bl; w.push('blocks ' + bl.join(', ')) }
    if (w.length) { ch.push(c); say.push(`${r.key}: ${w.join('; ')}`) }
  }
  return { changes: ch, create: make, say };
}
