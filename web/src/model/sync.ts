// A plan's live sync (sync.js): a server pull turned into Jira-CSV rows, run through the import's matcher, then the
// fields the tracker owns follow it. Never deletes: issues gone from the pull are only reported (syncGone).
import { stByName, stOf } from './statuses';
import { hasPs, nid, okSp, okUrl, pl, tkUrl } from './core';
import { normLabels } from './labels';
import { cfNamed, cfOpts, cfParse, cfText, setCustom } from './fields';
import { eq } from '../../../shared/eq';
import { shortHash } from '../../../shared/hash';
import { buildImport, IFIELDS, impApply, type FieldMap, type ImportSrc, type Matched } from './import';
import type { CField, CFieldType, CValue, Item, Plan } from './types';

export interface SyncRec {
  key: string; title: string; type: string; parent_key?: string; status?: string; status_category?: string; assignee?: string;
  start?: string; due?: string; done?: string; blocks?: string[]; labels?: string[]; release?: string; sprint?: string; url?: string;
  /** The issue's description (#360), as plain text with light Markdown. */
  notes?: string;
  /** Mapped tracker fields (#360) by plan field name. */
  custom?: Record<string, CValue>;
  /** Story points (#538), null when the issue has none. */
  sp?: number | null;
}
/** A tracker field an admin mapped to a plan custom field (#360); write: Send changes may write it back. */
export interface SyncField { name: string; type: CFieldType; write: boolean }
/** GET/POST api/plans/:id/sync. records is absent before a first pull; running while one is in flight. A type, not an
 * interface, so an error reply's body (a Record) can be read as one. */
export type SyncState = { int?: string; scope?: string; label: string; ts?: number; records?: SyncRec[]; owns?: string[]; fields?: SyncField[]; warnings?: string[]; error?: string; running?: boolean };

/** Rows in the Jira CSV's columns, with the import's field map set directly instead of guessed. Mapped fields follow,
 * one column each under the plan field's name, which the import reads into custom values. */
function syncRows(st: SyncState & { records: SyncRec[] }, mapped: readonly (readonly [SyncField, CField])[], fields: readonly CField[]): ImportSrc {
  const cat = new Map([['todo', 'To Do'], ['doing', 'In Progress'], ['done', 'Done']]), m: FieldMap = Object.fromEntries(IFIELDS.map(([f]) => [f, -1]));
  Object.assign(m, { key: 0, name: 1, type: 2, parent: 3, status: 4, cat: 5, owner: 6, startBy: 7, due: 8, doneOn: 9, blocks: 10, labels: 11, rel: 12, sprint: 13, notes: 14 });
  // Labels follow only a tracker that owns them (Jira, #382); otherwise only the Jira download's type markers are read.
  const ownL = (st.owns || []).includes('labels'), labs = (r: SyncRec) => (r.labels || []).filter(l => ownL || /^relyk-(milestone|external)$/i.test(l));
  const rows = st.records.map(r => [r.key, r.title, r.type, r.parent_key, r.status, cat.get(r.status_category ?? '') || '', r.assignee, r.start, r.due, r.done, (r.blocks || []).join(','), labs(r).join(','), r.release, r.sprint, r.notes, ...mapped.map(([s]) => r.custom?.[s.name])].map(v => String(v ?? '')));
  return { head: ['Issue key', 'Summary', 'Issue Type', 'Parent', 'Status', 'Status Category', 'Assignee', 'Start date', 'Due date', 'Resolved', 'Outward issue link (Blocks)', 'Labels', 'Fix Version/s', 'Sprint', 'Description', ...mapped.map(([, f]) => f.name)], rows, m, fields, place: { feat: { name: 'Ungrouped' }, obj: { name: 'From ' + st.label } } };
}
/** The plan field a mapping fills: the one it was linked to (S.sync.fields, so a renamed field stays linked), else the
 * one of its name. */
function planField(S: Plan, m: SyncField) {
  const id = S.sync?.fields?.[m.name];
  return (id ? S.fields?.find(f => f.id === id) : undefined) ?? cfNamed(S, m.name);
}
const mismatch = (f: CField, m: SyncField, label: string) => `${f.name} is a ${f.type} field in this plan but ${label} sends ${m.type}, so it was not synced. Change its type or the mapping.`;
/** The plan fields the mapped tracker fields fill, made where the plan has none and linked by id. A field of another
 * type is skipped with a warning, its values kept. A choice field gains the values the pull holds as choices (options
 * only grow). Replaces S.fields only when it changed (gridCols.defaultView() keys on it). */
function syncFields(P: Plan, st: SyncState & { records: SyncRec[] }, say: string[]): [SyncField, CField][] {
  const fs = [...P.fields ?? []], out: [SyncField, CField][] = [], ids: Record<string, string> = {}; let changed = false;
  for (const m of st.fields ?? []) {
    let f = planField({ ...P, fields: fs }, m);
    if (!f) { f = { id: nid(), name: m.name, type: m.type, ...(m.type === 'select' ? { options: [] } : {}) }; fs.push(f); changed = true }
    ids[m.name] = f.id;
    if (f.type !== m.type) { say.push(mismatch(f, m, st.label)); continue }
    if (f.type === 'select') {
      const opts = cfOpts([...f.options ?? [], ...st.records.map(r => r.custom?.[m.name]).filter(v => v !== undefined)]);
      if (opts.length !== (f.options ?? []).length) { const g: CField = { ...f, options: opts }; fs[fs.indexOf(f)] = g; f = g; changed = true }
    }
    out.push([m, f]);
  }
  if (changed) P.fields = fs;
  if (P.sync && JSON.stringify(P.sync.fields ?? {}) !== JSON.stringify(ids)) { if (Object.keys(ids).length) P.sync.fields = ids; else delete P.sync.fields }
  return out;
}
/** A value's hash for it.synced; undefined for blank, which is stored as nothing. */
const hv = (v: CValue | undefined) => v === undefined || v === '' ? undefined : shortHash(String(v));
/** Whether an objective's or feature's Start follows the tracker (#557): Jira with a start field, or GitLab, whose epics
 * carry a start date even though its issues don't (so GitLab never owns a task's startBy). */
const grpStart = (st: { owns?: string[]; int?: string }) => (st.owns || []).includes('startBy') || st.int === 'gitlab';
/** An epic's (or initiative's) Start and Due for its objective or feature (#557). Due before Start can't be kept (the plan
 * refuses it), so then Due is kept and Start dropped. */
function grpDays(r: SyncRec) {
  const due = r.due || '', sb = r.start || '';
  return { due, sb: due && sb && sb > due ? '' : sb };
}
/** Labels and story points from the record itself, not the import's comma-joined column, so a GitLab label holding a comma
 * stays one label (#538). A record with no SP (GitLab Free, an unestimated issue) leaves the task's own. */
function owned(it: Item, r: SyncRec, own: Set<string>) {
  if (own.has('labels')) { const ls = normLabels((r.labels ?? []).filter(l => !/^relyk-(milestone|external)$/i.test(l))); if (ls.length) it.labels = ls; else delete it.labels }
  if (own.has('sp') && it.type === 'task' && okSp(r.sp)) it.sp = r.sp;
}
const few = (ks: string[]) => ks.slice(0, 5).join(', ') + (ks.length > 5 ? ` and ${ks.length - 5} more` : '');
/** A task whose Blocked was set in the plan, not brought by the tracker (#667): a pull keeps it and Send leaves it out. */
const ownBlocked = (it: Item) => it.type === 'task' && it.status === 'blocked' && it.synced?.blocked !== true;
const OWN: [string, string][] = [['name', 'names'], ['status', 'status'], ['owner', 'assignee'], ['due', 'due dates'], ['startBy', 'start dates'], ['labels', 'labels'], ['sp', 'story points'], ['sprint', 'sprints']];
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
/** Live sync's paragraph for one tracker (kind), from the fields its pulls own: what it decides here, and what Send changes writes. */
export function ownsSay(kind: string, label: string, owns: readonly string[]): { pull: string; send: string } {
  const jira = kind === 'jira', gh = kind === 'github';
  return {
    pull: `${label} decides ${list(OWN.filter(([k]) => owns.includes(k)).map(([, w]) => w))}${gh ? '; its issues have no dates or Blocks links, so those are the plan\'s own' : ' (and adds Blocks links)'}. `
      + "Blocked is the plan's own: a task you mark Blocked here stays so until you change its status here or the issue is done. "
      + (jira ? 'It fills notes from the description and mapped custom fields, but never over your own edits. ' : '')
      + 'The plan keeps its steps, link types and lag, pins and where items sit. ',
    send: gh ? "whether this plan's tasks are done (closed) or not (open), and their assignee" : `this plan's status, assignee, due dates${jira ? ', Blocks links and writable custom fields' : ' and Blocks links'}`,
  };
}
/** The toast after Send changes, in issues like the dialog that sent them: one with any field refused counts as failed. */
export function sentSay(label: string, total: number, results: readonly { ok: boolean; item_id?: unknown; key?: string; field: string; error: string }[]): string {
  const bad = results.filter(x => !x.ok), n = new Set(bad.map(x => x.item_id ?? x.key)).size;
  if (!n) return `Sent ${total} ${total === 1 ? 'change' : 'changes'} to ${label}.`;
  return `Sent ${total - n} of ${total} to ${label}. ${n} failed: ${bad.slice(0, 2).map(x => `${x.key || 'new issue'} ${x.field}: ${x.error}`).join('; ')}`;
}
/** What Send changes says about the tasks it leaves Blocked in the plan only; '' when there is none. */
export const heldSay = (keys: string[], label: string) => keys.length ? `Blocked is not sent: it is this plan's own mark, and ${label} keeps its status for ${few(keys)}.` : '';
/** The plan's items a pull left without a ticket key because they could be one of several issues (synced.twin, #860), and
 * a test of whether an item is one or under one. It ends when the item gets a key or no keyed item has its name. */
function unlinked(P: Plan) {
  const k = (i: Item) => `${i.type}\n${i.type === 'task' ? i.parent ?? '' : ''}\n${i.name.trim().toLowerCase()}`, keyed = (i: Item) => !!String(i.key || '').trim();
  const has = new Set(P.items.filter(keyed).map(k)), own = P.items.filter(i => i.synced?.twin && !keyed(i) && has.has(k(i))), ids = new Set(own.map(i => i.id)), by = new Map(P.items.map(i => [i.id, i]));
  const under = (i: Item | undefined): boolean => !!i && (ids.has(i.id) || (!!i.parent && under(by.get(i.parent))));
  return { own, under };
}
/** What a pull, and Send changes, say of those items; '' when there is none. */
export const unlinkedSay = (names: string[], label: string) => names.length ? `Not linked to ${label}, because more than one item or issue has the name: ${few(names)}. The issues came in as new items, and Send changes makes none for ${names.length === 1 ? 'this one' : 'these'}. If ${names.length === 1 ? 'it' : 'one'} is an issue that came in, delete the new item and put its ticket key on the old one; if not, give it another name.` : '';
/** Applies a pull to plan P. Fields the tracker owns (st.owns) follow it even when it blanked them; plan-only things
 * stay. Notes and mapped fields follow the tracker only while the local value is still what the last pull brought
 * (it.synced), or empty notes: a local edit is never overwritten, and a tracker change under one is said in `say`.
 * Blocked set in the plan is the plan's own state (#667): it stays until the status is changed in the plan or the
 * tracker says Done, also while the tracker says Blocked too, and `say` names the tasks. `once` (#666) is the part of
 * `say` that only this pull can tell: a change under a local edit is noticed by the pull that brings it, and the next
 * pull finds nothing new. */
export function syncApply(P: Plan, st: SyncState & { records: SyncRec[] }): Matched & SyncNotes {
  const say: string[] = [], mapped = syncFields(P, st, say);
  const was = new Map(P.items.map(i => [i.id, { notes: i.notes, custom: i.custom && { ...i.custom }, own: ownBlocked(i) ? { said: i.synced?.blocked === 'plan', st: i.st, startedOn: i.startedOn, doneOn: i.doneOn } : null }]));
  // A pull makes only the links between the issues it holds, as before #862.
  const b = { ...buildImport(syncRows(st, mapped, P.fields ?? [])), refs: [], live: true }, x = impApply(P, b), by = new Map(st.records.map(r => [r.key.toLowerCase(), r])), own = new Set(st.owns || []);
  const rec = (it: Item) => by.get(String(it.key || '').trim().toLowerCase());
  const desc: string[] = [], kept: string[] = [], held: string[] = [];
  /** tb: the tracker itself says Blocked (the import read its status so). */
  const follow = (e: Item, r: SyncRec, tb: boolean) => {
    const w = was.get(e.id), base = e.synced ?? {}, next: NonNullable<Item['synced']> = {}, d = r.notes ?? '';
    // An unmarked Blocked is from before the mark, so while the tracker says Blocked too it is taken as the tracker's.
    const mine = w?.own && (!tb || w.own.said) && e.status !== 'done' ? w.own : null;
    if (mine) {
      // The import cleared the actual dates of a task it took back to Not started; they are the Blocked task's still.
      e.status = 'blocked'; e.startedOn ||= mine.startedOn; e.doneOn ||= mine.doneOn; if (mine.st) e.st = mine.st; else delete e.st;
      next.blocked = 'plan'; if (!tb) held.push(r.key);
    } else if (tb && e.type === 'task') next.blocked = true;
    if (w) { e.notes = w.notes; if (w.custom) e.custom = w.custom; else delete e.custom }
    if (!e.notes.trim() || hv(e.notes) === base.notes) e.notes = d;
    else if (hv(d) !== base.notes && d !== e.notes) desc.push(r.key);
    if (d) next.notes = hv(d);
    for (const [m, f] of mapped) {
      const v = cfParse(f, r.custom?.[m.name]), jv = v === null ? '' : v, loc = e.custom?.[f.id], b = base.custom?.[f.id], h = hv(jv);
      if (hv(loc) === b) setCustom(e, f.id, jv); else if (h !== b && String(jv) !== String(loc ?? '')) kept.push(`${f.name} on ${r.key}`);
      if (h) (next.custom ??= {})[f.id] = h;
    }
    if (next.notes !== undefined || next.custom || next.blocked) e.synced = next; else delete e.synced;
  };
  for (const [e, it] of x.upd) { const r = rec(e); if (!r) continue; if (own.has('owner') && e.owner !== (it.owner || '')) { e.owner = it.owner || ''; delete e.ownerId } if (own.has('due')) e.due = it.due || ''; if (own.has('startBy')) e.startBy = it.startBy || ''
    // Back in the backlog: a blank sprint clears it (#336).
    if (own.has('sprint') && hasPs(e.type)) { if (it.sprint) e.sprint = it.sprint; else delete e.sprint }
    follow(e, r, it.status === 'blocked') }
  for (const it of x.add) { const r = rec(it); if (r) follow(it, r, it.status === 'blocked') }
  for (const e of x.maybe) if (!String(e.key || '').trim()) (e.synced ??= {}).twin = true;
  // Objectives and features (#557): the import leaves their dates blank, so they come from the record. Like a task's,
  // they follow the tracker when it owns them; a new one takes what the tracker has.
  const added = new Set(x.add), gs = grpStart(st);
  for (const it of [...x.upd.map(u => u[0]), ...x.add]) {
    const r = it.type === 'obj' || it.type === 'feat' ? rec(it) : undefined; if (!r) continue; const g = grpDays(r), nw = added.has(it);
    if (nw || own.has('due')) it.due = g.due;
    if (nw || gs) it.startBy = g.sb;
    if (it.due && it.startBy && it.startBy > it.due) it.startBy = '';
  }
  for (const it of [...x.upd.map(u => u[0]), ...x.add]) { const r = rec(it); if (r) owned(it, r, own); if (r && okUrl(r.url) && !it.url && tkUrl(P, it) !== r.url) it.url = r.url! }
  if (held.length) say.push(`Blocked was set in this plan for ${few(held)} and stays, whatever ${st.label} says, until you change the status here or the issue is done.`);
  const apart = unlinkedSay(unlinked(P).own.map(i => i.name || 'Untitled'), st.label); if (apart) say.push(apart);
  const told = [onceSay('desc', desc, st.label), onceSay('kept', kept, st.label)].filter(Boolean);
  say.push(...told);
  if (x.taken.length) say.push(`${few(x.taken)} ${x.taken.length === 1 ? 'is' : 'are'} in this plan as another type of item, so ${x.taken.length === 1 ? 'it was' : 'they were'} left as ${x.taken.length === 1 ? 'it is' : 'they are'}.`);
  if (x.homeless.length) say.push(`${few(x.homeless)} ${x.homeless.length === 1 ? 'was' : 'were'} not added: ${x.homeless.length === 1 ? 'its' : 'their'} parent in ${st.label} is one of those, and has no place for ${x.homeless.length === 1 ? 'it' : 'them'} here.`);
  // A link the tracker has that would make a loop with the plan's own is left out, as Import leaves it (#659).
  const lp = b.loops.length + x.loops.length; if (lp) say.push(`${pl(lp, 'link')} from ${st.label} would make a loop and ${lp === 1 ? 'was' : 'were'} skipped.`);
  return { ...x, say, holds: say.filter(s => !told.includes(s)), once: { desc, kept } };
}
/** What only one pull can tell (#666), as keys: issues whose description changed under our notes, and mapped fields
 * ("Risk on PLAT-12") changed under an unsent edit. Kept as keys, so later pulls merge into one sentence of each kind. */
export interface SyncOnce { desc: string[]; kept: string[] }
/** The sentence for one kind of SyncOnce; '' with no keys. */
export function onceSay(kind: keyof SyncOnce, keys: string[], label: string) {
  if (!keys.length) return '';
  return kind === 'desc' ? `Description changed in ${label} for ${few(keys)}; your notes were kept.` : `Kept your unsent ${few(keys)}; ${label} changed it too.`;
}
/** What a pull had to say. say: every sentence, as the toast gives them. holds: those every pull repeats while they
 * hold. once: what the next pull will not repeat. */
export interface SyncNotes { say: string[]; holds: string[]; once: SyncOnce }
/** What Live sync keeps on show after a pull, with the link it is about: another tracker or scope makes it moot. */
export interface SyncKept extends SyncOnce { int: string; scope: string; holds: string[] }
/** A stored SyncKept, or null when there is none for the plan's present link. */
export function syncKept(raw: string | null, link: { int?: string; scope?: string } | null | undefined): SyncKept | null {
  let v: Partial<Record<keyof SyncKept, unknown>> | null;
  try { v = JSON.parse(raw || 'null') as typeof v } catch { return null /* not ours: nothing kept */ }
  if (!v || !link || v.int !== (link.int ?? '') || v.scope !== (link.scope ?? '')) return null;
  const strs = (a: unknown) => Array.isArray(a) ? a.filter((s): s is string => typeof s === 'string') : [];
  return { int: v.int, scope: v.scope, holds: strs(v.holds), desc: strs(v.desc), kept: strs(v.kept) };
}
/** What stays on show after a pull, given what was there before (prev). What holds is the latest pull's. What was said
 * once stays, the newest keys first, until the next pull the person asks for (`asked`: Sync now, or the pull after Send
 * changes) or until dismissed: a pull applied in the background, with nobody looking, never takes it away. */
export function syncKeep(prev: SyncKept | null, st: { int?: string; scope?: string }, x: SyncNotes, asked: boolean): SyncKept {
  const all = (k: keyof SyncOnce) => asked ? x.once[k] : [...new Set([...x.once[k], ...prev?.[k] ?? []])];
  return { int: st.int ?? '', scope: st.scope ?? '', holds: x.holds, desc: all('desc'), kept: all('kept') };
}
/** How many of the items in `was` a pull changed, for its "N updated". Key order is no change: a pull and norm() write an
 * item's keys in different orders. */
export function syncUpdated(was: readonly Item[], now: readonly Item[]) {
  const old = new Map(was.map(i => [i.id, i]));
  return now.filter(i => { const o = old.get(i.id); return o && !eq(o, i) }).length;
}
/** Items with a ticket key that the last pull didn't return: deleted, moved or outside the scope now. */
export function syncGone(P: Plan, st: { records: SyncRec[] }) {
  const ks = new Set(st.records.map(r => r.key.toLowerCase()));
  return P.items.filter(i => (i.type === 'task' || i.type === 'feat' || i.type === 'obj') && String(i.key || '').trim() && !ks.has(i.key.trim().toLowerCase()));
}

const SYST: Record<string, string> = { todo: 'Not started', doing: 'In progress', done: 'Done' };
/** status_name (#389): the plan's own status name, which Jira moves to when it has a status of that name. */
export interface Change { item_id: string; key: string; status?: string; status_name?: string; assignee?: string; due?: string; start?: string; blocks?: string[]; custom?: Record<string, CValue | null> }
/** What Send changes would write: status (not Blocked), owner, due, Blocks links and writable mapped fields per keyed
 * task; keyless tasks to create; and a keyed objective's or feature's Due (and Start where the tracker has one, #557).
 * left: what is not sent, in words: the tasks Blocked in the plan only (#667, held: their keys), and those that could be
 * one of several issues, which no issue is made for (#860). */
export function syncPending(S: Plan, st: { records: SyncRec[]; fields?: SyncField[]; owns?: string[]; int?: string; label?: string }, canCreate: boolean) {
  const wf = (st.fields ?? []).filter(m => m.write).flatMap(m => { const f = planField(S, m); return f && f.type === m.type ? [[m, f] as const] : [] });
  const by = new Map(st.records.map(r => [r.key.toLowerCase(), r])), ch: Change[] = [], make: { item_id: string }[] = [], say: string[] = [], held: string[] = [];
  const apart = unlinked(S), none: string[] = [];
  const ownDue = (st.owns || []).includes('due'), gs = grpStart(st);
  for (const it of S.items) {
    if ((it.type === 'obj' || it.type === 'feat') && String(it.key || '').trim()) {
      const r = by.get(String(it.key).trim().toLowerCase()); if (!r) continue; const c: Change = { item_id: it.id, key: r.key }, w: string[] = [], g = grpDays(r);
      if (ownDue && (it.due || '') !== g.due) { c.due = it.due || ''; w.push('due ' + (it.due || 'none')) }
      if (gs && (it.startBy || '') !== g.sb) { c.start = it.startBy || ''; w.push('start ' + (it.startBy || 'none')) }
      if (w.length) { ch.push(c); say.push(`${r.key}: ${w.join('; ')}`) }
      continue;
    }
    if (it.type !== 'task') continue; const k = String(it.key || '').trim();
    if (!k && apart.under(it)) { if (canCreate) none.push(it.name || 'Untitled'); continue }
    if (!k) { if (canCreate) { make.push({ item_id: it.id }); say.push(`New issue: ${it.name || 'Untitled'}`) } continue }
    const r = by.get(k.toLowerCase()); if (!r) continue; const c: Change = { item_id: it.id, key: r.key }, w: string[] = [];
    if (ownBlocked(it) && r.status_category !== 'done') held.push(r.key);
    // With its own statuses (#389) a plan also sends a change of status within a category, by name.
    // Only when Jira's status is another of the plan's statuses: one the plan hasn't can't be matched, so it'd be sent forever.
    const ps = S.statuses ? stOf(S.statuses, it) : null, js = S.statuses && r.status ? stByName(S.statuses, r.status) : undefined, renamed = !!ps && !!js && js.id !== ps.id;
    if (SYST[it.status] && (it.status !== r.status_category || renamed)) { c.status = it.status; if (ps) c.status_name = ps.name; w.push('status ' + (ps?.name ?? SYST[it.status])) }
    if ((it.owner || '') !== (r.assignee || '')) { c.assignee = it.owner; w.push('assignee ' + (it.owner || 'none')) }
    if ((it.due || '') !== (r.due || '')) { c.due = it.due; w.push('due ' + (it.due || 'none')) }
    const has = new Set((r.blocks || []).map(b => b.toLowerCase())), bl = S.items.filter(t => t.type === 'task' && String(t.key || '').trim() && t.deps.some(l => l.id === it.id)).map(t => t.key.trim()).filter(b => !has.has(b.toLowerCase()));
    if (bl.length) { c.blocks = bl; w.push('blocks ' + bl.join(', ')) }
    for (const [m, f] of wf) {
      const v = cfText(it, f).trim(); if (v === String(r.custom?.[m.name] ?? '')) continue;
      (c.custom ??= {})[m.name] = v === '' ? null : it.custom![f.id]!; w.push(`${m.name} ${v ? (v.length > 40 ? v.slice(0, 40).trimEnd() + '…' : v) : 'none'}`);
    }
    if (w.length) { ch.push(c); say.push(`${r.key}: ${w.join('; ')}`) }
  }
  const label = st.label ?? '', left = [heldSay(held, label), unlinkedSay(none, label)].filter(Boolean).join(' ');
  return { changes: ch, create: make, say, held, left };
}
