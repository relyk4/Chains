// A Grid cell's value as text, and writing one (#565): every edit of a cell, typed, picked, pasted or filled down, goes
// through cellWrite(), which says why a value can't go in or how it does. The edits are the item editor's own. toText() and
// fromText() are the clipboard's words for it: names instead of ids, so a block pastes into a spreadsheet and back.
import { today } from '../../../shared/dates';
import { MAX_SP } from '../../../shared/plan';
import { FOLLOWED_KEYS } from '../../../shared/xref';
import { compute, downOf, linkBase, prioPut, prioWhy } from './compute';
import { checkTxt, clampLag, KIND, lagTxt, link, okd, okSp, stampStatus, unspace, XS, XSL } from './core';
import { dateWhy, readDate } from './dateText';
import { CF, cfOfKey, cfParse, setCustom } from './fields';
import { cellMode, whyNone } from './gridEdit';
import { GRP_ORDER, grpOrderOk, isGrp, setGrpDate } from './grpDates';
import { parentNow, parentsOf, setParent, stepPin } from './items';
import { parseLabels } from './labels';
import { statuses, stOf, type PStatus } from './statuses';
import { itemDateWhy, type DateKey } from './taskDates';
import { isTime, MAX_HRS, parseHrs, TIME_LBL } from './time';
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
function parseDeps(C: Computed, it: Item, text: string) {
  const out: Link[] = [], errs: string[] = [], base = linkBase(C, it), bad = new Set([...base, ...downOf(C, base)]);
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
/** Sets an item's owner by name, with the person's id when the name is one of `ps` (the people the user may see). */
export function putOwner(o: Item, v: string, ps: readonly { id: number; name: string }[] | undefined) {
  o.owner = v;
  const p = ps?.find(x => x.name === v.trim());
  if (p) o.ownerId = p.id; else delete o.ownerId;
}

/** A task status as a milestone's or external's own. */
export const asKind = (it: Item, v: string) => it.type === 'ms' ? (v === 'done' ? 'done' : 'todo') : it.type === 'ext' ? ({ todo: 'pending', doing: 'committed', done: 'delivered', blocked: 'blocked' } as Record<string, string>)[v]! : v;

export type People = readonly { id: number; name: string }[] | undefined;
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
    return x === null ? { no: f.type === 'number' ? `${f.name} takes a number` : f.type === 'date' ? `${f.name} takes a date` : `${f.name} is one of: ${(f.options ?? []).join(', ') || 'no choices yet'}` } : { run: () => setCustom(it, f.id, x) };
  }
  if (DATES[k]) {
    const d = okd(v); if (v && !d) return { no: dateWhy(v) };
    const no = isGrp(it) ? (grpOrderOk(k === 'startBy' ? d : it.startBy, k === 'due' ? d : it.due) ? '' : GRP_ORDER) : itemDateWhy(it, k as DateKey, d, today());
    return no ? { no: no.replace(/\.$/, '') } : { run: () => { if (isGrp(it) && (k === 'startBy' || k === 'due')) setGrpDate(it, k, d); else fld(it)[k] = d } };
  }
  if (isTime(k)) {
    const n = parseHrs(v);
    return n === null ? { no: `${TIME_LBL[k]} is a number of hours from 0 to ${MAX_HRS}, or blank for none` } : { run: () => { if (n === '') delete it[k]; else it[k] = n } };
  }
  switch (k) {
    case 'sp': { const t = v.trim(), n = Number(t); return t && !okSp(n) ? { no: `Story points are a number from 0 to ${MAX_SP}, in halves (such as 0.5 or 3), or blank for none` } : { run: () => { if (t) it.sp = n; else delete it.sp } } }
    case 'step': {
      const t = v.trim(); if (t && !/^\d+$/.test(t)) return { no: 'Step is a whole number, or blank for auto' };
      return { run: S => { const C = compute(S), p = t ? stepPin(C, it.id, Math.min(+t, C.N + 1)).pin : null; if (it.type === 'task') it.earliest = p; else it.gate = p } };
    }
    case 'prio': { const t = v.trim(), no = prioWhy(t); return no ? { no: no.replace(/\.$/, '') } : { run: S => prioPut(S, compute(S), it.id, t ? +t - 1 : null) } }
    case 'deps': {
      const { out, errs } = parseDeps(C, it, v);
      return errs.length ? { no: `Could not use: ${errs.join(', ')}. Use codes like 1.2.2, ticket keys or X3, with an optional type such as SS+1` } : { run: (_, C) => { it.deps = [...out, ...it.deps.filter(l => !C.isN(l.id))] } };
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
  if (same(x, toText(S, C, it, k))) return { v: cellVal(C, statuses(S), it, k) };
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
    const ps = parentsOf(C, it.type), n = findRef(C, x), p = ps.find(p => same(p.name, x)) ?? ps.find(p => p.id === n?.id) ?? ps.find(p => same(C.map[p.id]?.name ?? '', x));
    return p ? { v: p.id } : { no: x ? `It can't go in "${x}"` : 'A parent can\'t be blank' };
  }
  return { v: k === 'notes' || f?.type === 'text' ? t : x };
}

/** Cells as a spreadsheet's clipboard has them: tabs between, a line each, and quotes around a cell with either in it. */
export const blockText = (rows: readonly (readonly string[])[]) => rows.map(r => r.map(c => /[\t\n\r"]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c).join('\t')).join('\n');
export function parseBlock(text: string): string[][] {
  const out: string[][] = [[]], s = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''); let c = '', i = 0;
  const cell = () => { out.at(-1)!.push(c); c = '' };
  while (i < s.length) {
    // A quote opens a quoted cell only at the cell's start, and only if it closes; otherwise it's text.
    if (s[i] === '"' && !c) {
      const m = /^"((?:[^"]|"")*)"(?=\t|\n|$)/.exec(s.slice(i));
      if (m) { c = m[1]!.replaceAll('""', '"'); i += m[0].length; if (i >= s.length) break; if (s[i] === '\t') cell(); else { cell(); out.push([]) } i++; continue }
    }
    if (s[i] === '\t') cell(); else if (s[i] === '\n') { cell(); out.push([]) } else c += s[i];
    i++;
  }
  cell(); return out;
}

export interface Put { id: string; k: string; t: string }
/** Pasted or filled cells tried on a copy of the plan, over and over while any goes in, since one can need another first
 * (a task Done before its actual end, a target end before its start). ok: the ones that go in, in an order that works, with the
 * values to write; no: the others, and why. */
export function tryCells(S0: Plan, cells: readonly Put[], people: People): { ok: { id: string; k: string; v: string }[]; no: { id: string; k: string; why: string }[] } {
  const S = JSON.parse(JSON.stringify(S0)) as Plan, ok: { id: string; k: string; v: string }[] = []; let C = compute(S), left = [...cells], no: { id: string; k: string; why: string }[] = [];
  for (let went = true; went && left.length;) {
    went = false; no = []; const next: Put[] = [];
    for (const c of left) {
      const it = C.map[c.id]; if (!it) continue;
      const v = fromText(S, C, it, c.k, c.t), w = 'no' in v ? v : cellWrite(S, C, it, c.k, v.v, people);
      if (!w) continue;
      if ('no' in w) { no.push({ id: c.id, k: c.k, why: w.no }); next.push(c); continue }
      w.run(S, C); ok.push({ id: c.id, k: c.k, v: (v as { v: string }).v }); went = true;
      if (c.k === 'deps' || c.k === 'parent' || c.k === 'step' || c.k === 'prio') C = compute(S);
    }
    left = next;
  }
  return { ok, no };
}
