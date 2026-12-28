// A Grid cell's value as text, and writing one (#565): every edit of a cell, typed, picked, pasted or filled down, goes
// through cellWrite(), which says why a value can't go in or how it does. The edits are the item editor's own. toText() and
// fromText() are the clipboard's words for it: names instead of ids, so a block pastes into a spreadsheet and back.
import { today } from '../../../shared/dates';
import { FOLLOWED_KEYS } from '../../../shared/xref';
import { compute, downOf, linkBase, prioPut, prioWhy, wouldLoop } from './compute';
import { checkTxt, clampLag, KIND, lagTxt, link, okd, spWhy, stampStatus, unspace, XS, XSL } from './core';
import { dateWhy, readDate } from './dateText';
import { CF, cfOfKey, cfParse, cfWhy, setCustom } from './fields';
import { cellMode, whyNone } from './gridEdit';
import { GRP_ORDER, grpOrderOk, isGrp, setGrpDate } from './grpDates';
import { parentNow, parentsOf, setParent, stepPin, stepPins } from './items';
import { dayFirst, pdate, unguard } from './import';
import { guard } from './export';
import { parseLabels } from './labels';
import { readOwner, type OutPerson } from './ownerout';
import { statuses, stOf, type PStatus } from './statuses';
import { itemDateWhy, type DateKey } from './taskDates';
import { hrsWhy, isTime, parseHrs } from './time';
import type { Computed, Item, Link, LinkType, Plan } from './types';

export const DATES: Record<string, true> = { startBy: true, due: true, startedOn: true, doneOn: true };
// Reads and writes an item's text fields by column id.
export const fld = (it: Item) => it as Item & Record<string, string>;
const findRef = (C: Computed, tok: string) => { const t = tok.toLowerCase(); return C.refC.get(t) || C.refK.get(t) || null };
// The shown ID, unless typing it back would not find this item (duplicate key, or a key that reads as an outline number).
const refTxt = (C: Computed, id: string) => findRef(C, C.lbl[id]!) === C.map[id] ? C.lbl[id] : C.code[id];
export const depsText = (C: Computed, it: Item) => C.own(it).map(l => `${refTxt(C, l.id)} ${l.type}${lagTxt(l).replace('−', '-')}${l.st === 'blocked' ? ' (blocked)' : ''}`).join(', ');
/** A cell's text for editing. Priority is the task's rank, blank when it has none. */
export const cellVal = (C: Computed, L: readonly PStatus[], it: Item, k: string) => k === 'status' && it.type === 'task' ? stOf(L, it).id : k === 'deps' ? depsText(C, it) : k === 'kind' ? it.type : k === 'parent' ? parentNow(it) : k === 'key' ? (it.type === 'ext' ? it.ref : it.key) || '' : k === 'prio' ? String(C.rank[it.id] || '') : k === 'step' ? String(C.step[it.id] ?? '') : k === 'sp' ? (it.sp === undefined ? '' : String(it.sp)) : k === 'labels' ? (it.labels ?? []).join(', ') : k === 'check' ? checkTxt(it) : isTime(k) ? String(it[k] ?? '') : k.startsWith(CF) ? String(it.custom?.[k.slice(CF.length)] ?? '') : fld(it)[k] || '';
function parseDeps(C: Computed, it: Item, text: string, loops: boolean) {
  const out: Link[] = [], errs: string[] = [], base = linkBase(C, it), bad = new Set(loops ? [...base, ...downOf(C, base)] : []);
  // "REF [type][±lag] [(blocked)]". Try the longest reference first, so a key like UDM-1031 isn't read as UDM with a lag of -1031.
  const tail = /^(?:\s*\b(FS|SS|FF|SF)\b)?\s*(?:([+\-−])\s*(\d+)\s*[a-z]*)?\s*(\(?\s*blocked\s*\)?)?$/i;
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    const s = raw.trim(); if (!s) continue;
    let ref: Item | null = null, m: RegExpMatchArray | null = null;
    for (let i = s.length; i > 0 && !ref; i--) { m = s.slice(i).match(tail); if (m) ref = findRef(C, s.slice(0, i).trim()) }
    if (!ref || !m) { errs.push(s); continue }
    if (bad.has(ref.id)) { errs.push(s + ' (would loop)'); continue }
    if (!C.isN(ref.id)) { errs.push(s + ' (link its tasks, not the ' + (ref.type === 'feat' ? 'feature' : ref.type) + ')'); continue }
    if (out.some(l => l.id === ref.id)) continue;
    const old = it.deps.find(l => l.id === ref.id), lag = m[3] ? (m[2] === '+' ? 1 : -1) * +m[3] : 0;
    // A link already there keeps its note and where its line was nudged on the map.
    const l = link(ref.id, (m[1] || old?.type || 'FS').toUpperCase() as LinkType, clampLag(lag), m[4] ? 'blocked' : 'auto', old?.note || ''); if (old?.nudge) l.nudge = old.nudge; out.push(l);
  }
  return { out, errs };
}
/** Sets an item's owner by name, with the person's id when the name is one of `ps` (the people the user may see);
 * `was` is the one linked before the typing, who keeps the link when several share the name. */
export function putOwner(o: Item, v: string, ps: People, was = o.ownerId) {
  const r = readOwner(v, ps ?? [], was);
  o.owner = r.owner;
  if (r.id !== undefined) o.ownerId = r.id; else delete o.ownerId;
}

/** The links typed or pasted text names, or why it names none. loops: refuses one that would make a loop now. */
function depsOf(C: Computed, it: Item, v: string, loops = false): { no: string } | { links: Link[] } {
  const { out, errs } = parseDeps(C, it, v, loops);
  return errs.length ? { no: `Could not use: ${errs.join(', ')}. Use codes like 1.2.2, ticket keys or X3, with an optional type such as SS+1` } : { links: out };
}
/** A task status as a milestone's or external's own. */
export const asKind = (it: Item, v: string) => it.type === 'ms' ? (v === 'done' ? 'done' : 'todo') : it.type === 'ext' ? ({ todo: 'pending', doing: 'committed', done: 'delivered', blocked: 'blocked' } as Record<string, string>)[v]! : v;

export type People = readonly OutPerson[] | undefined;
/** A message without its full stop, to go in one of several. */
const bare = (s: string) => s.replace(/\.$/, '');
/** What writing v (an editor's value: ids, not names) into cell k of an item does: the edit, run inside mutate(), or why
 * not; null when the cell already holds it. */
export function cellWrite(S: Plan, C: Computed, it: Item, k: string, v: string, people?: People): { no: string } | { run: (S: Plan, C: Computed) => void } | null {
  const none = whyNone(it.type, k), mode = cellMode(it.type, k);
  if (v === cellVal(C, statuses(S), it, k)) return null;
  if (none) return v ? { no: none } : null;
  if (it.xref && (k === 'step' || FOLLOWED_KEYS.includes(k))) return { no: 'It follows an item in another plan, which sets this' };
  if (mode !== 'edit') return { no: 'It\'s worked out from other items' };
  const f = cfOfKey(S, k);
  if (k.startsWith(CF)) {
    if (!f) return { no: 'The plan no longer has this field' };
    const x = cfParse(f, v);
    return x === null ? { no: bare(cfWhy(f)) } : { run: () => setCustom(it, f.id, x) };
  }
  if (DATES[k]) {
    const d = okd(v); if (v && !d) return { no: dateWhy(v) };
    const no = isGrp(it) ? (grpOrderOk(k === 'startBy' ? d : it.startBy, k === 'due' ? d : it.due) ? '' : GRP_ORDER) : itemDateWhy(it, k as DateKey, d, today());
    return no ? { no: bare(no) } : { run: () => { if (isGrp(it) && (k === 'startBy' || k === 'due')) setGrpDate(it, k, d); else fld(it)[k] = d } };
  }
  if (isTime(k)) {
    const n = parseHrs(v);
    return n === null ? { no: bare(hrsWhy(k, v)) } : { run: () => { if (n === '') delete it[k]; else it[k] = n } };
  }
  switch (k) {
    case 'sp': { const t = v.trim(), n = Number(t), no = spWhy(t); return no ? { no: bare(no) } : { run: () => { if (t) it.sp = n; else delete it.sp } } }
    case 'step': {
      const t = v.trim(); if (t && !/^\d+$/.test(t)) return { no: 'Step is a whole number, or blank for auto' };
      return { run: S => { const C = compute(S), p = t ? stepPin(C, it.id, Math.min(+t, C.N + 1)).pin : null; if (it.type === 'task') it.earliest = p; else it.gate = p } };
    }
    case 'prio': { const t = v.trim(), no = prioWhy(t); return no ? { no: bare(no) } : { run: S => prioPut(S, compute(S), it.id, t ? +t - 1 : null) } }
    case 'deps': {
      const r = depsOf(C, it, v, true); return 'no' in r ? r : { run: (_, C) => { it.deps = [...r.links, ...it.deps.filter(l => !C.isN(l.id))] } };
    }
    case 'parent': return parentsOf(C, it.type).some(p => p.id === v) ? { run: S => setParent(S, compute(S), it.id, v) } : { no: `${KIND[it.type]}s don't go there`.replace('dependencys', 'dependencies') };
    // A type change can drop things, so it only happens from its own list, which asks first.
    case 'kind': return { no: 'Change Type from its own list, which says what goes' };
    case 'status': return { run: S => stampStatus(it, v, statuses(S)) };
    case 'key': return { run: () => { if (it.type === 'ext') it.ref = unspace(v); else it.key = unspace(v) } };
    case 'labels': return { run: () => { const ls = parseLabels(v); if (ls.length) it.labels = ls; else delete it.labels } };
    case 'pi': case 'sprint': return { run: () => { const x = v.trim().slice(0, 120); if (x) it[k] = x; else delete it[k] } };
    // Typed owner text matches people by name (#200), as in the item editor: a person's name links the task to them.
    case 'owner': return { run: () => putOwner(it, unspace(v), people) };
    case 'rel': return { run: () => { it.rel = v === '-' && it.type !== 'task' ? '' : v } };
    default: return { run: () => { fld(it)[k] = k === 'notes' ? v : unspace(v) } };
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The cell for the clipboard: what its editor holds, with names for a status, type, parent or release. */
export function toText(S: Plan, C: Computed, it: Item, k: string): string {
  if (cellMode(it.type, k) === 'none') return '';
  const v = cellVal(C, statuses(S), it, k);
  if (k === 'kind') return KIND[it.type];
  if (k === 'status') return isGrp(it) ? '' : it.type === 'task' ? stOf(statuses(S), it).name : it.type === 'ms' ? (it.status === 'done' ? 'Reached' : 'Open') : XSL[it.status]!;
  if (k === 'parent') return parentsOf(C, it.type).find(p => p.id === v)?.name ?? '';
  if (k === 'rel') return v === '-' ? 'No release' : S.releases.find(r => r.id === v)?.name ?? '';
  return isTime(k) && it.type !== 'task' ? '' : v;
}
/** Clipboard text as the value cellWrite() takes, or why there's none. */
export function fromText(S: Plan, C: Computed, it: Item, k: string, t: string): { v: string } | { no: string } {
  const x = t.trim(), f = cfOfKey(S, k);
  if (x === toText(S, C, it, k).trim()) return { v: cellVal(C, statuses(S), it, k) };
  if (cellMode(it.type, k) !== 'edit') return { v: x };
  if (f?.type === 'date' || DATES[k]) { const d = readDate(x, false); return d === null ? { no: dateWhy(x) } : { v: d } }
  if (f?.type === 'select') return { v: f.options?.find(o => same(o, x)) ?? x };
  if (k === 'status') {
    const own = it.type === 'ext' ? XS.find(([, l]) => same(l, x))?.[0] : it.type === 'ms' ? (same(x, 'Reached') ? 'done' : same(x, 'Open') ? 'todo' : undefined) : undefined;
    const st = statuses(S).find(s => same(s.name, x)), cat = same(x, 'Reached') || same(x, XSL['delivered']!) ? 'done' : undefined;
    const v = own ?? (st ? (it.type === 'task' ? st.id : asKind(it, st.cat)) : cat && it.type === 'task' ? statuses(S).find(s => s.cat === cat)?.id : undefined);
    return v === undefined ? { no: x ? `There's no status "${x}"` : 'A status can\'t be blank' } : { v };
  }
  if (k === 'rel') { if (!x || same(x, 'Same as feature')) return { v: '' }; if (same(x, 'No release') || same(x, 'None')) return { v: '-' }; const r = S.releases.find(r => same(r.name, x)); return r ? { v: r.id } : { no: `The plan has no release "${x}"` } }
  if (k === 'parent') {
    const ps = parentsOf(C, it.type), n = findRef(C, x), p = !x ? undefined : ps.find(p => same(p.name, x)) ?? ps.find(p => p.id === n?.id) ?? ps.find(p => same(C.map[p.id]?.name ?? '', x));
    return p ? { v: p.id } : { no: x ? `It can't go in "${x}"` : 'A parent can\'t be blank' };
  }
  return { v: k === 'notes' || f?.type === 'text' ? t : x };
}

/** Cells as a spreadsheet's clipboard has them: tabs between, a line each, and quotes around a cell with either in it. One a
 * spreadsheet would run as a formula is guarded as in the CSV download. */
export const blockText = (rows: readonly (readonly string[])[]) => rows.map(r => r.map(guard).map(c => /[\t\n\r"]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c).join('\t')).join('\n');
export function parseBlock(text: string): string[][] {
  const out: string[][] = [[]], s = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y; let c = '', i = 0;
  const cell = () => { out.at(-1)!.push(unguard(c)); c = '' };
  while (i < s.length) {
    // A quote opens a quoted cell only at the cell's start, and only if it closes; otherwise it's text.
    if (s[i] === '"' && !c) {
      quoted.lastIndex = i; const m = quoted.exec(s);
      if (m) { c = m[1]!.replaceAll('""', '"'); i += m[0].length; if (i >= s.length) break; if (s[i] === '\t') cell(); else { cell(); out.push([]) } i++; continue }
    }
    if (s[i] === '\t') cell(); else if (s[i] === '\n') { cell(); out.push([]) } else c += s[i];
    i++;
  }
  cell(); return out;
}

/** A cell to write: text, as pasted, or v, an editor's value. */
export type Put = { id: string; k: string } & ({ t: string } | { v: string });
export interface No { id: string; k: string; why: string }
/** What a block of cells does to the plan: S, the plan with them in it (null when they change nothing); done, how many cells
 * hold their value now; no, the others and why; notes, what else to say. */
export interface Block { S: Plan | null; done: number; no: No[]; notes: string[] }

const SIMPLE = (k: string) => !['parent', 'deps', 'prio', 'step'].includes(k);
const isDate = (S: Plan, k: string) => !!DATES[k] || cfOfKey(S, k)?.type === 'date';
const NUMS = /^(\d{1,2})([/-])(\d{1,2})\2(\d{2}|\d{4})$/;
/**
 * Works out a pasted, filled or cleared block on a copy of the plan, which then goes in as it is: so what was checked is what
 * is saved. Every text is first read against the plan as it stands, a code such as 1.1.4 to the item it names now; only then
 * does anything move. The checks are on the result: a date against the dates beside it, a link against every other link.
 */
export function planBlock(S0: Plan, cells: readonly Put[], people: People): Block {
  const src = JSON.stringify(S0); let S = JSON.parse(src) as Plan, C = compute(S);
  const no: No[] = [], notes: string[] = [], todo: { id: string; k: string; v: string; links?: Link[] }[] = []; let done = 0;
  // A pasted column of dates is read one way: day first when one of them can only be that, else month first.
  const day = new Map<string, boolean>(); let unsure = '';
  for (const k of new Set(cells.map(c => c.k))) if (isDate(S, k)) {
    const ts = cells.flatMap(c => c.k === k && 't' in c ? [c.t.trim()] : []), df = dayFirst(ts), ns = ts.flatMap(t => { const m = NUMS.exec(t); return m ? [[t, +m[1]!, +m[3]!] as const] : [] });
    day.set(k, df); if (!df && !ns.some(([, , b]) => b > 12)) unsure ||= ns.find(([, a, b]) => a !== b)?.[0] ?? '';
  }
  for (const c of cells) {
    const it = C.map[c.id], refuse = (why: string) => { no.push({ id: c.id, k: c.k, why: bare(why) }) };
    if (!it) { refuse('Its row is gone'); continue }
    let v: string;
    if ('v' in c) v = c.v;
    else {
      let t = c.t; const x = t.trim();
      if (day.has(c.k) && NUMS.test(x)) { t = pdate(x, day.get(c.k)); if (!t) { refuse(`"${x}" isn't a date${day.get(c.k) ? ' written day first, as others in its column are' : ''}`); continue } }
      if (c.k === 'name' && !x) { refuse('A name can\'t be blank'); continue }
      if (c.k === 'kind' && !x) { refuse('A type can\'t be blank'); continue }
      const r = fromText(S, C, it, c.k, t); if ('no' in r) { refuse(r.no); continue }
      v = r.v;
    }
    const w = c.k === 'deps' && v !== depsText(C, it) && cellMode(it.type, 'deps') === 'edit' ? depsOf(C, it, v) : cellWrite(S, C, it, c.k, v, people);
    // One with no place for the value, or worked out, that has it already isn't a cell the block wrote.
    if (!w && cellMode(it.type, c.k) !== 'edit') continue;
    if (!w && !DATES[c.k]) done++;
    // Another cell of the block may make room for a date, so its refusal waits for the result.
    else if (w && 'no' in w && !(DATES[c.k] && okd(v))) refuse(w.no);
    else todo.push({ id: c.id, k: c.k, v, ...(w && 'links' in w ? { links: w.links } : {}) });
  }
  if (unsure) notes.push(`${unsure} was read month first, as was the rest of its column.`);

  // Values of an item's own: a status first, since the actual dates depend on it, then again while any goes in.
  let left = todo.filter(c => SIMPLE(c.k)).sort((a, b) => +(b.k === 'status') - +(a.k === 'status')); const own: typeof todo = [];
  for (;;) {
    let went = false; const last: No[] = [], next: typeof todo = [];
    for (const c of left) {
      const w = cellWrite(S, C, C.map[c.id]!, c.k, c.v, people);
      if (w && 'no' in w) { last.push({ id: c.id, k: c.k, why: w.no }); next.push(c); continue }
      w?.run(S, C); own.push(c); went = true;
    }
    left = next; if (!went || !left.length) { no.push(...last); break }
  }

  // Moves and links together, checked for loops on the outcome: a link refused keeps the old ones, so the rest are tried again.
  let moves = todo.filter(c => c.k === 'parent'), deps = todo.filter(c => c.k === 'deps');
  if (moves.length || deps.length) {
    const base = JSON.stringify(S), loops = (C: Computed, f: Item) => f.deps.some(l => C.isN(l.id) && wouldLoop(C, NONE, f, l.id));
    for (;;) {
      S = JSON.parse(base) as Plan; C = compute(S); const was = new Set(S.items.filter(f => f.type === 'feat' && loops(C, f)).map(f => f.id));
      for (const m of moves) setParent(S, C.isP(m.id) ? compute(S) : C, m.id, m.v);
      for (const d of deps) { const it = S.items.find(i => i.id === d.id)!; it.deps = it.deps.filter(l => !C.isN(l.id)) }
      C = compute(S); const bad = new Set<object>();
      for (const f of new Set(moves.map(m => C.map[m.v]!))) if (f?.type === 'feat' && !was.has(f.id) && loops(C, f)) {
        // Only the moves that bring the loop in: what waits on the one moved is what f waits on. Else all of f's.
        const its = moves.filter(m => m.v === f.id), own = its.filter(m => f.deps.some(l => C.isN(l.id) && wouldLoop(C, NONE, C.map[m.id]!, l.id)));
        for (const m of own.length ? own : its) bad.add(m);
      }
      const added = new Map<string, string[]>();
      for (const d of deps) {
        const it = C.map[d.id]!;
        if (d.links!.some(l => wouldLoop(C, added, it, l.id))) { bad.add(d); continue }
        for (const l of d.links!) added.set(l.id, [...added.get(l.id) ?? [], ...linkBase(C, it)]);
      }
      if (!bad.size) { for (const d of deps) { const it = C.map[d.id]!; it.deps = [...d.links!, ...it.deps] } break }
      for (const c of [...moves, ...deps]) if (bad.has(c)) no.push({ id: c.id, k: c.k, why: 'It would make a loop of items waiting on each other' });
      moves = moves.filter(c => !bad.has(c)); deps = deps.filter(c => !bad.has(c));
    }
    C = compute(S);
  }

  const prio = todo.filter(c => c.k === 'prio');
  if (prio.length) {
    const ids = new Set(prio.map(c => c.id)), p = S.prio.filter(x => C.rank[x] && !ids.has(x));
    for (const c of prio.filter(c => c.v.trim()).sort((a, b) => +a.v - +b.v)) p.splice(Math.min(p.length, +c.v - 1), 0, c.id);
    S.prio = p;
  }
  // Steps last, lowest first: where one can go depends on the links and on the steps before it.
  const step = todo.filter(c => c.k === 'step'), pin = (id: string, p: number | null) => { const it = C.map[id]!; if (it.type === 'task') it.earliest = p; else it.gate = p }; let snap = 0;
  for (const c of step) pin(c.id, null);
  for (const n of [...new Set(step.filter(c => c.v.trim()).map(c => +c.v))].sort((a, b) => a - b)) {
    C = compute(S); const to = stepPins(S, C, step.filter(c => c.v.trim() && +c.v === n).map(c => c.id), Math.min(n, C.N + 1));
    for (const [id, p] of to) { pin(id, p.pin); if (p.snap) snap++ }
  }
  if (snap) notes.push(`${snap} ${snap === 1 ? 'is' : 'are'} on the earliest step ${snap === 1 ? 'its' : 'their'} links allow.`);

  done += own.length + moves.length + deps.length + prio.length + step.length;
  return { S: JSON.stringify(S) === src ? null : S, done, no, notes };
}
const NONE: ReadonlyMap<string, readonly string[]> = new Map();
/** Puts planBlock()'s plan into the open one, inside mutate(): the same item objects, with the new values. */
export function putPlan(S: Plan, C: Computed, to: Plan) {
  S.items = to.items.map(n => { const o = C.map[n.id] as unknown as Record<string, unknown>; for (const k of Object.keys(o)) if (!(k in n)) delete o[k]; return Object.assign(C.map[n.id]!, n) });
  S.prio = to.prio; S.msCollapsed = to.msCollapsed; S.extCollapsed = to.extCollapsed;
}
