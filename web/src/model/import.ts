// CSV and .xlsx import (import.js): parsing, the column guess, building plan items from rows, and re-import matching
// (impMatch/impApply) so importing the same file again updates instead of duplicating. Live sync reuses buildImport and
// impApply with a field map of its own. Plain data: .xlsx's reader, which needs the page's DOMParser, is xlsx.ts.
import { hasPs, link, mk, nid, pl, psName, tkKey } from './core';
import { compute } from './compute';
import { loopGuard, type Edge } from './loops';
import { dayNum, isoDay, MON } from '../../../shared/dates';
import { JMARK } from './export';
import type { CField, Computed, Item, ItemType, Link, LinkType, Plan, Release } from './types';
import { cfParse, setCustom } from './fields';
import { labKey, normLabels } from './labels';
import { stByName, stOf as statusOf, tidySt } from './statuses';
import { hasLinks, linksText } from './textLinks';
import { grpOrderOk, isGrp } from './grpDates';

/** The column of the app's own downloads that holds a task's status as the plan names it (#661). The file's status
 * category beside it then says which kind of status it is, never the name's words. */
const OWN_STATUS = 'relyk chains status';
/** An imported item: rid is the Relyk Chains id a Jira download carries, used for matching and dropped on apply; ctx
 * marks an item kept only to place the picked rows under it (made by a row not picked, or a group the import makes
 * up, when rows are picked). */
/** stn: the row's own status name, for a plan's custom statuses (#389). num: its outline number in the app's own CSV
 * ("M2", "1.2"). blank: the file has a status, but this row's cells are empty. */
export type ImpItem = Item & { rid?: string; ctx?: boolean; stn?: string; num?: string; blank?: boolean };
/** [field, label, required, header names it's guessed from] */
export const IFIELDS: [string, string, boolean, string[]][] = [
  ['name', 'Name', true, ['summary', 'task name', 'name', 'title', 'task', 'issue summary']],
  ['key', 'Ticket key', false, ['issue key', 'key', 'ticket', 'ticket key', 'id']],
  ['iid', 'Issue id', false, ['issue id']],
  ['type', 'Type (epic/story/task)', false, ['issue type', 'type', 'level', 'work type']],
  ['parent', 'Parent (key or issue id)', false, ['parent id', 'parent', 'parent key', 'parent link']],
  ['feature', 'Feature or epic it belongs to', false, ['epic link', 'epic name', 'parent summary', 'feature', 'epic', 'custom field (epic link)']],
  ['objective', 'Objective', false, ['objective', 'initiative', 'theme']],
  ['owner', 'Owner', false, ['assignee', 'assigned to', 'owner', 'resource']],
  // The "For Jira" download's own column comes first: the plan's status name, beside Status, which holds its category (#661).
  ['status', 'Status', false, [OWN_STATUS, 'status', 'state']],
  ['cat', 'Status category', false, ['status category']],
  // #562 renamed the shown names; the old ones (Start by, Due, Started, Done: the CSV download's headers before) still match.
  ['startBy', 'Target start', false, ['start date', 'start', 'planned start', 'target start', 'begin', 'start by']],
  ['due', 'Target end', false, ['due date', 'due', 'finish', 'end date', 'target end', 'end']],
  ['startedOn', 'Actual start', false, ['actual start', 'started', 'actual start date', 'started on']],
  ['doneOn', 'Actual end', false, ['resolved', 'resolution date', 'actual finish', 'completed', 'done date', 'actual end date', 'actual end', 'done', 'done on']],
  ['deps', 'Depends on (keys or row numbers)', false, ['predecessors', 'predecessor', 'depends on', 'blocked by', 'inward issue link (blocks)', 'dependencies', 'dependency']],
  ['blocks', 'Blocks (issues this one blocks)', false, ['outward issue link (blocks)', 'blocks', 'successors', 'successor']],
  ['rel', 'Release (Jira Fix Version)', false, ['fix version/s', 'fix versions', 'fix version', 'release']],
  ['pi', 'PI', false, ['pi', 'program increment', 'pi name']],
  ['sprint', 'Sprint', false, ['sprint', 'sprints', 'iteration', 'sprint name']],
  ['labels', 'Labels', false, ['labels']],
  ['rid', 'Relyk Chains id', false, ['relyk chains id']],
  ['notes', 'Notes', false, ['description', 'notes', 'comments', 'comment']]];
// Jira repeats a column header once per value (links, versions, labels): every column with the mapped header is read.
export const IMULTI: ReadonlySet<string> = new Set(['deps', 'blocks', 'rel', 'labels', 'sprint']);
/** Field → column index, -1 when not in the file. */
export type FieldMap = Record<string, number>;
export type Rows = string[][];

/** A cell as it was typed: csv() prefixes one a spreadsheet would run as a formula with ', and the readers of CSV and
 * of .xlsx (a download saved again by a spreadsheet keeps the ') drop it. */
export const unguard = (v: string) => /^'[=+\-@]/.test(v) ? v.slice(1) : v;

/** What is wrong with a file, in words for the person who chose it (#652). Anything else thrown while a file is read
 * is the program's own trouble, and the dialog says only that the file could not be read. */
export class FileError extends Error {}
/** Whether a file read as text is text: an image or another binary file given a .csv name holds control characters
 * no sheet does (#652). Tab, the line ends and the Ctrl-Z old DOS files end with are fine. */
export const isText = (t: string) => !/[\u0000-\u0008\u000E-\u0019\u001B-\u001F]/.test(t);

/** How a file's bytes were read as text (#656). */
export type Enc = 'UTF-8' | 'UTF-16' | 'Windows-1252';
/**
 * A text file's bytes as text, and how they were read (#656). By its byte-order mark when it has one: UTF-8, or UTF-16,
 * which is Excel's "Unicode Text". Else as UTF-8 when the bytes are UTF-8, or mostly are (#861): when at least as many
 * letters read as UTF-8 as bytes that don't, those few come out as "\ufffd" and are counted in bad. Else as Windows-1252,
 * what Excel on Windows writes for plain "CSV (Comma delimited)", so Zoë and Müller keep their letters. The browsers' own
 * file.text() reads everything as UTF-8 (WebKit a UTF-16 file too), so the dialog decodes the bytes here instead.
 */
export function decodeText(b: Uint8Array): { text: string; enc: Enc; bad?: number } {
  const as = (label: 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252', fatal = false) => new TextDecoder(label, { fatal }).decode(b);
  const lost = (t: string) => t.split('\ufffd').length - 1;
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) { const text = as('utf-8'), bad = lost(text); return { text, enc: 'UTF-8', ...(bad ? { bad } : {}) } }
  // UTF-16 with its mark, or without: text in which every other byte is zero.
  if ((b[0] === 0xFF && b[1] === 0xFE) || (b.length > 3 && b[0] && !b[1] && b[2] && !b[3])) return { text: as('utf-16le'), enc: 'UTF-16' };
  if ((b[0] === 0xFE && b[1] === 0xFF) || (b.length > 3 && !b[0] && b[1] && !b[2] && b[3])) return { text: as('utf-16be'), enc: 'UTF-16' };
  try { return { text: as('utf-8', true), enc: 'UTF-8' } } catch { /* not UTF-8 throughout */ }
  const text = as('utf-8'), bad = lost(text), good = text.match(/[^\u0000-\u007f\ufffd]/gu)?.length ?? 0;
  return good >= bad ? { text, enc: 'UTF-8', bad } : { text: as('windows-1252'), enc: 'Windows-1252' };
}

/** A CSV's rows, and where it was cut off (#652): a file that ends inside a quoted cell (an export that stopped
 * halfway) loses the row the quote opens in and every line after it, which that cell would otherwise swallow as one
 * name. cut: the line the quote opens on (from 1) and how many lines with text could not be read. */
export function readCSV(text: string): { rows: Rows; cut: { line: number; lines: number } | null } {
  text = text.replace(/^\ufeff/, ''); const first = text.split(/\r?\n/)[0] || '';
  const d = (first.split('\t').length > first.split(',').length) ? '\t' : (first.split(';').length > first.split(',').length) ? ';' : ',';
  // at: where the row being read starts.
  const rows: Rows = []; let row: string[] = [], f = '', q = false, at = 0; const cell = unguard;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c === '"' && f === '') q = true;
    else if (c === d) { row.push(cell(f)); f = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell(f)); rows.push(row); row = []; f = ''; at = i + 1 }
    else f += c;
  }
  const cut = q ? { line: text.slice(0, at).split(/\r\n|\r|\n/).length, lines: text.slice(at).split(/\r\n|\r|\n/).filter(l => l.trim()).length } : null;
  if (!q && (f !== '' || row.length)) { row.push(cell(f)); rows.push(row) }
  return { rows: rows.filter(r => r.some(v => String(v).trim() !== '')), cut };
}
export const parseCSV = (text: string): Rows => readCSV(text).rows;

/** Year, month and day as YYYY-MM-DD, or '' when that day doesn't exist (Feb 30, month 13): skipped, never rolled over. */
const realDay = (y: number, mo: number, d: number) => { const s = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return dayNum(s) === null ? '' : s };
/** The item date fields a file fills. */
const DATE_F = ['startBy', 'due', 'startedOn', 'doneOn'];
/** A file's day and month in numbers: 25/03/2027, 3/25/27, 25-03-2027, 05.03.2027. */
const NUM_DATE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4})/;

/**
 * A file's date as YYYY-MM-DD, or '' when it can't be read for sure (#653): ISO, an Excel day number, a day and month in
 * numbers, a day, month name and year, or other text naming a month with a four-digit year. A day that doesn't exist is
 * skipped, never kept or rolled over. Numbers with / or - are month first unless `df` (the column is day first, see
 * dayFirst) or the first part can't be a month; with dots they're day first, as German, Dutch and Nordic Excel write
 * them. A bare number ("12") or words ("next Tuesday") aren't dates.
 */
export function pdate(v: unknown, df = false): string {
  const s = String(v ?? '').trim(); if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return dayNum(s.slice(0, 10)) === null ? '' : s.slice(0, 10);
  if (/^\d{4,5}(\.\d+)?$/.test(s)) { const n = +s; if (n > 20000 && n < 80000) return isoDay(Math.floor(n) - 25569) }
  let m = s.match(NUM_DATE);
  if (m) {
    let y = +m[4]!; if (y < 100) y += 2000; const d1 = df || m[2] === '.' || +m[1]! > 12;
    return realDay(y, d1 ? +m[3]! : +m[1]!, d1 ? +m[1]! : +m[3]!);
  }
  m = s.match(/^(\d{1,2})[/\- ]([A-Za-z]{3})[A-Za-z]*[/\- ,]+(\d{2,4})/);
  if (m) { const mi = MON.findIndex(x => x.toLowerCase() === m[2]!.toLowerCase()); let y = +m[3]!; if (y < 100) y += 2000; if (mi >= 0) return realDay(y, mi + 1, +m[1]!) }
  if (!/[a-z]/i.test(s) || !/\d{4}/.test(s)) return '';
  const t = Date.parse(s); if (!isNaN(t)) { const d = new Date(t); return isoDay(Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5)) }
  return '';
}
/** Whether a column of dates is written day first (#653): one numeric date whose first part can't be a month (25/03/2027)
 * makes the whole column read that way, so 05/03/2027 beside it is 5 March, not May 3. */
export const dayFirst = (vs: readonly string[]) => vs.some(v => { const m = v.match(NUM_DATE); return !!m && m[2] !== '.' && +m[1]! > 12 });
/** A status saying it isn't done (#657): "Not done", "Incomplete", "Undone", "Unresolved", before the done word it holds. */
const NOT_DONE = /\b(not[\s-]*(done|completed?|finished|resolved|closed)|incomplete|undone|unresolved|unfinished|uncompleted)\b/;
/** A status saying it's done, as whole words, so "Abandoned" isn't "done" (#657). */
const DONE = /\b(done|closed|resolved|completed?|released|finished|accepted)\b/;
// Not started, Unstarted (Shortcut), the not-done words (#657) and Stuck, Working on it (Monday, #391) before the words they contain.
export function pstatus(v: unknown) { const s = String(v || '').toLowerCase(); if (/\b(not started|unstarted)\b/.test(s) || NOT_DONE.test(s)) return 'todo'; if (/stuck/.test(s)) return 'blocked'; if (/working/.test(s)) return 'doing'; if (DONE.test(s)) return 'done'; if (/progress|doing|review|active|testing|dev|started|implement/.test(s)) return 'doing'; if (/block|imped|hold/.test(s)) return 'blocked'; return 'todo' }

/** Whether header h (lower case) holds alias a as whole words, also in the plural: "planned start" and "owners" do,
 * "depends on" holds no "end" and "custom field (epic link)" no "pi" (#660). */
function hasWord(h: string, a: string) {
  const an = /[a-z0-9]/;
  for (let i = h.indexOf(a); i >= 0; i = h.indexOf(a, i + 1)) {
    const e = i + a.length, after = h[e] === 's' ? h[e + 1] : h[e];
    if (!(i && an.test(h[i - 1]!)) && !(after && an.test(after))) return true;
  }
  return false;
}
/** A heading as lower-case words: split at a change of case and at _ . and -, so "TaskName", "ParentID" and "start_date"
 * read as "Task Name", "Parent ID" and "start date" do (#858). */
const words = (h: string) => h.replace(/([a-z0-9])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$2 ').replace(/[\s_.-]+/g, ' ').trim().toLowerCase();
/** Cells a Type column holds. One found only by a word in its heading must have some, so "Risk level" isn't one (#662). */
const TYPE_WORD = /^\s*(epic|feature|capability|initiative|objective|theme|(user )?story|(sub-?)?task|bug|issue|incident|spike|milestone|external)/i;
/** A heading of a key or id that is another item's, not the row's own. */
const OF_PARENT = /\bparent\b/;
/**
 * Each field's column, guessed from the headers: one that is a field's alias, else one that is when its words are run
 * together ("StartDate", "duedate", #858), else one holding an alias as whole words. With the file's rows, a date field
 * takes a column found the second or third way only when the column holds a date that can be read (or nothing), so a
 * yes/no column headed "Done?" isn't an actual end (#660). Name comes last: a column that is plainly another field's
 * ("SprintName"), or the ticket key's, is read as Name only when nothing else can be. A longer heading that holds "key"
 * or "id" ("UserId") is the ticket key only when no value repeats: a row with a repeated key makes nothing.
 */
export function guessMap(head: string[], rows?: Rows): FieldMap {
  const hs = head.map(h => String(h).trim()), lh = hs.map(h => h.toLowerCase()), ws = hs.map(words), run = (s: string) => s.replace(/[\s_.-]+/g, ''), flat = lh.map(run), m: FieldMap = {};
  const vals = (i: number) => (rows ?? []).map(r => String(r[i] ?? '').trim()).filter(Boolean);
  const dated = (i: number) => { const v = vals(i); return !v.length || v.some(x => pdate(x)) };
  const typed = (i: number) => { const v = vals(i); return !v.length || v.some(x => TYPE_WORD.test(x)) };
  const others = (i: number) => { if (OF_PARENT.test(ws[i]!)) return true; const v = vals(i); return new Set(v).size < v.length };
  const first = (alts: string[], hit: (a: string, c: number) => boolean) => { for (const a of alts) { const i = lh.findIndex((_, c) => hit(a, c)); if (i >= 0) return i } return -1 };
  const is = (a: string, c: number) => lh[c] === a, isRun = (a: string, c: number) => flat[c] === run(a), holds = (a: string, c: number) => hasWord(lh[c]!, a) || hasWord(ws[c]!, a);
  const nameOf = IFIELDS[0]![3], rest = IFIELDS.slice(1), claimed = lh.map((_, c) => rest.some(([, , , alts]) => alts.some(a => isRun(a, c))));
  m.name = -1;
  for (const [f, , , alts] of rest) {
    // "Blocks" inside a longer heading may be either end of a link ("Inward issue link (Blocks deploy)"), so that
    // field is guessed only from a heading that is its name, or holds Jira's in full.
    const ok = (c: number) => DATE_F.includes(f) ? dated(c) : f === 'type' ? typed(c) : f === 'blocks' ? hasWord(lh[c]!, alts[0]!) : true;
    let i = first(alts, is); if (i < 0) i = first(alts, (a, c) => isRun(a, c) && ok(c)); if (i < 0) i = first(alts, (a, c) => holds(a, c) && ok(c) && (f !== 'key' || !others(c)));
    m[f] = i;
  }
  // Beside the app's own status column, Status holds the category.
  if (m.cat! < 0 && lh[m.status!] === OWN_STATUS) m.cat = lh.indexOf('status');
  for (const hit of [is, isRun, (a: string, c: number) => holds(a, c) && !claimed[c] && c !== m.key, (a: string, c: number) => holds(a, c) && c !== m.key]) if (m.name < 0) m.name = first(nameOf, hit);
  // No heading names it: the first column, or when a field reads that one, the first no field reads that holds words.
  if (m.name < 0) { const used = new Set(Object.values(m)); m.name = used.has(0) ? Math.max(0, lh.findIndex((_, c) => !used.has(c) && (!rows || vals(c).some(v => /\p{L}/u.test(v))))) : 0 }
  return m;
}
/** A Jira export names Issue Type and Issue key or Issue id. */
export const isJira = (head: string[]) => { const lh = head.map(h => h.toLowerCase()); return lh.includes('issue type') && (lh.includes('issue key') || lh.includes('issue id')) };

/** Where rows that name no parent go (#239): an item already in the plan (its id) or a new one by name. feat: tasks
 * with no feature; obj: features with no objective, the new feature for feat included. */
export interface Place { feat: { id: string } | { name: string }; obj: { id: string } | { name: string } }
/** A parent picked for one row in the preview: an item already in the plan (its id and type) or the item another row of
 * the file makes. Applied only when it fits the row (an objective for a feature, a feature for a task). */
export type Under = { id: string; type: 'obj' | 'feat' } | { row: number };
/** pick: the file rows to import (indexes into rows); without it every row is. under: rows' picked parents. fields: the
 * plan's custom fields (#360); a column named like one fills it. has: the rows whose item the plan already has when
 * the whole file is matched, with that item's id: a picked row is the same item as in the whole file (#860), and its
 * link to a row not picked is kept, on the plan's item (#663). from: for a column the reader
 * added to a tool's export (importTools.ts), the file's own columns it was read from (#660): they count as read, and
 * the first one behind Type is the type the row list shows. */
export interface ImportSrc {
  head: string[]; rows: Rows; m: FieldMap; place: Place; pick?: ReadonlySet<number>; under?: ReadonlyMap<number, Under>; fields?: readonly CField[];
  has?: ReadonlyMap<number, string>; from?: ReadonlyMap<number, readonly number[]>;
  /** What the reader of the app's own CSV download knows beyond the mapped columns (#661, importOwn.ts): the links
   * with their type, lag, state and note; per row, item fields no column maps to (a milestone's target, an external's
   * team); and the releases' details. */
  links?: readonly RowLink[]; more?: ReadonlyMap<number, Partial<ImpItem>>; rels?: readonly Omit<Release, 'id'>[];
}
/** Row `to` waits on row `from` (-1: the file names an item it doesn't hold; key is then its ticket key, if it named one). */
export interface RowLink { to: number; from: number; type: LinkType; lag: number; st: Link['st']; note: string; key?: string }
/** A link whose other end the file names by ticket key but doesn't hold (#862): into a plan it is looked up there. item:
 * the id of the row's item; keys: the entry's readings as a key, the likeliest first; blocks: the row's item is the one
 * waited on; link: the link as the file gives it, its id still to be filled in. row: the entry is also the number of a
 * row, and that link is made unless the plan has the key: the ids of the item that waits and the one it waits on, or ''
 * when no link came of it; loop: because it would make one, in words. */
export interface Ref { item: string; keys: string[]; blocks: boolean; link: Link; row?: string; loop?: string }
/** The columns that fill custom fields: a header that is a field's name, or Jira's "Custom field (name)", ignoring case;
 * never a column a built-in field already reads. */
export function cfColumns(head: string[], fields: readonly CField[], taken: ReadonlySet<number>): [CField, number][] {
  const lh = head.map(h => String(h).trim().toLowerCase()), out: [CField, number][] = [];
  for (const f of fields) {
    const n = f.name.toLowerCase(), i = lh.findIndex((h, i) => !taken.has(i) && (h === n || h === `custom field (${n})`));
    if (i >= 0) out.push([f, i]);
  }
  return out;
}
export interface Built {
  items: ImpItem[]; rels: Release[]; nl: number; miss: number; cut: number; sub: number; multiRel: number; skip: string[]; hasSt: boolean;
  /** Picked rows' entries that name no item in the file but a ticket key the plan may have; they are counted in miss. */
  refs: Ref[];
  /** Picked rows' links left out because, with the file's other links, they would make a loop (#659), each in words
   * ("UDM-11 waits on UDM-22", #861). */
  loops: string[];
  /** Picked rows' dates that couldn't be read for sure and were left empty, and items whose start came after its end
   * (#653), the start left empty. */
  unread: number; endFirst: number;
  /** Picked rows' lags ("2FS +2d"), which a plan can't hold, as the file writes them, and per custom field its values
   * that don't fit it, left out (#662). */
  lags: string[]; cfBad: { name: string; num: boolean; vals: string[] }[];
  counts: Record<'obj' | 'feat' | 'task' | 'ms' | 'ext', number>;
  /** Row → the id of the item it makes ('' for none), and → the rows it waits on (links from the file, picked or not). */
  rowItem: string[]; rowDeps: number[][];
  /** Whether some row (picked or not) went where place says: a task with no feature, a feature with no objective. */
  loose: { feat: boolean; obj: boolean };
  /** The ids those rows went under ('' for none): an item of the plan, or one this import makes. */
  at: { feat: string; obj: string };
  /** Rows that repeat a ticket key from a row above them, with the key (#663): a key is one item, so they make nothing. */
  dup: [number, string][];
  /** What the file gives of an item: its fields, whether it has a status, the ids of its custom fields; own: it is the
   * app's own CSV. all: with only some rows picked, the items of the whole file, which decide what each row matches. */
  held: { f: string[]; st: boolean; own: boolean; cf: string[] }; all?: ImpItem[];
  /** A pull: nobody is asked, so an item that could be several of the plan's is added, never left out. */
  live?: boolean;
}
/** One column's cell of row r for field f ('' when the field has no column). */
export const cell = (r: string[], m: FieldMap, f: string) => m[f]! < 0 ? '' : String(r[m[f]!] ?? '').trim();
/** A row's task status from its Status Category (c) and Status (s) cells; hasS: the file has a Status column. own: the
 * file is one of the app's, whose category is the plan's own (Blocked included) whatever the status is called. */
function stOf(c: string, s: string, hasS: boolean, own = false) {
  const lc = c.toLowerCase(), p = pstatus(s); if (!lc || (p === 'blocked' && !own)) return hasS ? p : 'todo';
  return DONE.test(lc) && !NOT_DONE.test(lc) ? 'done' : /progress/.test(lc) ? 'doing' : own && /block/.test(lc) ? 'blocked' : 'todo';
}
/** Whether row r's status maps to done (Import's Hide done). */
export const rowDone = (r: string[], m: FieldMap) => (m.status! >= 0 || m.cat! >= 0) && stOf(cell(r, m, 'cat'), cell(r, m, 'status'), m.status! >= 0) === 'done';

type Val = (r: string[], f: string) => string;
/** Reading a field from a row: its columns (several for a field Jira repeats, such as Labels), their non-empty cells,
 * and those cells as one value. */
function reader(m: FieldMap, head: string[]) {
  // A field's columns are worked out once: every cell read asks for them (#655).
  const known = new Map<string, number[]>(), find = (f: string) => m[f]! < 0 ? [] : IMULTI.has(f) ? head.map((h, i) => h === head[m[f]!] ? i : -1).filter(i => i >= 0) : [m[f]!];
  const cols = (f: string) => { let c = known.get(f); if (!c) known.set(f, c = find(f)); return c };
  const vals = (r: string[], f: string) => cols(f).map(i => String(r[i] ?? '').trim()).filter(Boolean);
  const val: Val = (r, f) => vals(r, f).join(IMULTI.has(f) ? ',' : ' ');
  return { cols, vals, val };
}
/** The picked rows' items and the items above them; those not picked themselves are marked ctx. */
function keepPicked(items: ImpItem[], rowItem: (ImpItem | undefined)[], on: (ri: number) => boolean): ImpItem[] {
  const all = new Map(items.map(i => [i.id, i])), keep = new Set<ImpItem>(), mine = new Set(rowItem.filter((it, ri): it is ImpItem => !!it && on(ri)));
  for (const it0 of mine) for (let it: ImpItem | undefined = it0; it && !keep.has(it); it = it.parent ? all.get(it.parent) : undefined) { keep.add(it); if (!mine.has(it)) it.ctx = true }
  return items.filter(i => keep.has(i));
}
/** A task waits on what its feature waits on, as compute() has it: for loopGuard(), each task on its feature. A link to a
 * feature then makes a loop when what it waits on waits on one of the feature's tasks. */
const gates = (items: readonly Item[], parent: (i: Item) => string | null): Edge[] => {
  const feats = new Set(items.filter(i => i.type === 'feat').map(i => i.id));
  return items.flatMap(i => { const p = i.type === 'task' ? parent(i) : null; return p && feats.has(p) ? [[p, i.id] as const] : [] });
};
/** A link left out for making a loop, as the notes name it (#861): by ticket key, else by name. */
const loopSay = (to: Item, from: Item) => `${to.key || to.name} waits on ${to === from ? 'itself' : from.key || from.name}`;
/** What follows a dependency's row and type in a project tool's file: "+2d", "-1 week", "+50%". */
const LAG = /^\s*[+\u2212-]\s*(?=[\d.]*[1-9])[\d.]+\s*(e?(d|w|h|m|mo)|days?|wks?|weeks?|hrs?|hours?|mins?|mons?|months?|%)?\s*$/i;
/** The file's links between the kept items: each row's Depends on and Blocks entries. keyed: the file has ticket keys,
 * so a bare number that is no row of it may be one. */
function importLinks(rows: Rows, rowItem: (ImpItem | undefined)[], kept: ImpItem[], rowBy: Map<string, number>, on: (ri: number) => boolean, val: Val, keyed: boolean, has?: ReadonlyMap<number, string>, given?: readonly RowLink[]) {
  let nl = 0, miss = 0, cut = 0; const refs: Ref[] = [], loops = new Set<string>(), lags = new Map<string, string>();
  // The links between picked rows, once each, in the file's order; which of them make a loop is known when all are read.
  const cand: { to: ImpItem; l: Link; from?: ImpItem }[] = [], named = new Set<string>(), once = (to: Item, id: string) => { const k = `${to.id} ${id}`; return !named.has(k) && !!named.add(k) };
  // A whole entry that is a key in the file wins, so GitHub and GitLab references (group/project#12) work too. In a
  // file with ticket keys a number that is none of them may be a key of the plan's, and else is the number of a row
  // (Ref.row): a Smartsheet file has both, its tickets numbered 1001, 1002… and its Predecessors 1, 2…. The plan is asked
  // for the shorter reading only when it is all of the entry but a link type and a lag ("UDM-22SS +2d"): the "web-2" in
  // "acme/web-2#14" is not the plan's WEB-2.
  // A key's length is bounded, or a cell of 60,000 letters takes a search from each of them to the end.
  const find = (s: string) => {
    const w = s.trim().toLowerCase(); if (rowBy.has(w)) return { ri: rowBy.get(w)!, ty: 'FS' as const, keys: [w] };
    const mm = s.match(/([A-Za-z][A-Za-z0-9_]{0,99}-\d+|^\d+)\s*(FS|SS|FF|SF)?/i); if (!mm) return { ri: -1, ty: 'FS' as const, keys: [w] };
    const k = mm[1]!.toLowerCase(), num = !rowBy.has(k) && /^\d+$/.test(k), ri = num ? +k - 1 : rowBy.get(k) ?? -1, all = w.startsWith(k) && /^\s*(fs|ss|ff|sf)?\s*([+\u2212-]\s*\d.*)?$/.test(w.slice(k.length));
    return { ri, ty: (mm[2] || 'FS').toUpperCase() as LinkType, keys: all ? [w, k] : [w], num: num && keyed && all, lag: (mm[2] || /[a-z%]$/.test(w)) && LAG.test(s.slice(s.indexOf(mm[0]) + mm[0].length)) ? s : '' };
  };
  // Row tr waits on row fr. Only entries on picked rows count as skipped; a link with one end not picked is cut (once,
  // though Jira names a link on both its rows).
  const rowDeps: number[][] = rows.map(() => []);
  // Gives the link made, as Ref.row; '' for none, undefined when the entry counts as skipped.
  const add = (tr: number, fr: number, type: LinkType, mine: boolean, x?: RowLink): string | undefined => {
    const to = rowItem[tr], from = rowItem[fr], mk = (id: string) => link(id, type, x?.lag, x?.st, x?.note);
    if (to && to === from && to.type !== 'obj') { if (mine) loops.add(loopSay(to, to)); return '' }
    if (!to || !from || to.type === 'obj' || !['task', 'ms', 'ext'].includes(from.type)) { if (mine) miss++; return undefined }
    const fresh = !rowDeps[tr]!.includes(fr); if (fresh) rowDeps[tr]!.push(fr);
    if (!on(tr) || !on(fr)) {
      // A picked row waiting on a row left out whose item the plan has: the link is kept, on the plan's item (#663).
      const pid = on(tr) ? has?.get(fr) : undefined;
      if (pid) { if (once(to, pid)) { cand.push({ to, l: mk(pid) }); return `${to.id} ${pid}` } } else if (fresh && (on(tr) || on(fr))) cut++;
      return '';
    }
    if (!once(to, from.id)) return '';
    cand.push({ to, l: mk(from.id), from }); return `${to.id} ${from.id}`;
  };
  // A lag a link has on both its rows (Predecessors and Successors) is one lag.
  const lagAt = (ri: number, h: { ri: number; lag?: string }, blocks: boolean) => { if (h.lag && on(ri)) lags.set(!rowItem[h.ri] ? `${ri} ${h.lag}` : blocks ? `${h.ri}>${ri}` : `${ri}>${h.ri}`, h.lag) };
  const toks = (r: string[], f: string) => val(r, f).split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
  // An entry naming no item the file makes is skipped, unless the plan the file goes into has it.
  const lost = (ri: number, keys: string[], blocks: boolean, l: Link) => { if (!on(ri)) return; miss++; const ks = keys.filter(k => k && (keyed || !/^\d+$/.test(k))); if (ks.length) refs.push({ item: rowItem[ri]!.id, keys: ks, blocks, link: l }) };
  // Those that may be a key of the plan's come after the rest: a link that is only a guess closes no loop for a sure one.
  const byNum = new Map<string, Ref>(), later: (() => void)[] = [], either = (ri: number, h: ReturnType<typeof find>, blocks: boolean, go: () => string | undefined) => {
    if (h.num) later.push(() => guess(ri, h, blocks, go)); else go();
  };
  const guess = (ri: number, h: ReturnType<typeof find>, blocks: boolean, go: () => string | undefined) => {
    const made = go(), it = rowItem[ri]!; if (!on(ri)) return;
    const r: Ref = { item: it.id, keys: h.keys, blocks, link: link('', h.ty), ...(made === undefined ? {} : { row: made }), ...(rowItem[h.ri] === it ? { loop: loopSay(it, it) } : {}) };
    if (made) byNum.set(made, r);
    refs.push(r);
  };
  rows.forEach((r, ri) => {
    if (!rowItem[ri]) return; const mine = on(ri);
    for (const s of toks(r, 'deps')) { const h = find(s); lagAt(ri, h, false); if (rowItem[h.ri]) either(ri, h, false, () => add(ri, h.ri, h.ty, mine)); else lost(ri, h.keys, false, link('', h.ty)) }
    // "Outward issue link (Blocks)" on this row names the issues this one blocks: each waits for it to finish.
    for (const s of toks(r, 'blocks')) { const h = find(s); lagAt(ri, h, true); if (rowItem[h.ri]) either(ri, h, true, () => add(h.ri, ri, h.ty, mine)); else lost(ri, h.keys, true, link('', h.ty)) }
  });
  for (const go of later) go();
  for (const l of given ?? []) if (rowItem[l.to]) { if (rowItem[l.from]) add(l.to, l.from, l.type, on(l.to), l); else lost(l.to, [l.key ?? ''], false, link('', l.type, l.lag, l.st, l.note)) }
  const base = gates(kept, i => i.parent), guard = loopGuard([...base, ...cand.flatMap(c => c.from ? [[c.from.id, c.to.id] as const] : [])]);
  for (const [a, b] of base) guard.add(a, b);
  for (const { to, l, from } of cand) if (from && !guard.add(from.id, to.id)) { const say = loopSay(to, from), r = byNum.get(`${to.id} ${l.id}`); loops.add(say); if (r) r.loop = say } else { to.deps.push(l); nl++ }
  return { nl, miss, cut, loops: [...loops], lags: [...lags.values()], rowDeps, refs };
}

/**
 * Plan items from the file's rows. With pick, only picked rows make items: a row not picked makes one only when a
 * picked row sits under it (marked ctx, as are the groups the import makes up: it places them and is never updated),
 * and links to or from it are cut. An item's parent may be an item already in the plan, from place or under.
 */
export function buildImport({ m, rows, head, place, pick, under, fields, has, from, links, more, rels: relsIn }: ImportSrc): Built {
  const on = (ri: number) => !pick || pick.has(ri);
  const { cols, vals, val } = reader(m, head);
  // Rows by ticket key or Jira issue id, so Parent and link columns may name either.
  // Lookups keyed by names and keys from the file are Maps: a plain {} would hand back Object.prototype for "__proto__"
  // and the import would write onto it (classic import.js has that bug).
  const rowBy = new Map<string, number>(); rows.forEach((r, ri) => { for (const f of ['key', 'iid']) { const k = val(r, f).toLowerCase(); if (k && !rowBy.has(k)) rowBy.set(k, ri) } });
  const pr = rows.map(r => { const p = val(r, 'parent').toLowerCase(); return p && rowBy.has(p) ? rowBy.get(p)! : -1 });
  const ty = rows.map(r => val(r, 'type').toLowerCase()), lab = rows.map(r => new Set(vals(r, 'labels').flatMap(v => v.toLowerCase().split(/[\s,]+/))));
  const epic = (ri: number) => /^(epic|feature|capability)/.test(ty[ri]!), up = new Set(rows.map((_, ri) => epic(ri) ? pr[ri] : -1));
  // A ticket key is one item (#663): a row whose key a row above it has makes nothing, and is counted.
  const dup: [number, string][] = [], keys = new Set<string>();
  rows.forEach((r, ri) => { const k = val(r, 'key'), lk = k.toLowerCase(); if (!k || !val(r, 'name')) return; if (keys.has(lk)) dup.push([ri, k]); else keys.add(lk) });
  const isDup = new Set(dup.map(d => d[0]));
  // Plan level per row: the parent of an epic is an objective, as are initiatives; Jira has no milestones or externals, so the Jira download labels them.
  const lvl = rows.map((r, ri) => !val(r, 'name') || isDup.has(ri) ? '' : lab[ri]!.has('relyk-milestone') ? 'ms' : lab[ri]!.has('relyk-external') ? 'ext' : /^(initiative|objective|theme)/.test(ty[ri]!) || up.has(ri) ? 'obj' : epic(ri) ? 'feat' : 'task');
  const hasSt = m.status! >= 0 || m.cat! >= 0, ownSt = String(head[m.status!] ?? '').trim().toLowerCase() === OWN_STATUS;
  const st = (r: string[]) => stOf(val(r, 'cat'), val(r, 'status'), m.status! >= 0, ownSt);
  // An issue carried over keeps every sprint it was in, oldest first: the last is the one it's in now.
  const ps = (r: string[]) => ({ pi: psName(val(r, 'pi')), sprint: psName(vals(r, 'sprint').at(-1)) });
  const notes = (r: string[]) => { const v = val(r, 'notes'), i = v.indexOf(JMARK); return (i < 0 ? v : v.slice(0, i)).trim() };
  const rels: Release[] = [], relBy = new Map<string, Release>(); let multiRel = 0;
  const relOf = (r: string[], ri: number) => { const vs = vals(r, 'rel'); if (!vs.length) return ''; if (vs.length > 1 && on(ri)) multiRel++; const k = vs[0]!.toLowerCase(); let rl = relBy.get(k); if (!rl) { rl = { id: nid(), name: vs[0]!, target: '', status: 'planned', notes: '' }; relBy.set(k, rl); rels.push(rl) } return rl.id };
  const items: ImpItem[] = [], objBy = new Map<string, ImpItem>(), featBy = new Map<string, ImpItem>(), rowItem: (ImpItem | undefined)[] = [];
  const keyed = (it: ImpItem, r: string[]) => { it.key = val(r, 'key'); const id = val(r, 'rid'); if (id) it.rid = id; return it };
  // auto marks groups made up by the import (not rows), dropped when importing into a plan that already has all their items.
  const obj = (name: string) => { const k = name.toLowerCase(); let o = objBy.get(k); if (!o) { o = mk(nid(), 'obj', null, name); o.auto = true; items.push(o); objBy.set(k, o) } return o };
  const group = (k: string, oid: string, name: string) => { let f = featBy.get(k); if (!f) { f = mk(nid(), 'feat', oid, name); f.auto = true; items.push(f); featBy.set(k, f) } return f.id };
  const loose = { feat: false, obj: false }, at = { feat: '', obj: '' };
  const objOf = (r: string[]) => { const v = val(r, 'objective'); if (v) return obj(v).id; loose.obj = true; return at.obj = 'id' in place.obj ? place.obj.id : obj(place.obj.name).id };
  // Row ri's picked parent, when it is of type t.
  const picked = (ri: number, t: 'obj' | 'feat') => { const u = under?.get(ri); if (!u) return ''; if ('row' in u) { const x = rowItem[u.row]; return x?.type === t ? x.id : '' } return u.type === t ? u.id : '' };
  // Dates (#653): each column read one way round; a picked row's cell that can't be read for sure is left empty and
  // counted, and a start after its end is left empty and counted, as the editor refuses one.
  const df = Object.fromEntries(DATE_F.map(f => [f, dayFirst(rows.map(r => val(r, f)))]));
  let unread = 0, endFirst = 0;
  const date = (r: string[], ri: number, f: string) => { const raw = val(r, f), d = pdate(raw, df[f]); if (raw && !d && on(ri)) unread++; return d };
  // An objective's or feature's own Start and Due (#557); its actual dates come from its tasks.
  const gd = (r: string[], ri: number) => {
    const sb = date(r, ri, 'startBy'), due = date(r, ri, 'due'), t = !grpOrderOk(sb, due);
    if (t && on(ri)) endFirst++;
    return { startBy: t ? '' : sb, due };
  };
  const dates = (r: string[], ri: number) => {
    const sb = date(r, ri, 'startBy'), due = date(r, ri, 'due'), so = date(r, ri, 'startedOn'), dn = date(r, ri, 'doneOn'), t = !grpOrderOk(sb, due), a = !grpOrderOk(so, dn);
    if ((t || a) && on(ri)) endFirst++;
    return { startBy: t ? '' : sb, due, startedOn: a ? '' : so, doneOn: dn };
  };
  const objRow = new Map<string, number>(), differ = (a: number, b: number) => ['key', 'iid'].some(f => { const x = val(rows[a]!, f), y = val(rows[b]!, f); return !!x && !!y && x !== y });
  rows.forEach((r, ri) => {
    if (lvl[ri] !== 'obj') return; const nm = val(r, 'name'), first = objRow.get(nm.toLowerCase()); let o: ImpItem;
    // Two rows of one name are one objective, unless their keys or ids say they are two (#860).
    if (first !== undefined && differ(first, ri)) items.push(o = mk(nid(), 'obj', null, nm)); else { o = obj(nm); if (first === undefined) objRow.set(nm.toLowerCase(), ri) }
    keyed(o, r); delete o.auto; o.owner = val(r, 'owner'); o.notes = notes(r); o.rel = relOf(r, ri); Object.assign(o, gd(r, ri)); rowItem[ri] = o;
  });
  rows.forEach((r, ri) => {
    if (lvl[ri] !== 'feat') return; const nm = val(r, 'name'), po = rowItem[pr[ri]!];
    const f = keyed(mk(nid(), 'feat', picked(ri, 'obj') || (po?.type === 'obj' ? po.id : objOf(r)), nm, { owner: val(r, 'owner'), notes: notes(r), rel: relOf(r, ri), ...gd(r, ri), ...ps(r) }), r); items.push(f); rowItem[ri] = f; featBy.set(nm.toLowerCase(), f);
  });
  const featFor = (r: string[], ri: number): string => {
    const u = picked(ri, 'feat'); if (u) return u;
    const p = rowItem[pr[ri]!];
    if (p?.type === 'feat') return p.id; if (p?.type === 'task') return p.parent!; if (p?.type === 'obj') return group('\n' + p.id, p.id, 'Ungrouped');
    const fv = val(r, 'feature'), fr = rowItem[rowBy.get(fv.toLowerCase()) ?? -1]; if (fr?.type === 'feat') return fr.id;
    if (fv) return group(fv.toLowerCase(), objOf(r), fv);
    loose.feat = true; return at.feat = 'id' in place.feat ? place.feat.id : group(place.feat.name.toLowerCase(), objOf(r), place.feat.name);
  };
  const task = (r: string[], ri: number) => { const t = keyed(mk(nid(), 'task', featFor(r, ri), val(r, 'name'), { owner: val(r, 'owner'), status: hasSt ? st(r) : 'todo', ...dates(r, ri), notes: notes(r), rel: relOf(r, ri), ...ps(r) }), r); if (hasSt && val(r, 'status')) t.stn = val(r, 'status'); items.push(t); rowItem[ri] = t };
  // Sub-tasks go after the tasks they belong to and join the same feature: the plan has three levels.
  let sub = 0;
  rows.forEach((r, ri) => { if (lvl[ri] === 'task' && lvl[pr[ri]!] !== 'task') task(r, ri) });
  rows.forEach((r, ri) => { if (lvl[ri] === 'task' && !rowItem[ri]) { if (on(ri)) sub++; task(r, ri) } });
  rows.forEach((r, ri) => {
    const l = lvl[ri]; if (l !== 'ms' && l !== 'ext') return; const dn = hasSt && st(r) === 'done';
    const x = keyed(mk(nid(), l, null, val(r, 'name'), { owner: val(r, 'owner'), status: l === 'ms' ? (dn ? 'done' : 'todo') : (dn ? 'delivered' : 'pending'), due: date(r, ri, 'due'), notes: notes(r), rel: relOf(r, ri), ...(l === 'ms' ? ps(r) : {}) }), r); items.push(x); rowItem[ri] = x;
  });
  // The app's own CSV (#661): the fields of a row no column maps to, and each release as the file has it.
  more?.forEach((o, ri) => { const it = rowItem[ri]; if (it) Object.assign(it, o) });
  rowItem.forEach((it, ri) => { if (!it) return; if (hasSt && !val(rows[ri]!, 'status') && !val(rows[ri]!, 'cat')) it.blank = true });
  for (const d of relsIn ?? []) { const k = d.name.toLowerCase(); let rl = relBy.get(k); if (!rl) { rl = { id: nid(), name: d.name, target: '', status: 'planned', notes: '' }; relBy.set(k, rl); rels.push(rl) } Object.assign(rl, d) }
  // Custom field columns: a date in any form Due takes; a value that doesn't fit its field is left out.
  const builtin = new Set(IFIELDS.flatMap(([f]) => cols(f))), cfc = cfColumns(head, fields ?? [], builtin);
  const cfBad = cfc.map(([f]) => ({ name: f.name, num: f.type === 'number', vals: [] as string[] }));
  const cdf = cfc.map(([, c]) => dayFirst(rows.map(r => String(r[c] ?? '').trim())));
  rows.forEach((r, ri) => {
    const it = rowItem[ri]; if (!it) return;
    const ls = normLabels(vals(r, 'labels').flatMap(v => v.split(',')).filter(l => !/^relyk-(milestone|external)$/i.test(l.trim()))); if (ls.length) it.labels = ls;
    cfc.forEach(([f, c], k) => {
      const raw = String(r[c] ?? '').trim(), d = f.type === 'date' ? pdate(raw, cdf[k]) : '';
      if (f.type === 'date' && raw && !d && on(ri)) unread++;
      const x = cfParse(f, f.type === 'date' ? d : raw); if (x === null) { if (on(ri)) cfBad[k]!.vals.push(raw) } else if (x !== '') setCustom(it, f.id, x);
    });
  });
  // Every row's item is made, so a picked row lands where it would in a whole import; then only the picked rows' items,
  // the items above them and the releases they use are kept.
  const kept = pick ? keepPicked(items, rowItem, on) : items;
  const rl = pick ? rels.filter(r => kept.some(i => i.rel === r.id)) : rels;
  const { nl, miss, cut, loops, lags, rowDeps, refs } = importLinks(rows, rowItem, kept, rowBy, on, val, m.key! >= 0, pick && has, links);
  // A column read into one a tool's reader added is read too.
  const used = new Set([...builtin, ...cfc.map(([, c]) => c)]); for (const c of [...used]) for (const o of from?.get(c) ?? []) used.add(o);
  const skip = [...new Set(head.filter((h, i) => h && !used.has(i)))];
  // What the file gives of an item, for telling items of one name apart (impMatch).
  const held = { f: ['owner', 'notes', 'startBy', 'due', 'startedOn', 'doneOn', 'pi', 'sprint', 'labels', 'key', 'rel'].filter(f => cols(f).length), st: hasSt, own: !!more, cf: cfc.map(([f]) => f.id) };
  // A ctx item made by a row isn't counted: it only places others (groups made up are, as without pick).
  const n = (t: string) => kept.filter(i => i.type === t && (!i.ctx || i.auto)).length;
  return { items: kept, rels: rl, nl, miss, cut, loops, sub, multiRel, skip, hasSt, unread, endFirst, lags, cfBad: cfBad.filter(f => f.vals.length), counts: { obj: n('obj'), feat: n('feat'), task: n('task'), ms: n('ms'), ext: n('ext') }, rowItem: rows.map((_, ri) => rowItem[ri]?.id ?? ''), rowDeps, refs, loose, at, dup, held, ...(pick ? { all: items } : {}) };
}

/** amb: the imported items that could be more than one of the plan's (Several match): nothing is done with them. skip:
 * those, and what would be added under them. maybe: the plan's items they could be. clash: the imported items left unmatched whose ticket key is on another kind
 * of item in the plan (#663), with that item. */
export interface Matched {
  idm: Record<string, string>; upd: [Item, ImpItem][]; add: ImpItem[]; amb: Set<string>; skip: Set<string>; maybe: Set<Item>; clash: Map<string, Item>;
  /** A tracker's pull only: the tickets left out because the plan has them as another kind of item (#565), and the items
   * left out with them, which have no place without them. Both are in skip. */
  taken: string[]; homeless: string[];
}
/** add without the groups that only place others and now place nothing. */
function usedGroups(add: ImpItem[]) {
  for (const t of ['feat', 'obj']) { const has = new Set(add.map(i => i.parent)); add = add.filter(i => !((i.auto || i.ctx) && i.type === t && !has.has(i.id))) }
  return add;
}
/** For a pull: the records whose ticket is on an item that was given another kind here (#565, synced.ticket), with that
 * item. One that only names the ticket, such as an external, holds nothing back. */
function retyped(P: Plan, b: Built) {
  const out = new Map<string, Item>(); if (!b.live) return out;
  const tk = (i: Item) => tkKey(i).toLowerCase(), held = new Map(P.items.flatMap(e => e.synced?.ticket && e.synced.ticket.toLowerCase() === tk(e) ? [[tk(e), e] as const] : []));
  if (held.size) for (const it of b.items) { const o = held.get(keyOf(it)); if (o && o.type !== it.type && !P.items.some(e => e.type === it.type && keyOf(e) === keyOf(it))) out.set(it.id, o) }
  return out;
}
/** Takes the records in out (retyped()) out of x, so they are neither added again nor changed. What the pull adds under
 * one goes where the plan's item is: in it or an ancestor that can hold it, or in an objective's first feature. */
function leaveRetyped(P: Plan, b: Built, x: Matched, out: ReadonlyMap<string, Item>) {
  const own = new Map(P.items.map(e => [e.id, e])), gone = new Set(out.keys());
  for (const it of b.items) if (gone.has(it.id)) x.taken.push(it.key);
  const home = (o: Item, t: ItemType) => {
    for (let n: Item | undefined = o; n; n = own.get(n.parent!)) if (n.type === t) return n.id;
    return t === 'feat' && o.type === 'obj' ? P.items.find(n => n.type === 'feat' && n.parent === o.id)?.id : undefined;
  };
  // Parents come first in b.items, so what a dropped feature would hold is dropped after it.
  for (const it of b.items) {
    if (!it.parent || gone.has(it.id) || !gone.has(it.parent) || !x.add.includes(it)) continue;
    const o = out.get(it.parent), h = o && home(o, it.type === 'task' ? 'feat' : 'obj');
    if (h) it.parent = h; else { gone.add(it.id); if (it.key) x.homeless.push(it.key) }
  }
  x.add = usedGroups(x.add.filter(i => !gone.has(i.id)));
  // Left out as a skipped row is: no link to it, and no release only it names.
  for (const id of gone) x.skip.add(id);
  return x;
}
/** An item's labels as the import compares them: one with a comma in it is two in a file. */
const labKeys = (ls: string[] | undefined) => normLabels((ls ?? []).flatMap(l => l.split(','))).map(labKey).join();
/** An item's ticket key as matching compares it. */
const keyOf = (i: Item) => String(i.key || '').trim().toLowerCase();
const relName = (rs: readonly Release[], id: string | undefined) => (id && rs.find(r => r.id === id)?.name.trim().toLowerCase()) || '';
/** Every field of an item the file gives, as one text: a row and one of the plan's items with the same text are equal in
 * all the file says. row: of the file's items, plan: of the plan's. */
function texts(P: Plan, b: Built, calc: () => Computed) {
  const { f, st, own, cf } = b.held, mine = new Map((b.all ?? b.items).map(i => [i.id, i])), at = new Map(P.items.map(i => [i.id, i])), L = P.statuses;
  const fits = (x: string, t: ItemType) => x === 'startedOn' || x === 'doneOn' ? t === 'task' || (own && !isGrp({ type: t })) : x === 'startBy' ? own || (t !== 'ms' && t !== 'ext') : x === 'pi' || x === 'sprint' ? hasPs(t) : true;
  const text = (i: Item, notes: string, rel: string, state: string) => JSON.stringify([
    f.filter(x => fits(x, i.type)).map(x => x === 'notes' ? notes.trim() : x === 'rel' ? rel : x === 'key' ? keyOf(i) : x === 'labels' ? labKeys(i.labels) : String(i[x as 'owner'] ?? '').trim()),
    st && !isGrp(i) ? state : '', own ? (i.type === 'ms' ? [i.target] : i.type === 'ext' ? [i.team, i.ref] : [i.blocker]).map(v => String(v ?? '').trim()) : '', cf.map(id => String(i.custom?.[id] ?? '')),
  ]);
  return {
    row: (i: ImpItem) => text(i, i.notes, relName(b.rels, i.rel) || (i.type === 'task' && i.parent ? relName(b.rels, mine.get(i.parent)?.rel) || relName(P.releases, at.get(i.parent)?.rel) : ''),
      i.blank ? 'empty' : i.type === 'task' && L ? stByName(L, i.stn ?? '')?.id ?? 'other' : i.status),
    plan: (i: Item) => text(i, hasLinks(i.notes) ? linksText(i.notes, P, calc()) : i.notes, relName(P.releases, i.rel) || (i.type === 'task' && i.rel !== '-' && i.parent ? relName(P.releases, at.get(i.parent)?.rel) : ''),
      i.type === 'task' && L ? statusOf(L, i).id : i.type === 'ext' && !own && i.status !== 'delivered' ? 'pending' : i.status),
  };
}
/** Which of the plan's items the rows of one name are (#860), rs, all of one kind and under one parent, where the file or
 * the plan has several: es, the plan's. n: how many the file has, with those a key or id already decided. A row's outline
 * number says which it is when the file has as many as the plan and no row equals another one than its number says: the
 * numbers move when items are added or put in another order. A row with no number is the only one it equals in every field
 * the file gives. */
function theSame(rs: readonly ImpItem[], es: readonly Item[], n: number, free: (it: ImpItem, e: Item) => boolean, code: (e: Item) => string | undefined, t: ReturnType<typeof texts>, linked: ReadonlySet<string>) {
  const by = new Map<string, Item[]>(), of = new Map<Item, string>(), want = new Map<Item, ImpItem[]>(), claim = (it: ImpItem, e: Item | undefined) => { if (e && free(it, e)) want.set(e, [...want.get(e) ?? [], it]) };
  for (const e of es) { const k = t.plan(e); of.set(e, k); by.set(k, [...by.get(k) ?? [], e]) }
  const num = rs.filter(it => it.num && !it.auto).map(it => [it, es.find(e => code(e) === it.num), t.row(it)] as const);
  if (n === es.length && !num.some(([, e, k]) => by.has(k) && (!e || of.get(e) !== k))) for (const [it, e] of num) claim(it, e);
  const bare = new Map<string, ImpItem[]>(); for (const it of rs) if (!it.num && !it.auto) { const k = t.row(it); bare.set(k, [...bare.get(k) ?? [], it]) }
  for (const [k, its] of bare) {
    const same = by.get(k) ?? [];
    // Items alike in everything, which nothing tells apart, not even a link or what is under them: any pairing is the same.
    if (same.length === its.length && (same.length === 1 || (!isGrp(its[0]!) && ![...its, ...same].some(i => i.deps.length || linked.has(i.id))))) its.forEach((it, i) => claim(it, same[i]));
  }
  return [...want].flatMap(([e, its]) => its.length === 1 ? [[its[0]!, e] as const] : []);
}
// Pairs imported items with items already in plan P, so importing the same file again updates instead of duplicating.
// One rule for every kind (#860): a Relyk Chains id (from the Jira download) or a ticket key decides; else a name that is
// once among its siblings in the file and in the plan; else theSame(); else nothing is done with the row, and the dialog
// says Several match. A file doesn't say where a milestone or external sits, so all of the plan's are its siblings. An
// objective or feature whose name is nowhere among its siblings is the plan's only one of that name, wherever it is, when
// the file has it once too (#239). The whole file is matched, also when only some rows are picked. A ctx item only
// places what's under it: matched, it isn't updated.
function impMatch(P: Plan, b: Built): Matched {
  // Set aside before any match by name, or a record could give another item the ticket.
  const apart = retyped(P, b), file = (b.all ?? b.items).filter(i => !apart.has(i.id)), to = new Map<string, Item>(), taken = new Set<Item>(), amb = new Set<string>(), skip = new Set<string>(), maybe = new Set<Item>(), k = keyOf;
  const nm = (i: Item) => i.name.trim().toLowerCase(), kind = (i: Item) => `${i.type}\n${nm(i)}`;
  // Lists in plan order, by id, key and name: a search of the whole plan for every row takes too long (#655).
  const list = <T,>(xs: readonly T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const q = f(x); if (!q) continue; const l = m.get(q); if (l) l.push(x); else m.set(q, [x]) } return m };
  const byId = new Map(P.items.map(e => [e.id, e])), byKey = list(P.items, k), byKind = list(P.items, kind), fileKind = list(file, kind);
  const sib = (i: Item, parent: string | null) => `${i.type === 'task' || i.type === 'feat' ? parent ?? '' : ''}\n${kind(i)}`, planSib = list(P.items, e => sib(e, e.parent));
  let C: Computed | undefined, T: ReturnType<typeof texts> | undefined, links: Set<string> | undefined; const calc = () => C ??= compute(P);
  const linked = () => links ??= new Set([...P.items, ...file].flatMap(i => i.deps.map(l => l.id)).concat(b.refs.map(r => r.item)));
  const pair = (it: ImpItem, e: Item) => { to.set(it.id, e); taken.add(e) }, up = (it: ImpItem) => it.parent ? to.get(it.parent)?.id ?? it.parent : null;
  // Two keys that differ are two items.
  const free = (it: ImpItem, e: Item) => !taken.has(e) && !(k(e) && k(it));
  for (const t of ['obj', 'feat', 'task', 'ms', 'ext'] as const) {
    const its = file.filter(i => i.type === t), ok = (e: Item) => e.type === t && !taken.has(e);
    for (const it of its) { const i = it.rid ? byId.get(it.rid) : undefined, e = i && ok(i) ? i : k(it) ? byKey.get(k(it))?.find(ok) : undefined; if (e) pair(it, e) }
    const left: ImpItem[] = [];
    for (const [q, all] of list(its, i => sib(i, up(i)))) {
      const rs = all.filter(it => !to.has(it.id)), es = planSib.get(q) ?? [], may = rs.filter(it => es.some(e => free(it, e)));
      left.push(...rs.filter(it => !may.includes(it))); if (!may.length) continue;
      if (all.length === 1 && es.length === 1) { pair(may[0]!, es[0]!); continue }
      for (const [it, e] of theSame(may, es, all.length, free, e => calc().code[e.id], T ??= texts(P, b, calc), linked())) pair(it, e);
      for (const it of may) if (!to.has(it.id)) { amb.add(it.id); for (const e of es) if (free(it, e)) maybe.add(e) }
    }
    if (t === 'feat') for (const it of left) {
      const es = byKind.get(kind(it)) ?? [], could = es.filter(e => free(it, e));
      if (could.length && es.length === 1 && fileKind.get(kind(it))!.length === 1) pair(it, could[0]!); else if (could.length) { amb.add(it.id); for (const e of could) maybe.add(e) }
    }
    for (const it of its) if (!b.live && !to.has(it.id) && (amb.has(it.id) || (it.parent && skip.has(it.parent)))) skip.add(it.id);
  }
  const idm: Record<string, string> = {}, upd: [Item, ImpItem][] = [], clash = new Map<string, Item>(); let add: ImpItem[] = [];
  for (const it of b.items) {
    const e = to.get(it.id); if (e) { idm[it.id] = e.id; if (!it.ctx) upd.push([e, it]); continue }
    if (skip.has(it.id)) continue; add.push(it);
    if (!it.ctx && k(it)) { const o = byKey.get(k(it))?.find(e => e.type !== it.type); if (o) clash.set(it.id, o) }
  }
  add = usedGroups(add);
  for (const e of taken) maybe.delete(e);
  const x: Matched = { idm, upd, add, amb, skip, maybe, clash, taken: [], homeless: [] };
  return apart.size ? leaveRetyped(P, b, x, apart) : x;
}
/** links: the file's links the import adds, each with the item that gains it (one of the plan's, or one of add). loops:
 * those left out because, with the plan's own links and the ones before them, they would make a loop (#659), in words.
 * found: how many of the entries that name no item in the file (Built.refs) name one of the plan's (#862), less those left out
 * because more than one of its items has the number they give. noLoop: those of the
 * file's own loops (Built.loops) that came of reading such a number as a row's. rels: the releases the import adds; relOff: the names of those the plan has, but not as the app's own CSV
 * gives them: an import doesn't change a release. */
export interface Planned extends Matched { links: [Item, Link][]; loops: string[]; noLoop: string[]; found: number; rels: Release[]; relOff: string[] }
/** What importing b into plan P does, before it is done: the summary counts from it what impApply() then applies. The
 * links are checked for loops over the plan with the new items in it. */
function impPlanned(P: Plan, b: Built): Planned {
  const x = impMatch(P, b), id = (v: string) => x.idm[v] || v, cand: [Item, Link][] = [], fresh = new Set<Item>(x.add), have = new Map<Item, Set<string>>(), loops: string[] = [];
  const want = (to: Item, l: Link, from: string) => {
    let h = have.get(to); if (!h) have.set(to, h = new Set(fresh.has(to) ? [] : to.deps.map(d => d.id)));
    if (from !== to.id && !h.has(from) && !x.skip.has(from)) { h.add(from); cand.push([to, { ...l, id: from }]) }
  };
  const inPlan = (r: Release) => P.releases.find(q => q.name.trim().toLowerCase() === r.name.toLowerCase()), use = new Set(b.items.filter(i => !x.skip.has(i.id)).map(i => i.rel)), off = new Set(b.items.filter(i => x.skip.has(i.id)).map(i => i.rel));
  const rels = b.rels.filter(r => !inPlan(r) && (b.held.own || use.has(r.id) || !off.has(r.id)));
  const relOff = b.held.own ? b.rels.filter(r => { const e = inPlan(r); return !!e && (['target', 'status', 'due', 'notes'] as const).some(f => String(r[f] ?? '').trim() !== String(e[f] ?? '').trim()) }).map(r => r.name) : [];
  // What the file names by ticket key and doesn't hold may be in the plan (#862); a key two of its items have is neither's. A
  // number that is a key there is that item, not the row of that number.
  let found = 0; const named: [Item, Link, string][] = [], noLoop: string[] = [], not = new Set<string>();
  if (b.refs.length) {
    const mine = new Map<string, Item>([...x.upd.map(([e, it]) => [it.id, e] as const), ...x.add.map(it => [it.id, it] as const)]), byKey = new Map<string, Item[]>();
    for (const e of P.items) { const k = keyOf(e), l = byKey.get(k); if (!k) continue; if (l) l.push(e); else byKey.set(k, [e]) }
    // Any item but an objective can wait; a task, milestone or external can be waited on.
    const can = (i: Item, waits: boolean) => waits ? i.type !== 'obj' : i.type !== 'obj' && i.type !== 'feat';
    for (const r of b.refs) {
      // Of a row left out, nothing is missing.
      if (x.skip.has(r.item)) { if (r.row === undefined) found++; continue }
      const me = mine.get(r.item), es = new Set(r.keys.flatMap(k => byKey.get(k) ?? []).filter(e => can(e, r.blocks))), e = es.size === 1 ? [...es][0] : undefined;
      if (r.row !== undefined && es.size) { not.add(r.row); if (r.loop) noLoop.push(r.loop) }
      if (me && e === me) { if (r.row === undefined) found++; loops.push(loopSay(me, me)); continue }
      if (!me || !e || !can(me, !r.blocks)) { if (r.row !== undefined && es.size) found--; continue }
      if (r.row === undefined) found++; named.push(r.blocks ? [e, r.link, me.id] : [me, r.link, e.id]);
    }
  }
  for (const [e, it] of [...x.upd, ...x.add.map(it => [it, it] as const)]) for (const l of it.deps) if (!not.has(`${it.id} ${l.id}`)) want(e, l, id(l.id));
  for (const [to, l, from] of named) want(to, l, from);
  if (!cand.length) return { ...x, links: cand, loops, noLoop, found, rels, relOff };
  const all = new Map<string, Item>([...P.items, ...x.add].map(i => [i.id, i])), base = gates([...all.values()], i => i.parent && id(i.parent));
  // The plan's own links, less those compute() doesn't follow: to an item that is gone, a group or itself, and a feature's
  // to its own task.
  for (const i of P.items) for (const l of i.deps) { const f = all.get(l.id); if (f && f !== i && f.type !== 'obj' && f.type !== 'feat' && !(i.type === 'feat' && f.parent === i.id)) base.push([l.id, i.id]) }
  const guard = loopGuard([...base, ...cand.map(([to, l]) => [l.id, to.id] as const)]), links: [Item, Link][] = [];
  for (const [a, b] of base) guard.add(a, b);
  for (const c of cand) if (guard.add(c[1].id, c[0].id)) links.push(c); else loops.push(loopSay(c[0], all.get(c[1].id)!));
  return { ...x, links, loops, noLoop, found, rels, relOff };
}
/** ch: the ids of the plan's items the import changed (#663): a matched item the file has as the plan has it isn't one. */
export interface Applied extends Planned { ch: Set<string> }
/** What importing b into plan P would do, done on copies: P and b are left as they are. The preview counts from it. */
export const impDry = (P: Plan, b: Built): Applied => impApply(JSON.parse(JSON.stringify(P)) as Plan, JSON.parse(JSON.stringify(b)) as Built);
/** What the import does with one of b's items: e, its match in P ('' for none); same, applying it leaves that item as
 * it is; add, the import adds it (neither: a group the import made up and has no use for); amb, it could be more than
 * one item in P, and skip, nothing is done with it, for that or because it goes under one that could; clash, the kind of the plan's item that has its ticket key ('' for none). */
export interface Result { e: string; same: boolean; add: boolean; amb: boolean; skip: boolean; clash: ItemType | '' }
/** What importing b into plan P does to each of b's items (the preview's Result column). P and b are left as they are.
 * x: impDry(P, b), when the caller has it. */
export function impResults(P: Plan, b: Built, x = impDry(P, b)) {
  const added = new Set(x.add.map(i => i.id)), out = new Map<string, Result>();
  for (const it of b.items) { const e = x.idm[it.id] ?? ''; out.set(it.id, { e, same: !!e && !x.ch.has(e), add: added.has(it.id), amb: x.amb.has(it.id), skip: x.skip.has(it.id), clash: x.clash.get(it.id)?.type ?? '' }) }
  return out;
}
/** Into a plan, whether some row still needs the place the dialog asks for (#663): a task with no feature, a feature
 * with no objective. One the import adds does. One the plan already has stays where it is, so it needs none, except a
 * task matched by its name: that match depends on the place chosen, so the choice stays. */
export function impLoose(b: Built, r: ReadonlyMap<string, Result>) {
  const open = (t: 'task' | 'feat', p: string) => !!p && b.items.some(i => {
    const x = i.type === t && i.parent === p ? r.get(i.id) : undefined;
    return !!x && (x.add || x.skip || (!!x.e && t === 'task' && !i.rid && !keyOf(i)));
  });
  return { feat: open('task', b.at.feat), obj: open('feat', b.at.obj) };
}
// Adds an import to plan P (inside mutate() for the open plan). Matched items get the file's non-empty values and any new links; they are not moved.
export function impApply(P: Plan, b: Built): Applied {
  const x = impPlanned(P, b), rm: Record<string, string> = {}, was = x.upd.map(([e]) => JSON.stringify(e));
  // What the plan's own downloads write for notes with links to items in them (textLinks.ts), read before anything changes.
  const linked = x.upd.filter(([e]) => hasLinks(e.notes)), C = linked.length ? compute(P) : null, asText = new Map(C && linked.map(([e]) => [e, linksText(e.notes, P, C).trim()]));
  for (const r of b.rels) { const e = P.releases.find(q => q.name.trim().toLowerCase() === r.name.toLowerCase()); if (e) rm[r.id] = e.id }
  P.releases.push(...x.rels);
  // The file's links come from x.links, which left out the ones that would make a loop.
  const id = (v: string) => x.idm[v] || v, fix = (it: ImpItem) => { if (it.parent) it.parent = id(it.parent); it.deps = []; if (it.rel) it.rel = rm[it.rel] || it.rel; delete it.auto; delete it.rid; delete it.ctx; delete it.num; delete it.blank; return it };
  // A task's status by the name its row gives, when the plan has its own statuses (#389) and one has that name.
  const L = P.statuses, named = (e: Item, it: ImpItem) => { const n = it.stn; delete it.stn; if (!L || e.type !== 'task' || !b.hasSt) return; const s = n ? stByName(L, n) : undefined; if (s?.cat === e.status) e.st = s.id; else delete e.st; tidySt(L, e) };
  // Jira puts the Fix Version on every issue; a task whose feature already has that release just inherits it.
  const at = new Map<string, Item>(); for (const i of P.items) if (!at.has(i.id)) at.set(i.id, i); for (const i of x.add) if (!at.has(i.id)) at.set(i.id, i);
  const inh = (it: ImpItem, par: string | null) => { if (it.type === 'task' && it.rel && par && at.get(par)?.rel === it.rel) it.rel = '' };
  for (const [e, it] of x.upd) {
    // A group the import made up from a name in the file only places rows: the plan's own keeps its name (#663).
    const made = it.auto, blank = it.blank; fix(it); if (made) continue;
    // Text the file has as the plan's download writes it is no change (#860): spaces at its ends are gone, links in
    // notes are names, and a label with a comma in it is two.
    if (it.name === e.name.trim()) it.name = e.name;
    if (it.owner === e.owner.trim()) it.owner = e.owner;
    if (it.notes === (asText.get(e) ?? e.notes.trim())) it.notes = '';
    inh(it, e.parent); e.name = it.name;
    // A new owner text no longer means the person picked before (#200).
    if (it.owner && it.owner !== e.owner) delete e.ownerId;
    for (const f of ['owner', 'notes', 'startedOn', 'doneOn', 'rel'] as const) if (it[f]) e[f] = it[f];
    // A key matched ignoring case stays as the plan writes it (#663).
    if (it.key && keyOf(it) !== keyOf(e)) e.key = it.key;
    for (const f of ['due', 'startBy'] as const) if (it[f]) e[f] = it[f];
    // What only the app's own CSV has: a milestone's target, an external's team and ticket, the External blocker (#860).
    for (const f of ['target', 'team', 'ref', 'blocker'] as const) if (it[f] && it[f] !== e[f]?.trim()) e[f] = it[f]!;
    // An objective's or feature's Due stays on or after its Start: when they cross, Due wins and Start is dropped, as sync does.
    if (isGrp(e) && !grpOrderOk(e.startBy, e.due)) e.startBy = '';
    for (const [k, v] of Object.entries(it.custom ?? {})) setCustom(e, k, v);
    if (hasPs(e.type)) { if (it.pi) e.pi = it.pi; if (it.sprint) e.sprint = it.sprint }
    // A label the item has keeps its spelling: the Jira download writes "two words" as "two-words" (#661).
    if (it.labels && labKeys(it.labels) !== labKeys(e.labels)) e.labels = normLabels(it.labels.map(l => e.labels?.find(o => labKey(o) === labKey(l)) ?? l));
    // A file only says whether an external is delivered, so a not-delivered row keeps its finer state (committed, at risk…).
    // An empty Status cell says nothing, so the plan's status stays (#860).
    if (b.hasSt && !blank && e.type !== 'obj' && e.type !== 'feat' && !(e.type === 'ext' && it.status === 'pending' && e.status !== 'delivered')) {
      // A task the file moves out of Done or back to Not started loses the actual dates that status can't have, as a
      // status change in the plan does (stampStatus), unless the file gives them (#663).
      if (e.type === 'task' && e.status !== it.status && it.status !== 'done') { if (!it.doneOn) e.doneOn = ''; if (it.status === 'todo' && !it.startedOn) e.startedOn = '' }
      e.status = it.status; named(e, it);
    }
    delete it.stn;
  }
  for (const it of x.add) { fix(it); inh(it, it.parent); named(it, it) }
  for (const [to, l] of x.links) to.deps.push(l);
  // An item of the plan that a new row blocks gains the link, whether or not the file holds it (#862).
  const fresh = new Set<Item>(x.add); P.items.push(...x.add);
  return { ...x, ch: new Set([...x.upd.filter(([e], i) => JSON.stringify(e) !== was[i]), ...x.links.filter(([to]) => !fresh.has(to))].map(([e]) => e.id)) };
}

/** Whether an import, dry run as x, would leave the plan as it is (#861): the dialog then has nothing to import. */
export const impIdle = (x: Applied) => !x.add.length && !x.ch.size && !x.rels.length;
/**
 * The preview's summary line (impPreview). Into plan P it says what will be added and where (lbl: the plan's item
 * labels, "1.2"), and how many items already there it changes. left: the rows not picked. x: impDry(P, b), when the
 * caller has it.
 */
export function impSummary(b: Built, P: Plan | null, left = 0, lbl: Readonly<Record<string, string>> = {}, x = P ? impDry(P, b) : null) {
  let s: string;
  if (P && x) {
    const n = (t: string) => x.add.filter(i => i.type === t).length, id = (v: string) => x.idm[v] || v;
    const to = new Set(x.add.filter(i => i.type === 'task').map(i => id(i.parent!))), dest = to.size === 1 ? P.items.find(i => to.has(i.id)) : undefined;
    const nl = x.links.length;
    const what = [pl(n('obj'), 'objective'), pl(n('feat'), 'feature'), pl(n('task'), 'task') + (dest ? ` to ${[lbl[dest.id], dest.name].filter(Boolean).join(' ')}` : ''),
      pl(n('ms'), 'milestone'), pl(n('ext'), 'external item'), pl(nl, 'link'), pl(x.rels.length, 'release')].filter(w => !w.startsWith('0 '));
    const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what[0];
    s = list ? `Will add ${list}.${n('obj') || n('feat') ? '' : ' No objectives or features created.'}` : x.ch.size ? 'Nothing new to add.' : 'Nothing to add, nothing to update.';
    if (x.ch.size) s += ` ${x.ch.size} already in this plan will be updated.`;
  } else {
    const c = b.counts;
    s = `${left ? 'Will import' : 'Found'} ${pl(c.obj, 'objective')}, ${pl(c.feat, 'feature')}, ${pl(c.task, 'task')}${c.ms ? ', ' + pl(c.ms, 'milestone') : ''}${c.ext ? ', ' + pl(c.ext, 'external item') : ''}, ${pl(b.nl, 'link')} and ${pl(b.rels.length, 'release')}.`;
  }
  if (left) s += ` ${pl(left, 'row')} not selected${b.cut ? `; ${pl(b.cut, 'link')} to or from them will be skipped` : ''}.`;
  return s;
}
/** How large a plan the import may make (#655). Measured in Chromium: a plan of 40,000 items opens (slowly), one of
 * 50,000 does not open at all; from about 10,000 a plan takes long enough to open that it is said before Import. */
export const MAX_PLAN = 40000, SLOW_PLAN = 10000;
/** What the dialog says about making a plan of n items, before it tries: stop when it must not go ahead. null for a
 * plan of ordinary size. */
export function impSize(n: number): { stop: boolean; say: string } | null {
  const num = (v: number) => v.toLocaleString('en'), how = 'uncheck rows you do not need (Hide done, a type, or Find and then Unselect shown)';
  if (n > MAX_PLAN) return { stop: true, say: `This would make a plan of ${num(n)} items, and a plan cannot open with more than ${num(MAX_PLAN)}. To import, ${how} until fewer are selected.` };
  if (n > SLOW_PLAN) return { stop: false, say: `This will make a plan of ${num(n)} items. A plan that large is slow to open and to work in. To bring in less, ${how}.` };
  return null;
}
/** The preview's notes: what changed shape or was skipped, and why. x: into a plan, impDry()'s result, for the links
 * that would make a loop with the plan's own, the entries that name an item of the plan and the keys the plan has on
 * another kind of item. */
export function impNotes(b: Built, x: Pick<Applied, 'loops' | 'noLoop' | 'found' | 'clash' | 'amb' | 'skip' | 'relOff'> | null = null) {
  const nt: string[] = [], loops = [...new Set([...b.loops.filter(l => !x?.noLoop.includes(l)), ...x?.loops ?? []])], lp = loops.length, miss = b.miss - (x?.found ?? 0), few = (ks: string[]) => ks.slice(0, 5).join(', ') + (ks.length > 5 ? ` and ${ks.length - 5} more` : '');
  const dn = b.dup.length, cl = x ? b.items.filter(i => x.clash.has(i.id)).map(i => i.key) : [], cn = cl.length;
  if (dn) nt.push(`${pl(dn, 'row')} ${dn === 1 ? 'repeats' : 'repeat'} a ticket key from a row above ${dn === 1 ? 'it' : 'them'} (${few([...new Set(b.dup.map(d => d[1]))])}) and will be skipped: a ticket key is one item. If that column is not a ticket key, set Ticket key to "Not in file".`);
  if (cn) nt.push(`${pl(cn, 'row')} ${cn === 1 ? 'has' : 'have'} a ticket key that another kind of item in this plan already uses (${few(cl)}); ${cn === 1 ? 'it' : 'they'} will be added as ${cn === 1 ? 'a new item' : 'new items'}. Uncheck ${cn === 1 ? 'it' : 'them'} to leave ${cn === 1 ? 'it' : 'them'} out.`);
  const rows = (s: ReadonlySet<string>) => b.items.filter(i => s.has(i.id) && !i.auto && !i.ctx), am = x ? rows(x.skip).filter(i => x.amb.has(i.id)) : [], an = am.length, un = x ? rows(x.skip).length - an : 0;
  if (an) nt.push(`${pl(an, 'row')} could be more than one item in this plan (${few([...new Set(am.map(i => i.name))])}) and will be skipped${un ? `, with ${pl(un, 'row')} under ${an === 1 ? 'it' : 'them'}` : ''}: nothing is changed or added for ${an + un === 1 ? 'it' : 'them'}. To import ${an + un === 1 ? 'it' : 'them'}, give the items different names, or each the same ticket key in the plan and in the file.`);
  if (x?.relOff.length) nt.push(`${pl(x.relOff.length, 'release')} ${x.relOff.length === 1 ? 'differs' : 'differ'} from the plan (${few(x.relOff)}). An import doesn't change releases: change ${x.relOff.length === 1 ? 'it' : 'them'} in the plan.`);
  if (b.sub) nt.push(`${pl(b.sub, 'sub-task')} became ${b.sub === 1 ? 'a task' : 'tasks'} in the parent's feature: plans have three levels.`);
  if (miss) nt.push(`${miss} dependency ${miss === 1 ? 'entry names' : 'entries name'} no item in the file${x ? ' or in this plan' : ''} and will be skipped.`);
  if (lp) nt.push(`${pl(lp, 'link')} would make a loop and will be skipped: ${few(loops)}.`);
  if (b.multiRel) nt.push(`${pl(b.multiRel, 'issue')} with more than one Fix Version will go in the first one: an item has one release.`);
  if (b.unread) nt.push(`${pl(b.unread, 'date')} could not be read for sure and will be left empty. Dates read best as 2027-03-31.`);
  const ln = b.lags.length;
  if (ln) nt.push(`${pl(ln, 'lag')} will be left out (${few(b.lags)}): the ${ln === 1 ? 'link comes' : 'links come'} in without ${ln === 1 ? 'it' : 'them'}, since a plan counts lag in steps, not in days.`);
  for (const f of b.cfBad) { const n = f.vals.length, a = n === 1 ? 'is' : 'are'; nt.push(`${pl(n, `"${f.name}" value`)} ${f.num ? (n === 1 ? 'is not a number' : 'are not numbers') : `${a} not among that field's choices`} and will be left out: ${few([...new Set(f.vals)])}.`) }
  if (b.endFirst) nt.push(`${pl(b.endFirst, 'item')} ${b.endFirst === 1 ? 'has an end before its start' : 'have an end before their start'}; the start will be left empty.`);
  if (b.skip.length) nt.push(`Not imported, no matching plan field: ${b.skip.slice(0, 8).join(', ')}${b.skip.length > 8 ? ` and ${b.skip.length - 8} more` : ''}.`);
  return nt;
}
