// The app's own downloads read back (#661). The CSV (export.ts csv()) is a report: milestone, external and release
// rows beside the tree, outline numbers for ids and for links, a status by its name. Read as any other sheet it came
// back flat, with releases as tasks and links to the wrong rows; here its rows are read as what they are. The "For
// Jira" file is read by the import as it is; this only says what that file doesn't hold. Pure, like importTools.ts.
import { DATE_LABELS } from '../../../shared/plan';
import { dayNum } from '../../../shared/dates';
import { mk, nid, okd, pl, RST, XS } from './core';
import { IFIELDS, pstatus, type FieldMap, type ImpItem, type RowLink, type Rows } from './import';
import type { Item, LinkType, Plan, Release, RelStatus } from './types';

const DEPS = 'depends on (type, lag, status)';
/** The CSV download's header, whatever Item IDs was set to and whichever names its date columns had. */
export const isOwnCsv = (lh: readonly string[]) => (lh[0] === 'wbs' || lh[0] === 'id') && lh.includes('level') && lh.includes(DEPS);
/** The "For Jira" download's: Jira's own exports have no Relyk Chains id. */
const isOwnJira = (lh: readonly string[]) => lh.includes('relyk chains id') && lh.includes('issue type');

const PLAN_FILE = 'To copy a whole plan, use More > Download > Plan file (JSON).';
const LOST_CSV = `This is Relyk Chains' own CSV download, a report. It does not hold the whole plan: custom statuses and fields the plan you import into doesn't have, where milestones and external items sit under a feature, feature colours, pins, the priority order, earliest steps, the Decision log, Risks & issues, the roadmap and the plan's settings are not in it. ${PLAN_FILE}`;
const LOST_JIRA = `This is Relyk Chains' own "For Jira" file. It does not hold the whole plan: an external item's state, team and ticket, a milestone's target, where milestones and external items sit under a feature, each release's target, status, date and notes, link types other than finish-to-start, lag, link notes and blocked links, the External blocker text, a space in a label (it comes back as a dash), feature colours, pins, the priority order, and custom statuses and custom field values the plan you import into doesn't have are not in it. ${PLAN_FILE}`;
/** For one of the app's own downloads, what it doesn't hold, for the dialog's notes when it goes into a new plan. */
export const ownLost = (head: readonly string[]) => { const lh = head.map(h => String(h).trim().toLowerCase()); return isOwnCsv(lh) ? LOST_CSV : isOwnJira(lh) ? LOST_JIRA : '' };

/** The objective a repaired plan file's loose features and tasks go under. */
const UNPLACED = 'Unplaced items';
/**
 * A plan file from outside made whole (#652): a file edited by hand or damaged can hold a task whose feature is
 * missing, a feature with no objective, two items with one id, a link to an item that isn't there and a date that
 * doesn't exist. norm() keeps all of that (a stored plan is never rewritten on load), and such items then show in no
 * view. Here, for a file being imported: loose features go under an objective "Unplaced items" and loose tasks in its
 * feature "Ungrouped", as a CSV's do; a repeated id is replaced (what points at it means the first item); such links
 * and dates are dropped. Returns what was done, in a sentence, '' for nothing.
 */
export function repairPlan(P: Plan): string {
  let placed = 0, ids = 0, links = 0, dates = 0;
  const seen = new Set<string>(); for (const i of P.items) { if (seen.has(i.id)) { i.id = nid(); ids++ } seen.add(i.id) }
  const by = new Map(P.items.map(i => [i.id, i])), add = (it: Item) => { P.items.push(it); by.set(it.id, it); return it };
  let obj: Item | undefined, feat: Item | undefined;
  const home = () => obj ??= add(mk(nid(), 'obj', null, UNPLACED)), loose = () => feat ??= add(mk(nid(), 'feat', home().id, 'Ungrouped'));
  for (const i of [...P.items]) {
    const up = by.get(i.parent ?? '')?.type;
    if (i.type === 'obj' ? i.parent : i.type === 'feat' ? up !== 'obj' : i.type === 'task' && up !== 'feat') { i.parent = i.type === 'obj' ? null : i.type === 'feat' ? home().id : loose().id; placed++ }
    const n = i.deps.length; i.deps = i.deps.filter(l => l.id !== i.id && by.has(l.id)); links += n - i.deps.length;
    for (const f of ['due', 'startBy', 'startedOn', 'doneOn'] as const) if (i[f] && dayNum(i[f]) === null) { i[f] = ''; dates++ }
  }
  for (const r of P.releases) if (r.due && dayNum(r.due) === null) { r.due = ''; dates++ }
  const is = (n: number) => n === 1 ? 'was' : 'were';
  return [placed ? `${pl(placed, 'item')} had no place in the plan and ${placed === 1 ? 'is' : 'are'} now under "${UNPLACED}"` : '',
    ids ? `${pl(ids, 'item')} shared an id with another and got a new one` : '',
    links ? `${pl(links, 'link')} to itself or to an item that is not in the file ${is(links)} dropped` : '',
    dates ? `${pl(dates, 'date')} that does not exist ${is(dates)} cleared` : ''].filter(Boolean).join('; ');
}

/** One "Depends on" entry as csv() writes it: the item's number or key, the link's type, lag and state, its note. */
const ENTRY = /^(.+?) (FS|SS|FF|SF)([+\u2212-]\d+)?( blocked)?(?: \(([\s\S]*)\))?$/;
/** An outline number, as the CSV's first column shows one when Item IDs isn't set to ticket keys. */
const OUTLINE = /^(\d+(\.\d+)*|[mx]\d+)$/i;
const CAT = { todo: 'To Do', doing: 'In Progress', done: 'Done', blocked: 'Blocked' } as const;

/** The CSV download as the import reads files: release rows taken out (they are the plan's releases), and columns
 * added for what a row doesn't say in a way the import reads (its parent, its status category, its type marker). */
export function fromOwnCsv(head: string[], all: Rows) {
  const lh = head.map(h => String(h).trim().toLowerCase()), c = (...hs: string[]) => { for (const h of hs) { const i = lh.indexOf(h.toLowerCase()); if (i >= 0) return i } return -1 };
  const col = { level: c('level'), name: c('name'), target: c('target text or team', 'target'), status: c('status'), state: c('state'), deps: c(DEPS), blocker: c('external blocker'), notes: c('notes'), labels: c('labels'),
    startBy: c(DATE_LABELS.startBy, 'start by'), due: c(DATE_LABELS.due, 'due'), startedOn: c(DATE_LABELS.startedOn, 'started'), doneOn: c(DATE_LABELS.doneOn, 'done') };
  const g = (r: string[], i: number) => i < 0 ? '' : String(r[i] ?? '').trim(), lvl = (r: string[]) => g(r, col.level).toLowerCase().replace(/^external (item|dependency)$/, 'external');
  const rels = all.filter(r => lvl(r) === 'release').map((r): Omit<Release, 'id'> => {
    const st = Object.entries(RST).find(([, l]) => l === g(r, col.status))?.[0] as RelStatus | undefined, due = okd(g(r, col.due));
    return { name: g(r, col.name), target: g(r, col.target), status: st ?? 'planned', notes: g(r, col.notes), ...(due ? { due } : {}) };
  });
  const rows = all.filter(r => lvl(r) !== 'release'), byLbl = new Map<string, number>();
  rows.forEach((r, i) => { const k = g(r, 0).toLowerCase(); if (k && !byLbl.has(k)) byLbl.set(k, i) });
  // The rows are the plan's tree in order: a feature belongs to the objective above it, a task to the feature above it.
  let obj = -1, feat = -1;
  const par = rows.map((r, i) => { const l = lvl(r); if (l === 'objective') { obj = i; feat = -1; return -1 } if (l === 'feature') { feat = i; return obj } return l === 'task' ? feat : -1 });
  const links: RowLink[] = [], more = new Map<number, Partial<ImpItem>>(), id = (i: number) => i < 0 ? '' : `relyk_row-${i + 1}`, kc = c('ticket key');
  const linksOf = (r: string[], i: number) => {
    const out: RowLink[] = []; let buf = '';
    // A note may hold "; " itself: pieces are joined until they read as an entry.
    for (const p of g(r, col.deps).split('; ').filter(Boolean)) {
      buf = buf ? `${buf}; ${p}` : p; const m = buf.match(ENTRY); if (!m) continue;
      const lbl = m[1]!.toLowerCase(), from = byLbl.get(lbl) ?? -1;
      // An outline number (1.2.3, M1) names a row of this file only; a ticket key may be on an item of the plan (#862).
      out.push({ to: i, from, ...(from < 0 && !OUTLINE.test(lbl) ? { key: lbl } : {}), type: m[2] as LinkType, lag: m[3] ? +m[3].replace('\u2212', '-') : 0, st: m[4] ? 'blocked' : 'auto', note: m[5] ?? '' }); buf = '';
    }
    if (buf) out.push({ to: i, from: -1, type: 'FS', lag: 0, st: 'auto', note: '' });
    return out;
  };
  const same = (a: RowLink, b: RowLink) => a.from === b.from && a.type === b.type && a.lag === b.lag;
  const added = rows.map((r, i) => {
    const l = lvl(r), ls = linksOf(r, i), dates = Object.fromEntries((['startBy', 'startedOn', 'doneOn'] as const).flatMap(f => { const d = okd(g(r, col[f])); return d ? [[f, d]] : [] }));
    // A task's row also lists what its feature waits on: those links are the feature's.
    const up = l === 'task' && par[i]! >= 0 ? linksOf(rows[par[i]!]!, par[i]!) : [];
    links.push(...ls.filter(x => !up.some(u => same(u, x))));
    const st = g(r, col.status), state = g(r, col.state);
    let cat = '', own = '';
    const wbs = g(r, 0).toUpperCase(), num = OUTLINE.test(wbs) && wbs !== g(r, kc).toUpperCase() ? { num: wbs } : {};
    // A Status cell emptied, or holding none of the names the download writes, is no status (#860).
    if (l === 'milestone') { cat = st === 'Marked reached' ? CAT.done : st === 'Automatic' ? CAT.todo : ''; more.set(i, { ...num, target: g(r, col.target), ...dates }) }
    else if (l === 'external') { const xs = XS.find(x => x[1] === st)?.[0]; cat = !xs ? '' : xs === 'delivered' ? CAT.done : CAT.todo; more.set(i, { ...num, ...(xs ? { status: xs } : {}), team: g(r, col.target), ref: g(r, col.blocker), ...dates }) }
    else {
      // State is the task's effective state: Blocked there may come from a blocker or a link, so then the name decides.
      if (l === 'task') { own = st; cat = state === 'Done' ? CAT.done : state === 'In progress' ? CAT.doing : state === 'Blocked' ? CAT[pstatus(st)] : CAT.todo; if (!st && state !== 'Done' && state !== 'In progress') cat = '' }
      if (num.num || g(r, col.blocker)) more.set(i, { ...num, ...(g(r, col.blocker) ? { blocker: g(r, col.blocker) } : {}) });
    }
    const labels = [l === 'milestone' ? 'relyk-milestone' : l === 'external' ? 'relyk-external' : '', g(r, col.labels)].filter(Boolean).join(', ');
    // A file from before the Ticket key column: the first column held the key when Item IDs showed keys, so there a
    // key is anything but an outline number.
    return [id(i), id(par[i]!), own, cat, labels, ...(kc < 0 ? [lh[0] === 'id' && !OUTLINE.test(g(r, 0)) ? g(r, 0) : ''] : [])];
  });
  // Relyk Chains status is the name the import knows the app's own status column by; the others say where they are from.
  const n = head.length, names = ['Issue id (Relyk Chains)', 'Parent (Relyk Chains)', 'Relyk Chains status', 'Status category (Relyk Chains)', 'Labels (Relyk Chains)', ...(kc < 0 ? ['Ticket key (Relyk Chains)'] : [])];
  const m: FieldMap = Object.fromEntries(IFIELDS.map(([f]) => [f, -1]));
  Object.assign(m, { name: col.name, type: col.level, owner: c('owner'), rel: c('release'), notes: col.notes, startBy: col.startBy, due: col.due, startedOn: col.startedOn, doneOn: col.doneOn, pi: c('pi'), sprint: c('sprint'),
    iid: n, parent: n + 1, status: n + 2, cat: n + 3, labels: n + 4, key: kc < 0 ? n + 5 : kc });
  // The columns each added one was read from; the first also stands for the links, targets and blockers read above.
  const has = (v: number[]) => v.filter(i => i >= 0);
  const from = new Map<number, number[]>([[n, has([0, col.deps, col.target, col.blocker])], [n + 1, has([col.level])], [n + 2, has([col.status])], [n + 3, has([col.state])], [n + 4, has([col.labels])]]);
  return { head: [...head, ...names], rows: rows.map((r, i) => [...head.map((_, k) => r[k] ?? ''), ...added[i]!]), m, from, links, more, rels,
    tool: { name: 'Relyk Chains', say: 'its CSV download. Items come back in their tree with their links, dates and releases; Step, Unlocks and Date flag are worked out again by the plan.' } };
}
