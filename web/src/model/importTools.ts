// Column presets for other tools' standard CSV exports (#391): Azure DevOps, Trello, Asana, Monday and Shortcut. A file
// is recognised by its headers; each field the tool's export carries is read into one added column ("Status (Trello)")
// that the field maps to, so the import's own rules (levels, links, statuses, labels) then apply as for any file. Pure:
// the file importer only, nothing over the network.
import { guessMap, IFIELDS, pdate, type ImportSrc, type Rows } from './import';
import { fromOwnCsv, isOwnCsv, ownLost } from './importOwn';

type Get = (header: string) => string;
interface Tool { id: string; name: string; sig: string[]; say: string; fields: Record<string, (g: Get) => string> }

/** "a; b", "a, b" to the import's comma-separated list. */
const list = (v: string, sep: RegExp) => v.split(sep).map(x => x.trim()).filter(Boolean).join(', ');
/** An Azure DevOps iteration path's pieces under the project ("Fabrikam\\PI 27.1\\Sprint 3" is PI 27.1, Sprint 3). The
 * project alone is what Azure writes for an item in no iteration, so it gives none (#660). */
const iters = (v: string) => v.split('\\').map(x => x.trim()).filter(Boolean).slice(1);
/** An iteration named as a PI ("PI 27.1", "Program Increment 3") is the item's PI, not its sprint. */
const isPi = (s: string) => /^(pi|program increment)\b/i.test(s);

/** Trello's label colours, as its export appends them ("Urgent (red)"); other brackets are part of the name. */
const TRELLO_COLOR = /\s*\((?:green|yellow|orange|red|purple|blue|sky|lime|pink|black)(?:_dark|_light)?\)(?=\s*(?:,|$))/gi;

const TOOLS: Tool[] = [
  { id: 'ado', name: 'Azure DevOps', sig: ['work item type', 'title', 'state'],
    say: 'an Epic becomes an objective, a Feature a feature and other work items tasks, placed by Parent.',
    fields: {
      key: g => g('id'), name: g => g('title'), parent: g => g('parent'), owner: g => g('assigned to').replace(/\s*<[^<>]*>$/, ''),
      // Azure's Epic sits above Feature: the import's names for those levels.
      type: g => ({ epic: 'Initiative', feature: 'Epic' } as Record<string, string>)[g('work item type').toLowerCase()] ?? g('work item type'),
      status: g => g('state'), labels: g => list(g('tags'), /;/),
      sprint: g => { const l = iters(g('iteration path')).at(-1) ?? ''; return isPi(l) ? '' : l }, pi: g => iters(g('iteration path')).find(isPi) ?? '',
      // Azure's own states the import's words don't place: Removed is finished with, "Ready for…" and Deploy under way.
      cat: g => /^removed$/i.test(g('state')) ? 'Done' : /ready for|deploy/i.test(g('state')) ? 'In Progress' : '',
      startBy: g => g('start date'), due: g => g('target date') || g('due date'), doneOn: g => g('closed date'), notes: g => g('description'),
    } },
  { id: 'trello', name: 'Trello', sig: ['card id', 'card name', 'list name'],
    say: 'each card becomes a task; its list is its status and its labels come along.',
    fields: {
      key: g => g('card id'), name: g => g('card name'), notes: g => g('card description'), status: g => g('archived').toLowerCase() === 'true' ? 'Done' : g('list name'),
      // "Urgent (red), Backend (blue)": the colour is Trello's, not part of the name.
      labels: g => list(g('labels').replace(TRELLO_COLOR, ''), /,/), owner: g => list(g('members'), /,/).split(', ')[0] ?? '',
      startBy: g => g('start date'), due: g => g('due date'),
    } },
  { id: 'asana', name: 'Asana', sig: ['task id', 'name', 'section/column'],
    say: 'each task becomes a task; subtasks join their parent\'s feature, its section is its status and Blocked By its dependencies.',
    fields: {
      key: g => g('task id'), name: g => g('name'), owner: g => g('assignee'), startBy: g => g('start date'), due: g => g('due date'),
      doneOn: g => g('completed at'), status: g => g('completed at') ? 'Done' : g('section/column'), labels: g => list(g('tags'), /,/),
      notes: g => g('notes'), deps: g => list(g('blocked by (dependencies)'), /,/), parent: g => g('parent task'),
    } },
  { id: 'monday', name: 'Monday', sig: ['name', 'subitems', 'person'],
    say: 'each item becomes a task; its Status, Person, Tags and Timeline or Date come along.',
    fields: {
      name: g => g('name'), owner: g => list(g('person'), /,/).split(', ')[0] ?? '', status: g => g('status'),
      labels: g => list(g('tags'), /,/),
      // A Timeline is "2027-01-04 - 2027-01-15".
      startBy: g => pdate(g('timeline').split(/\s+-\s+/)[0]), due: g => pdate(g('timeline').split(/\s+-\s+/)[1]) || g('date'), notes: g => g('text'),
    } },
  { id: 'shortcut', name: 'Shortcut', sig: ['id', 'name', 'type', 'state', 'epic'],
    say: 'stories become tasks under their epic, which becomes a feature; the iteration is the sprint.',
    fields: {
      // Every Shortcut type (feature, bug, chore) is a task: "feature" must not read as the plan's feature.
      key: g => g('id'), name: g => g('name'), type: g => g('type') ? 'Story' : '', feature: g => g('epic'), owner: g => list(g('owners'), /,/).split(', ')[0] ?? '',
      status: g => g('is_completed').toLowerCase() === 'true' ? 'Done' : g('state'),
      labels: g => list(g('labels'), /,/), sprint: g => g('iteration'), due: g => g('due_date') || g('deadline'),
      startedOn: g => g('started_at'), doneOn: g => g('completed_at'), notes: g => g('description'),
    } },
];

/** The tool whose export this is, by its headers; null for any other file. */
export function toolOf(head: readonly string[]): Tool | null {
  const lh = head.map(h => String(h).trim().toLowerCase());
  return TOOLS.find(t => t.sig.every(s => lh.includes(s))) ?? null;
}

/** A file's rows to a header and data: a tool's header may come after a few title rows (Monday puts the board's and
 * the first group's names above it, and repeats the header under each group's name), so those are left out. */
export function fromFile(all: Rows) {
  const hi = Math.max(0, all.slice(0, 10).findIndex(r => toolOf(r.map(h => String(h).trim()))));
  const head = all[hi]!.map(h => String(h).trim()), key = head.join('\u0000').toLowerCase();
  const isHead = (r: string[] | undefined) => !!r && r.map(h => String(h).trim()).join('\u0000').toLowerCase() === key;
  const filled = (r: string[]) => r.filter(v => String(v).trim()).length;
  const body = hi || toolOf(head)?.id === 'monday' ? all.slice(hi + 1).filter((r, i, a) => !isHead(r) && !(filled(r) === 1 && isHead(a[i + 1]))) : all.slice(1);
  return fromTool(head, body);
}

/** Asana names tasks where the import reads keys: a list of names (each may hold a comma) as the Task IDs of the tasks
 * so named; a piece that names no task is left as it is, so an id still reads and anything else is counted as skipped. */
function asanaIds(v: string, byName: ReadonlyMap<string, string>) {
  const ps = v.split(',').map(x => x.trim()).filter(Boolean), out: string[] = [], at = (i: number, n: number) => byName.get(ps.slice(i, i + n).join(', ').toLowerCase());
  for (let i = 0; i < ps.length;) { let n = ps.length - i; while (n > 1 && !at(i, n)) n--; out.push(at(i, n) ?? ps[i]!); i += n }
  return out.join(', ');
}

/** A file as the import reads it: its header, rows and field map; for a tool's export the tool and what its reader
 * added (ImportSrc.from; for the app's own CSV download also links, more and rels); lost: for one of the app's own
 * downloads, what it doesn't hold (#661). */
export type FileRead = Pick<ImportSrc, 'head' | 'rows' | 'm' | 'from' | 'links' | 'more' | 'rels'> & { tool: { name: string; say: string } | null; lost?: string };

/** A tool's export with its added columns, the map that reads them and, per added column, the file's columns it was
 * read from (ImportSrc.from); the file as it is for any other. */
export function fromTool(head: string[], rows: Rows): FileRead {
  const lh = head.map(h => String(h).trim().toLowerCase()), lost = ownLost(head);
  if (isOwnCsv(lh)) return { ...fromOwnCsv(head, rows), lost };
  const t = toolOf(head);
  if (!t) return { head, rows, m: guessMap(head, rows), tool: null, ...(lost ? { lost } : {}) };
  const fs = Object.keys(t.fields);
  let out = rows.map(r => { const g: Get = h => { const i = lh.indexOf(h); return i < 0 ? '' : String(r[i] ?? '').trim() }; return [...r, ...fs.map(f => t.fields[f]!(g))] });
  // Asana names a subtask's parent and the tasks it is blocked by (#660): their Task IDs instead, so Parent and Depends
  // on find them.
  const pi = fs.indexOf('parent'), di = fs.indexOf('deps'), ki = fs.indexOf('key'), ni = fs.indexOf('name');
  if (t.id === 'asana') {
    const n = head.length, byName = new Map<string, string>(), nm = (v: string) => v.split(',').map(x => x.trim()).filter(Boolean).join(', ').toLowerCase();
    // Two tasks of one name: the first is meant.
    for (const r of out) { const k = nm(String(r[n + ni])); if (!byName.has(k)) byName.set(k, String(r[n + ki])) }
    out = out.map(r => { const x = [...r]; x[n + pi] = byName.get(nm(String(r[n + pi]))) ?? ''; x[n + di] = asanaIds(String(r[n + di]), byName); return x });
  }
  const lbl = (f: string) => (IFIELDS.find(x => x[0] === f)?.[1] ?? f).replace(/\s*\(.*\)$/, '');
  const added = fs.map(f => `${lbl(f)} (${t.name})`), h2 = [...head, ...added], m = guessMap(h2);
  // Only the added columns feed fields: the tool's own headers could be guessed for the wrong ones ("Name" for owner).
  for (const k of Object.keys(m)) m[k] = -1;
  fs.forEach((f, i) => { m[f] = head.length + i });
  // The file's columns each field reads: every header its reader asks for, asked with empty cells.
  const reads = (f: string) => { const cs = new Set<number>(); t.fields[f]!(h => { const i = lh.indexOf(h); if (i >= 0) cs.add(i); return '' }); return [...cs] };
  return { head: h2, rows: out, m, tool: { name: t.name, say: t.say }, from: new Map(fs.map((f, i) => [head.length + i, reads(f)])) };
}
