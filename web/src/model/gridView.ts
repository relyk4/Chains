// Grid views (#187): the Grid's columns, widths, sort, filters and grouping under a name. Default is today's Grid and
// is never stored. Shared views are the plan's optional `gridViews` (normViews() in norm()); private ones live in the
// browser (state/gridViews.ts). Pure: the rows a view shows are worked out here from the whole plan, so the other views
// and rowsVisible()'s callers are untouched.
import type { Computed, GridView, GVFilt, Item, ItemType, Plan, Row } from './types';
import { filtCount, ST_KEYS, TYPE_KEYS } from './gridCols';
import { dn, KIND, LBL, uStart, XSL } from './core';
import { linksText } from './textLinks';
import { cfOfKey } from './fields';
import { scoreOf } from './score';
import { hasLabel, labKey } from './labels';
import { statuses, stOf } from './statuses';
import { queryKeep } from './query';
import { groupRows, heldUp, isBlocked, lateHeld, ROOT, rowsVisible, tasksUnder, taskState } from './compute';
import { spSum } from './sp';
import { rollup, timeOf } from './time';
import { grpLate, grpRisk, grpSet, isGrp, isLate } from './grpDates';

/** Statuses with their names, in ST_KEYS order. */
export const STATUSES: [string, string][] = ST_KEYS.map(k => [k, k === 'open' ? 'Open milestone' : XSL[k] && k !== 'blocked' ? XSL[k] : LBL[k]!]);
export const TYPES_F: [ItemType, string][] = TYPE_KEYS.map(t => [t, KIND[t]]);
// Made once: localeCompare with options builds a collator on every call, which dominated sorting a large Grid.
const numColl = new Intl.Collator(undefined, { numeric: true }), coll = new Intl.Collator();

// ------------------------------------------------------------------ what an item is, for filters, sorting and groups
const isDated = (it: Item) => it.type === 'task' || it.type === 'ms' || it.type === 'ext';
const stKey = (C: Computed, it: Item) => it.type === 'task' ? taskState(C, it) : it.type === 'ms' ? (C.done(it.id) ? 'reached' : 'open') : it.type === 'ext' ? it.status : '';
/** The release an item is in: its own, or for a task its feature's; '' for none. */
const relKey = (C: Computed, it: Item) => it.type === 'task' ? (it.rel === '-' ? '' : it.rel || C.relOf[it.id] || '') : it.rel || '';
function flagKeys(C: Computed, it: Item): string[] {
  // An objective's or feature's flags come from its own Due (#557); without one it has none, as before.
  if (isGrp(it)) { const g = C.gd[it.id], o: string[] = []; if (grpLate(g)) o.push('late'); if (grpRisk(g)) o.push('risk'); return o }
  if (!isDated(it)) return [];
  const f = C.df[it.id] || {}, o: string[] = [];
  // Late as the plan summary and the query `late` count it (#591); held up by overdue work is Held up, as is held up
  // by blocked work.
  if (isLate(C, it)) o.push('late');
  if (f.rk) o.push('risk');
  // Blocked and held up as the plan summary counts them (#595); an external item says Blocked itself.
  if (isBlocked(it) || (it.type === 'ext' && it.status === 'blocked')) o.push('blocked');
  if (heldUp(C, it) || (lateHeld(C, it.id) && !isLate(C, it))) o.push('held');
  return o;
}
const dueOf = (C: Computed, it: Item) => isGrp(it) ? C.gd[it.id]?.due ?? null : isDated(it) ? C.df[it.id]?.due ?? dn(it.due) : null;

function passes(S: Plan, C: Computed, f: GVFilt, it: Item): boolean {
  if (f.type && !f.type.includes(it.type)) return false;
  if (f.status && !f.status.includes(stKey(C, it))) return false;
  if (f.owner && !f.owner.includes(it.owner.trim())) return false;
  if (f.rel && !f.rel.includes(relKey(C, it))) return false;
  if (f.pi && !f.pi.includes(it.pi || '')) return false;
  if (f.sprint && !f.sprint.includes(it.sprint || '')) return false;
  if (f.label && !hasLabel(it, new Set(f.label.map(labKey)))) return false;
  if (f.st && !(it.type === 'task' && f.st.includes(stOf(statuses(S), it).id))) return false;
  if (f.under) { let p: Item | undefined = it, hit = false; while (p && !hit) { hit = f.under.includes(p.id); p = p.parent ? C.map[p.parent] : undefined } if (!hit) return false }
  if (f.flags) { const k = flagKeys(C, it); if (!f.flags.some(x => k.includes(x))) return false }
  if (f.due) {
    // Dated kinds, and objectives and features with a Start or Due of their own (#557); undated ones stay out, as before.
    if (!(isDated(it) || isGrp(it) && grpSet(C.gd[it.id]))) return false;
    const d = dueOf(C, it), T = C.T;
    if (f.due === 'none') { if (d !== null && d !== undefined) return false }
    else if (d === null || d === undefined) return false;
    else if (f.due === 'overdue' && !(isGrp(it) ? C.gd[it.id]?.od : C.df[it.id]?.od)) return false;
    else if (f.due === 'week' && (d < T || d > uStart(T, 'week') + 6)) return false;
    else if (f.due === '2w' && (d < T || d > T + 14)) return false;
    else if (f.due === 'range' && (f.from && d < dn(f.from)! || f.to && d > dn(f.to)!)) return false;
  }
  if (f.text) { const q = f.text.toLowerCase(), k = it.type === 'ext' ? it.ref : it.key; if (![it.name, k, linksText(it.notes, S, C), C.lbl[it.id], ...Object.values(it.custom ?? {})].join('\n').toLowerCase().includes(q)) return false }
  return true;
}

/** Names in the Calendar's order, then the rest in natural order (Sprint 2 before Sprint 10). */
const calOrder = (ks: string[], cal: readonly string[]) => { const at = new Map(cal.map((n, i) => [n, i])); return ks.sort((a, b) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity) || numColl.compare(a, b)) };

type SV = string | number | null | undefined;
function sortVal(S: Plan, C: Computed, it: Item, k: string): SV {
  const f = cfOfKey(S, k);
  if (f) { const v = it.custom?.[f.id]; return v === undefined ? null : f.type === 'date' ? dn(v) : f.type === 'select' ? f.options?.indexOf(String(v)) ?? null : typeof v === 'string' ? v.toLowerCase() : v }
  switch (k) {
    case 'name': return it.name.toLowerCase();
    case 'key': return String((it.type === 'ext' ? it.ref : it.key) ?? '').toLowerCase();
    case 'parent': return it.parent ? C.lbl[it.parent] : null;
    case 'kind': return TYPES_F.findIndex(t => t[0] === it.type);
    case 'owner': return it.owner.trim().toLowerCase();
    case 'status': { const s = stKey(C, it); return s ? STATUSES.findIndex(x => x[0] === s) : null }
    case 'startBy': return it.type === 'ms' ? null : dn(it.startBy);
    case 'startedOn': return it.type === 'task' ? dn(it.startedOn) : null;
    case 'due': return isDated(it) || isGrp(it) ? dn(it.due) : null;
    case 'doneOn': return it.type === 'task' || it.type === 'ext' ? dn(it.doneOn) : null;
    case 'rel': { const r = relKey(C, it); const i = r ? S.releases.findIndex(x => x.id === r) : -1; return i < 0 ? null : i }
    case 'pi': return it.pi || null;
    case 'sprint': return it.sprint || null;
    case 'labels': return it.labels?.map(labKey).join(', ') || null;
    case 'deps': return C.own(it).length || null;
    case 'step': return it.type === 'task' || it.type === 'ms' || it.type === 'ext' ? C.step[it.id] : tasksUnder(C, it).length ? Math.min(...tasksUnder(C, it).map(t => C.step[t.id]!)) : null;
    case 'prio': return it.type === 'task' ? C.rank[it.id] || null : null;
    case 'sp': return it.type === 'task' ? it.sp : isGrp(it) ? spSum(C, it) : null;
    case 'score': return scoreOf(S, it);
    case 'check': return it.check?.length ? it.check.filter(c => c.done).length / it.check.length : null;
    case 'est': case 'logged': case 'left': return it.type === 'task' ? timeOf(it, k) : it.type === 'feat' || it.type === 'obj' ? (s => s.n ? s[k] : null)(rollup(C, it)) : null;
    case 'flags': return flagKeys(C, it).length || null;
    case 'notes': return linksText(it.notes, S, C).trim().toLowerCase();
  }
  return null;
}
const empty = (v: SV) => v === null || v === undefined || v === '';

/** A heading row over a group (owner, status, release, step, PI or sprint) with its item count. */
export interface GHead { gh: string; label: string; n: number }
export interface ViewRows { rows: (Row | GHead)[]; mode: 'tree' | 'prio' | 'flat' }

/** Every item in outline order: the top sections' milestones and externals, then the breakdown with everything expanded. */
function outline(C: Computed): Item[] {
  const out: Item[] = [...C.mss.filter(n => !n.parent && n.after === undefined), ...C.exts.filter(n => !n.parent && n.after === undefined)];
  const walk = (g: string) => { for (const n of groupRows(C, g)) { out.push(n); if (n.type === 'obj' || n.type === 'feat') walk(n.id) } };
  walk(ROOT); return out;
}

/**
 * The rows a view shows. `base` is the global status filter's set, which applies in Default only (null elsewhere);
 * `shut` the collapsed group headings. Breakdown without a sort keeps today's tree (collapsing, lanes, Add rows), with
 * the filtered items' objectives and features kept so the tree still reads; Priority ascending alone keeps today's
 * Priority rows. Any other sort, or another grouping, is a flat list.
 */
/** Whether a Grid view's filters, and base (the Filter, on Default), keep an item. */
export function viewKeeps(S: Plan, C: Computed, V: GridView, base: Set<string> | null) {
  const f = V.filt, on = filtCount(f) > 0, qk = f.q ? queryKeep(S, C, f.q) : null;
  return (it: Item) => (!base || base.has(it.id)) && (!on || passes(S, C, f, it)) && (!qk || qk(it));
}
/** Whether a Grid view lists the outline with its collapsed rows (tree), rather than sorted or grouped. */
export const viewTree = (V: GridView) => V.group === 'tree' && (!V.sort.length || V.sort.length === 1 && V.sort[0]!.k === 'prio' && V.sort[0]!.dir === 'asc');
/** `cal`: the plan team's PI and sprint names in Calendar order (state/planCal.ts); their groups come in that order, then
 * names not on the Calendar in natural order. */
export function viewRows(S: Plan, C: Computed, V: GridView, base: Set<string> | null, shut: ReadonlySet<string>, cal?: { pis: readonly string[]; sprints: readonly string[] } | null): ViewRows {
  const on = filtCount(V.filt) > 0, ok = viewKeeps(S, C, V, base);
  const prio = V.sort.length === 1 && V.sort[0]!.k === 'prio' && V.sort[0]!.dir === 'asc';
  if (viewTree(V)) {
    let keep: Set<string> | null = base;
    if (on) { keep = new Set(); for (const it of S.items) if (ok(it)) for (let p: Item | undefined = it; p && !keep.has(p.id); p = p.parent ? C.map[p.parent] : undefined) keep.add(p.id) }
    return { rows: rowsVisible(S, C, { prio, keep }), mode: prio ? 'prio' : 'tree' };
  }
  const all = outline(C).filter(ok);
  if (V.sort.length) {
    const vals = new Map(all.map(it => [it.id, V.sort.map(s => sortVal(S, C, it, s.k))]));
    all.sort((a, b) => {
      const va = vals.get(a.id)!, vb = vals.get(b.id)!;
      for (let i = 0; i < V.sort.length; i++) {
        const x = va[i], y = vb[i]; if (empty(x) && empty(y)) continue; if (empty(x)) return 1; if (empty(y)) return -1;
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : numColl.compare(String(x), String(y));
        if (c) return V.sort[i]!.dir === 'desc' ? -c : c;
      }
      return 0;
    });
  }
  if (V.group === 'tree' || V.group === 'none') return { rows: all, mode: 'flat' };
  const key = (it: Item): string => V.group === 'owner' ? it.owner.trim() : V.group === 'status' ? stKey(C, it) : V.group === 'rel' ? relKey(C, it) : V.group === 'pi' ? it.pi || '' : V.group === 'sprint' ? it.sprint || '' : V.group === 'label' ? it.labels?.[0] ?? '' : isDated(it) ? String(C.step[it.id] ?? '') : '';
  const by = new Map<string, Item[]>(); for (const it of all) { const k = key(it); const a = by.get(k); if (a) a.push(it); else by.set(k, [it]) }
  const order = V.group === 'status' ? STATUSES.map(s => s[0]) : V.group === 'rel' ? S.releases.map(r => r.id) : V.group === 'step' ? [...by.keys()].filter(Boolean).sort((a, b) => +a - +b) : V.group === 'pi' || V.group === 'sprint' ? calOrder([...by.keys()].filter(Boolean), (V.group === 'pi' ? cal?.pis : cal?.sprints) ?? []) : [...by.keys()].filter(Boolean).sort(coll.compare);
  const label = (k: string) => !k ? ({ owner: 'No owner', status: 'No status', rel: 'No release', step: 'No step', pi: 'No PI', sprint: 'No sprint', label: 'No label' } as Record<string, string>)[V.group]! : V.group === 'status' ? STATUSES.find(s => s[0] === k)![1] : V.group === 'rel' ? S.releases.find(r => r.id === k)?.name || 'Untitled release' : V.group === 'step' ? 'Step ' + k : k;
  const rows: (Row | GHead)[] = [];
  for (const k of [...order, '']) { const a = by.get(k); if (!a) continue; rows.push({ gh: k, label: label(k), n: a.length }); if (!shut.has(k)) rows.push(...a) }
  return { rows, mode: 'flat' };
}
