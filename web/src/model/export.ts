// Plan downloads from More: the plan file (sizes.js exportText), CSV and the Jira CSV (actions.js csv, jiraCsv).
// Pure functions of S and C; golden-tested against the classic code.
import { days, KIND, LBL, RST, tag, XSL } from './core';
import { linksText } from './textLinks';
import { flagT, stateSay, tasksUnder } from './compute';
import { grpFlagT } from './grpDates';
import type { Computed, Item, Plan } from './types';
import { cfText } from './fields';
import { statuses, stOf } from './statuses';
import { bareDay, isoDay } from '../../../shared/dates';
import { DATE_LABELS } from '../../../shared/plan';

type Cell = string | number;
/** A day inside a CSV cell's words: never with its year, so a file reads the same whichever year it is made in (#611). */
const csvDay = (n: number) => bareDay(isoDay(n));
/** The "For Jira" download's columns after Relyk Chains id, before the custom fields (#661). */
export const JIRA_MORE = ['Relyk Chains status', 'Sprint', 'PI', 'Actual start', 'Resolved'] as const;
/** The marker the Jira download writes above its extra description lines; import drops what follows it (import.js). */
export const JMARK = '-- Relyk Chains --';
/** The plan file: the whole plan, as a version download holds it (#658). The classic fields come first in their classic
 * order (golden-tested), then every field added since: the roadmap, decisions, risks, statuses, filters, Grid views… */
const FIRST = ['title', 'tl', 'msCollapsed', 'extCollapsed', 'relCollapsed', 'itemIds', 'ticketUrl', 'stepW', 'taskW', 'taskLabel', 'cal', 'releases', 'prio', 'items'] as const;
export const exportText = (S: Plan) => JSON.stringify({ ...Object.fromEntries(FIRST.map(k => [k, S[k]])), ...S }, null, 1);
/** A value a spreadsheet would run as a formula gets a leading '. A plain negative number stays a number and a "- note"
 * bullet stays as typed; a - before anything else (-2+3+cmd|…) is a formula. */
export const guard = (v: string) => /^([=+@\t\r]|-(?!\d+(\.\d+)?$|\s+[^\s\d=+@-]))/.test(v) ? "'" + v : v;
/** One CSV cell, guarded. */
export const csvQ = (x: unknown) => { const v = guard(String(x ?? '')); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v };
/** Rows as CSV text, every cell through csvQ. */
export const csvText = (rows: unknown[][], eol = '\n') => rows.map(r => r.map(csvQ).join(',')).join(eol);
/** Text without the characters XML 1.0 forbids (most C0 controls, lone surrogates, U+FFFE/U+FFFF), which plan text
 * can hold and which would make an exported SVG unreadable. */
export const xmlSafe = (s: string) => s.replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
const tree = (C: Computed) => (C.kids.root || []).filter(x => x.type === 'obj').flatMap(o => [o, ...(C.kids[o.id] || []).filter(f => f.type === 'feat').flatMap(f => [f, ...(C.kids[f.id] || []).filter(t => t.type === 'task')])]);

export function csv(S: Plan, C: Computed) {
  const rn = (id: string) => S.releases.find(r => r.id === id)?.name || '';
  const dl = (n: Item) => C.links(n).map(l => `${C.lbl[l.id]} ${tag(l)}${l.note ? ` (${l.note})` : ''}`).join('; ');
  const ul = (n: Item) => (C.succL[n.id] || []).map(({ n: s, l }) => `${C.lbl[s.id]} ${tag(l)}`).join('; ');
  const dcols = (n: Item) => { const f = C.df[n.id] || {}; return [n.startBy || '', n.due, n.startedOn || '', n.doneOn || '', flagT(C, f, csvDay)] };
  // Custom fields (#360) go last, one column each, under their names. Ticket key (#661) is before them: the first column
  // holds the key or the outline number, as Item IDs says, so on its own a key could be nowhere in the file.
  const fs = S.fields ?? [], cv = (n: Item) => [n.key || '', ...fs.map(f => cfText(n, f))], blank = ['', ...fs.map(() => '')], labs = (n: Item) => (n.labels ?? []).join(', ');
  const out: Cell[][] = [[S.itemIds === 'key' ? 'ID' : 'WBS', 'Level', 'Name', 'Owner', 'Release', 'Target text or team', 'Status', 'State', 'Step', 'Depends on (type, lag, status)', 'Unlocks', 'External blocker', 'Notes', DATE_LABELS.startBy, DATE_LABELS.due, DATE_LABELS.startedOn, DATE_LABELS.doneOn, 'Date flag', 'PI', 'Sprint', 'Labels', 'Ticket key', ...fs.map(f => f.name)]];
  for (const m of C.mss) out.push([C.lbl[m.id]!, 'Milestone', m.name, m.owner, rn(m.rel), m.target, m.status === 'done' ? 'Marked reached' : 'Automatic', LBL[C.eff[m.id]!]!, 'after ' + C.step[m.id], dl(m), ul(m), '', linksText(m.notes, S, C), ...dcols(m), m.pi || '', m.sprint || '', labs(m), ...cv(m)]);
  for (const x of C.exts) out.push([C.lbl[x.id]!, 'External', x.name, x.owner, rn(x.rel), x.team, XSL[x.status]!, LBL[C.eff[x.id]!]!, 'after ' + C.step[x.id], dl(x), ul(x), x.ref, linksText(x.notes, S, C), ...dcols(x), '', '', labs(x), ...cv(x)]);
  for (const it of tree(C)) {
    const ts = tasksUnder(C, it), ss = ts.map(t => C.step[t.id]!), isT = it.type === 'task';
    out.push([C.lbl[it.id]!, KIND[it.type], it.name, it.owner, isT ? rn(C.relOf[it.id]!) : rn(it.rel), '', isT ? stOf(statuses(S), it).name : '', isT ? stateSay(C, it) : '', isT ? C.step[it.id]! : ss.length ? Math.min(...ss) + '-' + Math.max(...ss) : '', isT || it.type === 'feat' ? dl(it) : '', isT ? ul(it) : '', it.blocker, linksText(it.notes, S, C), ...(isT ? dcols(it) : [it.startBy || '', it.due || '', '', '', grpFlagT(C, C.gd[it.id])]), it.pi || '', it.sprint || '', labs(it), ...cv(it)]);
  }
  for (const x of C.rel) out.push(['', 'Release', x.r.name, '', x.r.name, x.r.target, RST[x.r.status]!, `${x.done} of ${x.ts.length} done`, x.land || '', x.up.map(d => C.lbl[d]).join('; '), '', '', x.r.notes, '', x.r.due!, '', '', x.od ? `Overdue ${days(x.od)}` : x.rk ? `At risk: ${x.rk} due after release` : '', '', '', '', ...blank]);
  return csvText(out);
}

/** Jira download: one row per item, parents first. Issue Id numbers the rows and Parent holds the parent's Issue Id. FS
 * links become Blocks links; what Jira can't hold goes in labels and in the description below JMARK. The columns from
 * Relyk Chains status on (#661) are for importing the file back: a task's status as the plan names it (Status holds
 * its category, in Jira's words), and the sprint, PI and actual dates, which the file didn't carry before. */
export function jiraCsv(S: Plan, C: Computed) {
  const rn = (id: string) => S.releases.find(r => r.id === id)?.name || '';
  const rows = [...tree(C), ...C.mss, ...C.exts], num: Record<string, number> = {}, blocks: Record<string, number[]> = {}, extra: Record<string, string[]> = {}; rows.forEach((n, i) => num[n.id] = i + 1);
  for (const n of rows) for (const l of n.deps) {
    if (!num[l.id] || l.id === n.id) continue;
    if (l.type === 'FS') (blocks[l.id] ??= []).push(num[n.id]!);
    if (l.type !== 'FS' || l.lag || l.st === 'blocked' || l.note) (extra[n.id] ??= []).push(`Depends on ${C.lbl[l.id]} ${C.map[l.id]!.name} (${tag(l)})${l.note ? ': ' + l.note : ''}`);
  }
  const JST: Record<string, string> = { todo: 'To Do', doing: 'In Progress', done: 'Done', blocked: 'Blocked' };
  const status = (n: Item) => {
    if (n.type === 'task') return JST[n.status]; if (n.type === 'ms') return n.status === 'done' ? 'Done' : 'To Do'; if (n.type === 'ext') return n.status === 'delivered' ? 'Done' : 'To Do';
    const ts = tasksUnder(C, n); return ts.length && ts.every(t => t.status === 'done') ? 'Done' : ts.some(t => t.status !== 'todo') ? 'In Progress' : 'To Do';
  };
  const more = (n: Item) => [...(n.type === 'task' ? [`Step ${C.step[n.id]}`] : n.type === 'ms' ? [`Milestone after step ${C.step[n.id]}`] : []),
    ...(n.type === 'ext' ? [`External dependency: ${XSL[n.status]}${n.team ? ', team ' + n.team : ''}${n.ref ? ', their ticket ' + n.ref : ''}`] : []),
    ...(n.blocker?.trim() ? ['Blocked by: ' + n.blocker.trim()] : []), ...(extra[n.id] || [])];
  // Jira labels can't hold spaces (#382): they become dashes.
  const lab = (n: Item) => [...(n.type === 'ms' ? ['relyk-milestone'] : n.type === 'ext' ? ['relyk-external'] : []), ...(n.labels ?? []).map(l => l.replace(/\s+/g, '-'))];
  const nl = Math.max(1, ...rows.map(n => lab(n).length)), nb = Math.max(1, ...rows.map(n => (blocks[n.id] || []).length)), pad = (a: Cell[], k: number) => [...a, ...Array<Cell>(k - a.length).fill('')];
  // Custom fields (#360) last, under their names, for Jira's importer to map; import reads them back by name.
  const fs = S.fields ?? [];
  const out: Cell[][] = [['Issue Id', 'Parent', 'Issue Type', 'Summary', 'Status', 'Assignee', 'Start date', 'Due date', 'Fix Version/s', ...Array<Cell>(nl).fill('Labels'), ...Array<Cell>(nb).fill('Outward issue link (Blocks)'), 'Description', 'Issue key', 'Relyk Chains id', ...JIRA_MORE, ...fs.map(f => f.name)]];
  const L = statuses(S);
  for (const n of rows) {
    // A description with no notes of its own would start with the marker's "-", which csvQ guards with a ' that Jira
    // keeps as text (#661): a line break first leaves the cell as it is, and it is trimmed away on import.
    const m = more(n), note = linksText(n.notes, S, C).trim();
    out.push([num[n.id]!, (n.type === 'feat' || n.type === 'task') && num[n.parent!] || '', ({ obj: 'Initiative', feat: 'Epic' } as Record<string, string>)[n.type] || 'Task', n.name, status(n)!, n.owner, n.startBy || '', n.due || '', n.type === 'task' ? rn(C.relOf[n.id]!) : rn(n.rel),
      ...pad(lab(n), nl), ...pad(blocks[n.id] || [], nb), [note, m.length ? (note ? '' : '\n') + JMARK + '\n' + m.join('\n') : ''].filter(Boolean).join('\n\n'), n.key || '', n.id,
      n.type === 'task' ? stOf(L, n).name : '', n.sprint || '', n.pi || '', n.type === 'task' ? n.startedOn || '' : '', n.type === 'task' ? n.doneOn || '' : '', ...fs.map(f => cfText(n, f))]);
  }
  return csvText(out, '\r\n');
}
