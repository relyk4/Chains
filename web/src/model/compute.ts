// compute(), relStats(), calc(), recalc(), the status filter, rowsVisible(), selChain() and focusSet().
// Ported from the classic core.js (kept in web/test/classic/). The classic page read globals (S, C, map, kids, sel, …); here each function takes the
// plan, the computed results and the view state it needs. test/golden.test.ts checks them against core.js.
import { dn, fd, days, KIND, LBL } from './core';
import { today } from '../../../shared/dates';
import { ownerOf } from '../../../shared/ownerout';
import { hasLabel, labKey } from './labels';
import { statuses, stOf } from './statuses';
import { queryKeep } from './query';
import { grpCalc, isLate } from './grpDates';
import type { Computed, DateFlags, Flt, HeadRow, Item, Link, Plan, RelStat, Row, ViewCtx, Who } from './types';

type Base = Omit<Computed, 'rel' | 'fs' | 'hr' | 'T' | 'df' | 'endOf' | 'lateUp' | 'gd'>;

export function compute(S: Plan): Computed {
 const map: Record<string, Item> = {}, kids: Record<string, Item[]> = {};
 for (const it of S.items) { map[it.id] = it; (kids[it.parent || 'root'] ??= []).push(it) }
 // Milestones and externals are numbered M1, X1… in plan order wherever they are shown.
 const root = kids.root || [], code: Record<string, string> = {}, order: Item[] = [], feats: Item[] = [], mss = S.items.filter(m => m.type === 'ms'), exts = S.items.filter(x => x.type === 'ext');
 mss.forEach((m, i) => code[m.id] = 'M' + (i + 1)); exts.forEach((x, i) => code[x.id] = 'X' + (i + 1));
 root.filter(o => o.type === 'obj').forEach((o, i) => { code[o.id] = '' + (i + 1); (kids[o.id] || []).filter(f => f.type === 'feat').forEach((f, j) => { code[f.id] = code[o.id] + '.' + (j + 1); feats.push(f); (kids[f.id] || []).filter(t => t.type === 'task').forEach((t, k) => { code[t.id] = code[f.id] + '.' + (k + 1); order.push(t) }) }) });
 // Display IDs: code stays the outline number; lbl is what the page shows (the ticket key with Item IDs set to keys).
 const lbl = { ...code }; if (S.itemIds === 'key') for (const n of [...feats, ...order]) { const k = String(n.key ?? '').trim(); if (k) lbl[n.id] = k }
 const tset = new Set(order.map(t => t.id)), mset = new Set(mss.map(m => m.id)), xset = new Set(exts.map(x => x.id));
 const isT = (d: string) => tset.has(d), isM = (d: string) => mset.has(d), isX = (d: string) => xset.has(d), isP = (d: string) => mset.has(d) || xset.has(d), isN = (d: string) => tset.has(d) || isP(d);
 const own = (n: Item) => n.deps.filter(l => isN(l.id) && l.id !== n.id && !(n.type === 'feat' && map[l.id]!.type === 'task' && map[l.id]!.parent === n.id));
 const links = (n: Item): Link[] => { const o = own(n); if (n.type !== 'task') return o; const f = map[n.parent!]; if (!f || !f.deps.length) return o; const have = new Set(o.map(l => l.id)); return o.concat(own(f).filter(l => !have.has(l.id) && l.id !== n.id)) };
 const rids = new Set(S.releases.map(r => r.id)), relOf: Record<string, string> = {};
 order.forEach(t => { const r = t.rel === '-' ? '' : (t.rel || map[t.parent!]?.rel || ''); relOf[t.id] = rids.has(r) ? r : '' });
 // Priority (#73): each ranked task's place in S.prio, from 1.
 const rank: Record<string, number> = {}; let rk = 0; for (const id of S.prio || []) if (tset.has(id) && !(id in rank)) rank[id] = ++rk;
 const pos: Record<string, number> = {}, vis = new Set<string>();
 const at = (id: string, side: string) => { const p = fin(id); return map[id]!.type === 'task' && side === 'S' ? p - 1 : p };
 const bound = (n: Item, l: Link) => { const pa = at(l.id, l.type[0]!) + l.lag; return n.type === 'task' && l.type[1] === 'S' ? pa + 1 : pa };
 const fin = (id: string): number => { if (id in pos) return pos[id]!; if (vis.has(id)) return 0; vis.add(id); const n = map[id]!; let m = n.type === 'task' ? Math.max(1, n.earliest || 1) : n.gate || 0; for (const l of links(n)) m = Math.max(m, bound(n, l)); vis.delete(id); return pos[id] = m };
 const nodes = [...mss, ...exts, ...order]; nodes.forEach(n => fin(n.id));
 const dm: Record<string, boolean> = {};
 const started = (id: string) => map[id]!.type === 'task' ? ['doing', 'done'].includes(map[id]!.status) : done(id);
 const sat = (l: Link) => l.type[0] === 'S' ? started(l.id) : done(l.id);
 const done = (id: string): boolean => { if (id in dm) return dm[id]!; dm[id] = false; const n = map[id]!, ls = links(n); return dm[id] = n.type === 'task' ? n.status === 'done' : n.type === 'ext' ? n.status === 'delivered' : (n.status === 'done' || (ls.length > 0 && ls.every(sat))) };
 const succ: Record<string, string[]> = {}, succL: Record<string, { n: Item; l: Link }[]> = {};
 nodes.forEach(n => links(n).forEach(l => (succ[l.id] ??= []).push(n.id)));
 [...mss, ...exts, ...order, ...feats].forEach(n => own(n).forEach(l => (succL[l.id] ??= []).push({ n, l })));
 const eff: Record<string, string> = {}, warn: Record<string, Link[]> = {};
 order.forEach(t => { const ls = links(t); eff[t.id] = t.status === 'done' ? 'done' : (t.status === 'blocked' || t.blocker.trim() || ls.some(l => l.st === 'blocked')) ? 'blocked' : t.status === 'doing' ? 'doing' : ls.some(l => l.type[1] === 'S' && !sat(l)) ? 'waiting' : 'ready';
  const w = ls.filter(l => !sat(l) && ((l.type[1] === 'S' && started(t.id)) || (l.type[1] === 'F' && t.status === 'done'))); if (w.length) warn[t.id] = w });
 mss.forEach(m => eff[m.id] = done(m.id) ? 'reached' : 'open');
 exts.forEach(x => eff[x.id] = x.status);
 const chain: Record<string, boolean> = {};
 const ch = (id: string, seen: Set<string>): boolean => { if (id in chain) return chain[id]!; if (seen.has(id)) return false; seen.add(id); let r = false; for (const l of links(map[id]!)) { if (l.st === 'blocked' && !done(id)) { r = true; break } if (sat(l)) continue; if (eff[l.id] === 'blocked' || ch(l.id, seen)) { r = true; break } } return chain[id] = r };
 nodes.forEach(n => ch(n.id, new Set()));
 const N = Math.max(1, ...nodes.map(n => pos[n.id]!));
 const crit = new Set<string>(), critE = new Set<string>();
 let cur: Item | undefined = order.find(t => pos[t.id] === N && t.status !== 'done') || order.find(t => pos[t.id] === N) || [...mss, ...exts].find(m => pos[m.id] === N);
 while (cur && !crit.has(cur.id)) { crit.add(cur.id); const c: Item = cur, l = links(c).find(l => bound(c, l) === pos[c.id]), nx: Item | undefined = l && map[l.id]; if (nx) critE.add(nx.id + '>' + c.id); cur = nx }
 const minOf = (id: string) => { const n = map[id]!; let m = n.type === 'task' ? 1 : 0; for (const l of links(n)) m = Math.max(m, bound(n, l)); return m };
 const whyMin = (id: string) => { const n = map[id]!; let best: Link | null = null, bv = n.type === 'task' ? 1 : 0; for (const l of links(n)) { const b = bound(n, l); if (b > bv) { bv = b; best = l } } return best ? `it waits on ${lbl[best.id]} (${best.type}${best.lag ? (best.lag > 0 ? '+' : '−') + Math.abs(best.lag) : ''})` : '' };
 // Typed references (Grid "Depends on"): outline codes win over ticket keys; first match wins, as plan order.
 const refC = new Map<string, Item>(), refK = new Map<string, Item>();
 for (const [id, c] of Object.entries(code)) { const k = String(c).toLowerCase(); if (map[id]!.type !== 'obj' && !refC.has(k)) refC.set(k, map[id]!) }
 for (const i of S.items) { if (i.type === 'obj') continue; const k = String(i.key ?? '').trim().toLowerCase(); if (k && !refK.has(k)) refK.set(k, i); const r = i.type === 'ext' && i.ref ? i.ref.toLowerCase() : ''; if (r && !refK.has(r)) refK.set(r, i) }
 const base: Base = { map, kids, code, lbl, order, feats, mss, exts, step: pos, succ, succL, eff, warn, chain, N, crit, critE, isT, isM, isX, isP, isN, done, started, sat, links, own, relOf, rank, minOf, whyMin, refC, refK };
 // relStats(), calc() and recalc() fill the rest.
 return Object.assign(base, { rel: [], fs: null, hr: null, T: 0, df: {}, endOf: () => null, lateUp: {}, gd: {} });
}

const ids = (C: Computed, n: Item) => C.links(n).map(l => l.id);
export const upOf = (C: Computed, start: Iterable<string>) => { const s = new Set<string>(), stk = [...start]; while (stk.length) { const id = stk.pop()!; if (!C.map[id]) continue; for (const d of ids(C, C.map[id])) if (!s.has(d)) { s.add(d); stk.push(d) } } return s };
export const downOf = (C: Computed, start: Iterable<string>) => { const s = new Set<string>(), stk = [...start]; while (stk.length) { const id = stk.pop()!; for (const d of C.succ[id] || []) if (!s.has(d)) { s.add(d); stk.push(d) } } return s };
export const tasksUnder = (C: Computed, it: Item): Item[] => it.type === 'task' ? [it] : it.type === 'ms' || it.type === 'ext' ? [] : (C.kids[it.id] || []).flatMap(k => tasksUnder(C, k));
/** Where `it`'s links start: itself, or a feature's tasks. A link from it to any of them, or to anything downstream of
 * them (downOf), would make a loop: the editor's pick list, the Grid's Links column and plan edits (#717) check this. */
export const linkBase = (C: Computed, it: Item): string[] => it.type === 'feat' ? tasksUnder(C, it).map(t => t.id) : [it.id];
/** Whether a new link "to waits on from" would make a loop: from is where to's links start (linkBase) or already waits
 * on one of them, through the plan's links and the ones added since C was computed (added: an item → those that now
 * wait on it too). Link tasks and Import (#659) check every link they add with this. */
export function wouldLoop(C: Computed, added: ReadonlyMap<string, readonly string[]>, to: Item, from: string) {
  const seen = new Set(linkBase(C, to)), stk = [...seen];
  while (stk.length) {
    const id = stk.pop()!; if (id === from) return true;
    for (const ds of [C.succ[id], added.get(id)]) for (const d of ds || []) if (!seen.has(d)) { seen.add(d); stk.push(d) }
  }
  return false;
}
/** An objective's features. */
export const featsOf = (C: Computed, o: Item) => (C.kids[o.id] || []).filter(f => f.type === 'feat');
/** Outline depth of a row: objectives and the top sections 0, features 1, tasks 2; placed milestones/externals follow their parent. */
export const lvlOf = (C: Computed, n: Item) => n.type === 'obj' ? 0 : n.type === 'feat' ? 1 : n.type === 'task' ? 2 : !n.parent ? 0 : C.map[n.parent]?.type === 'feat' ? 2 : 1;
/** Milestones and externals shown under an objective or feature; for an objective, also those under its features. */
export const placedIn = (C: Computed, it: Item): Item[] => (C.kids[it.id] || []).flatMap(k => k.type === 'ms' || k.type === 'ext' ? [k] : it.type === 'obj' && k.type === 'feat' ? placedIn(C, k) : []);
/** The objectives' row group (#175), which is also C.kids' key for top-level items. */
export const ROOT = 'root';
/** A milestone or external in its top section: no parent, and not placed between objectives. */
export const inTop = (n: Item) => !n.parent && n.after === undefined;
/** The row group an item sits in: ROOT, the id of its objective or feature, or null for a milestone's or external's top section. */
export const groupOf = (n: Item): string | null => n.type === 'obj' ? ROOT : n.parent || (n.after !== undefined ? ROOT : null);
/** A group's rows in order (#175), from its kids in S.items order and g's type: the objectives (ROOT), an objective's
 * features or a feature's tasks, each followed by the milestone or external placed after it (`after`, which can have one
 * after it in turn); those placed first lead. Then, but not at the root, the ones with no `after`, as before #175, also
 * with their followers. Last, any placed after a row that isn't there. */
export function rowOrder(ks: Item[], g: string, gt: string | undefined): Item[] {
  const mk = (n: Item) => n.type === 'ms' || n.type === 'ext', ty = g === ROOT ? 'obj' : gt === 'obj' ? 'feat' : 'task', by = new Map<string, Item[]>();
  const pl = ks.filter(n => mk(n) && n.after !== undefined), seen = new Set<Item>(), out: Item[] = [];
  for (const m of pl) { const a = by.get(m.after!); if (a) a.push(m); else by.set(m.after!, [m]) }
  const emit = (id: string) => { for (const m of by.get(id) || []) if (!seen.has(m)) { seen.add(m); out.push(m); emit(m.id) } };
  const row = (n: Item) => { out.push(n); emit(n.id) };
  emit(''); ks.filter(n => n.type === ty).forEach(row);
  if (g !== ROOT) ks.filter(n => mk(n) && n.after === undefined).forEach(row);
  return [...out, ...pl.filter(m => !seen.has(m))];
}
export const groupRows = (C: Computed, g: string) => rowOrder(C.kids[g] || [], g, C.map[g]?.type);
/** ' idk' when an item shows its ticket key in place of its outline number. */
export const idk = (C: Computed, id: string) => C.lbl[id] !== C.code[id] ? ' idk' : '';
export const held = (C: Computed, id: string) => C.chain[id] && !C.done(id);
/** The blocked items upstream of `id`: what holds it up (the editor's "Held up by", the AI's plan_item, #718). */
export const heldBy = (C: Computed, id: string) => [...upOf(C, [id])].filter(d => C.eff[d] === 'blocked');
export const lateHeld = (C: Computed, id: string) => !C.done(id) && (C.lateUp?.[id] || []).length > 0;

// ------------------------------------------------------------------ counts (#595): one meaning each, on every surface
/** Blocked: a task whose status is Blocked (its category), as the Board's column holds it. */
export const isBlocked = (it: Item) => it.type === 'task' && it.status === 'blocked';
/** Held up: not done and not blocked itself, but behind blocked work: a link marked blocked, a blocked or held-up item
 * it waits on, or (a task) a reason typed while its status is another. */
export const heldUp = (C: Computed, it: Item) => !isBlocked(it) && !C.done(it.id) && (!!held(C, it.id) || (it.type === 'task' && C.eff[it.id] === 'blocked'));
/** A task's state, as every view, count, filter, download and AI tool gives it: its computed state (C.eff), except that
 * only isBlocked() is blocked; one held back by a blocked link or an external blocker is in progress once started, else
 * waiting. */
export const taskState = (C: Computed, t: Item) => { const e = C.eff[t.id]!; return e === 'blocked' && !isBlocked(t) ? (t.status === 'doing' ? 'doing' : 'waiting') : e };
/** Any item's state: a task's taskState(), else its computed one. */
export const itemState = (C: Computed, n: Item) => n.type === 'task' ? taskState(C, n) : C.eff[n.id]!;
/** An item's state in words. A task only its external blocker holds back waits on no link, so it isn't said to. */
export const stateSay = (C: Computed, n: Item) => { const s = itemState(C, n);
 return s === 'waiting' && !held(C, n.id) && !C.links(n).some(l => l.type[1] === 'S' && !C.sat(l)) ? 'To do, held up' : LBL[s] ?? '' };
/** What a held-up item's state is followed by, in words: '' when it isn't, or its state says so. */
export const heldSay = (C: Computed, n: Item) => !heldUp(C, n) ? '' : held(C, n.id) ? ', held up by blocked work' : stateSay(C, n).endsWith('held up') ? '' : ', held up';
export type TaskCounts = Record<'done' | 'doing' | 'ready' | 'waiting' | 'blocked' | 'held', number>;
/** The plan's tasks by taskState(), and how many are held up (heldUp()): the plan summary, the Dashboard's Progress
 * and the Status report count these, and the Board's Blocked column holds the same tasks. */
export function taskCounts(C: Computed): TaskCounts {
 const c: TaskCounts = { done: 0, doing: 0, ready: 0, waiting: 0, blocked: 0, held: 0 };
 for (const t of C.order) { const s = taskState(C, t) as keyof TaskCounts; if (s in c) c[s]++; if (heldUp(C, t)) c.held++ }
 return c;
}
/** Milestones reached and external items delivered, out of all of the plan's, wherever each one shows (its section, or
 * under an objective or feature): the plan summary, the map's section rows and the Status report count these. */
export const msProgress = (C: Computed) => ({ done: C.mss.filter(m => C.done(m.id)).length, all: C.mss.length });
export const extProgress = (C: Computed) => ({ done: C.exts.filter(x => C.done(x.id)).length, all: C.exts.length });
/** How many of the plan's tasks, milestones and external items are late: the plan summary's Late, the Grid's Flags >
 * Late, the query `late` and the Dashboard's Progress all count these. */
export const lateCount = (C: Computed) => [...C.mss, ...C.exts, ...C.order].filter(n => isLate(C, n)).length;

export const linkState = (C: Computed, l: Link) => l.st === 'blocked' ? 'Blocked' : C.sat(l) ? 'Satisfied' : 'Open';
/** A link as a sentence: "1.3.2 starts after 1.2.2 finishes." */
export function sayLink(C: Computed, n: Item, l: Link) {
  const me = C.lbl[n.id], it = C.lbl[l.id], lg = l.lag ? `, ${l.lag > 0 ? 'plus' : 'minus'} ${Math.abs(l.lag)} ${Math.abs(l.lag) === 1 ? 'step' : 'steps'}` : '', pv = C.isX(l.id) ? 'is delivered' : l.type[0] === 'S' ? 'has started' : 'finishes';
  if (n.type === 'ms') return `${me} is reached only after ${it} ${pv}${lg}.`;
  if (n.type === 'ext') return `${me} can be delivered only after ${it} ${pv}${lg}.`;
  const v = l.type[1] === 'S' ? 'starts' + (l.type[0] === 'S' && !C.isX(l.id) ? ' once' : ' after') : 'can finish only ' + (l.type[0] === 'S' && !C.isX(l.id) ? 'once' : 'after');
  return `${n.type === 'feat' ? 'Every task in ' + me : me} ${v} ${it} ${pv}${lg}.`;
}

/** Per release: land, the step its last task lands in; at, the gate its map triangle sits on; what's left to ship it (#70). */
function relStats(S: Plan, C: Computed): RelStat[] {
 return S.releases.map(r => {
  const ts = C.order.filter(t => C.relOf[t.id] === r.id), set = new Set(ts.map(t => t.id)), ua = [...upOf(C, [...set])].filter(d => !C.done(d));
  const todo = ts.filter(t => t.status !== 'done').map(t => t.id), up = ua.filter(d => C.isT(d) && !set.has(d)), ms = ua.filter(C.isM), xt = ua.filter(C.isX), land = ts.length ? Math.max(...ts.map(t => C.step[t.id]!)) : 0;
  return { r, ts, ids: set, todo, up, ms, xt, need: new Set([...todo, ...up, ...ms, ...xt]), done: ts.length - todo.length, blk: ts.filter(t => C.eff[t.id] === 'blocked' || held(C, t.id)).length, land, at: land && Math.max(land, r.gate || 0), feats: [...new Set(ts.map(t => t.parent!))] };
 });
}
export const rkTxt = (C: Computed, f: DateFlags, day = fd) => (f.rkBy || []).map(o => `${C.lbl[o.id]} is ${C.isX(o.id) ? 'expected' : 'due'} ${day(o.pd)}, ${days(o.d)} after this ${o.kind === 'start' ? 'should start' : 'is due'}`).join('; ');
/** An item's date flag in words, as the Grid download's Date flag column and the Status report (#332) write it; '' for none.
 * day: how it writes a date. */
export const flagT = (C: Computed, f: DateFlags, day = fd) => f.od ? `Overdue ${days(f.od)}` : f.ls ? `Late start ${days(f.ls)}` : f.their ? 'At risk (their call)' : f.rk ? `At risk: ${rkTxt(C, f, day)}` : '';

/** Dates: late starts, overdue, at risk and held up by overdue work, as of the plan's status date (or today); and the
 * objectives' and features' dates (#557). Fills C. An objective's or feature's end is its own Due. */
function calc(S: Plan, C: Computed) {
 const T = dn(S.cal.asof) ?? dn(today())!, F: Record<string, DateFlags> = {}, map = C.map;
 const endOf = (id: string): number | null => { const n = map[id]; if (!n) return null; if (n.type === 'task') return n.status === 'done' ? dn(n.doneOn) : dn(n.due); if (n.type === 'ext') return n.status === 'delivered' ? dn(n.doneOn) : dn(n.due); return dn(n.due) };
 const risk = (n: Item, sb: number | null, due: number | null) => { const out: NonNullable<DateFlags['rkBy']> = []; for (const l of C.links(n)) { if (C.sat(l)) continue; const pd = endOf(l.id); if (pd === null) continue; const start = l.type[1] === 'S' && sb !== null, lim = start ? sb : due; if (lim !== null && pd > lim) out.push({ id: l.id, pd, d: pd - lim, kind: start ? 'start' : 'due' }) } return out };
 for (const t of C.order) {
  const due = dn(t.due), sb = dn(t.startBy), f: DateFlags = { due, sb };
  if (t.status !== 'done') { const started = t.status === 'doing' || dn(t.startedOn) !== null;
   if (sb !== null && !started && T > sb) f.ls = T - sb;
   if (due !== null && T > due) f.od = T - due;
   const rb = risk(t, started ? null : sb, due); if (rb.length) { f.rkBy = rb; f.rk = Math.max(...rb.map(o => o.d)) } }
  else { const d = dn(t.doneOn); if (d !== null && due !== null && d > due) f.fl = d - due }
  const sd = dn(t.startedOn); if (sd !== null && sb !== null && sd > sb) f.sl = sd - sb;
  F[t.id] = f;
 }
 for (const m of [...C.mss, ...C.exts]) { const due = dn(m.due), f: DateFlags = { due };
  if (!C.done(m.id)) { if (due !== null && T > due) f.od = T - due; const rb = due === null ? [] : risk(m, null, due); if (rb.length) { f.rkBy = rb; f.rk = Math.max(...rb.map(o => o.d)) } else if (m.type === 'ext' && m.status === 'atrisk') { f.rk = 1; f.their = true } }
  F[m.id] = f }
 C.rel.forEach(x => { x.due = dn(x.r.due); x.after = []; x.xlate = []; if (x.r.status !== 'released' && x.due !== null) { const xd = x.due; if (T > xd) x.od = T - xd; x.after = x.ts.filter(t => t.status !== 'done' && dn(t.due) !== null && dn(t.due)! > xd); x.xlate = x.xt.filter(d => dn(map[d]!.due) !== null && dn(map[d]!.due)! > xd); x.rk = x.after.length + x.xlate.length } });
 const lu: Record<string, string[]> = {}, up = (id: string, seen: Set<string>): string[] => { if (lu[id]) return lu[id]; if (seen.has(id)) return []; seen.add(id); const out = new Set<string>(); for (const l of C.links(map[id]!)) { if (C.sat(l)) continue; if (F[l.id]?.od) out.add(l.id); for (const x of up(l.id, seen)) out.add(x) } return lu[id] = [...out] };
 [...C.mss, ...C.exts, ...C.order].forEach(n => { if (!C.done(n.id)) up(n.id, new Set()) });
 Object.assign(C, { T, df: F, endOf, lateUp: lu, gd: grpCalc(S.items, T, it => tasksUnder(C, it)) });
}

/** The selection after a recalc: ids that no longer exist are dropped. */
interface Recalced { C: Computed; sel: string | null; selRel: string | null; relPage: string | null; relHide: string | null }
/** compute, relStats, calc, then the filter and "Hide the rest" sets. Returns C and the view state it corrected. */
export function recalc(S: Plan, v: ViewCtx): Recalced { return viewCalc(S, planCalc(S), v) }
/** The part of recalc() that depends only on the plan: rerun after every plan edit. */
export function planCalc(S: Plan): Computed { const C = compute(S); C.rel = relStats(S, C); calc(S, C); return C }
/** The part of recalc() that depends on the view: a copy of C with the filter's and "Hide the rest"'s sets, so a view
 * change reuses planCalc()'s results. */
export function viewCalc(S: Plan, base: Computed, v: ViewCtx): Recalced {
 const sel = v.sel && !base.map[v.sel] ? null : v.sel;
 const selRel = v.selRel && !S.releases.some(r => r.id === v.selRel) ? null : v.selRel;
 const relPage = v.relPage && !S.releases.some(r => r.id === v.relPage) ? null : v.relPage;
 const relHide = v.relHide !== selRel ? null : v.relHide;
 const ctx: ViewCtx = { ...v, sel, selRel, relPage, relHide };
 const C: Computed = { ...base, fs: null, hr: null };
 C.fs = fltSet(S, C, ctx); C.hr = relHideSet(S, C, ctx);
 return { C, sel, selRel, relPage, relHide };
}

export const FST: [string, string][] = [['ready', 'Ready to start'], ['waiting', 'To do, waiting on a link'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
/** The filter without releases and features gone from the plan since they were picked (#744): they no longer narrow, so
 * nothing should count or name them. */
export function liveFlt(S: Plan, flt: Flt): Flt {
 const rels = flt.rels?.filter(id => !id || S.releases.some(r => r.id === id)), feats = flt.feats?.filter(id => S.items.some(i => i.id === id));
 return rels?.length === flt.rels?.length && feats?.length === flt.feats?.length ? flt : { ...flt, rels, feats };
}
/** How many parts of the filter apply: each hidden state, Owner out, the owners, the teams, My work (#333), the labels,
 * statuses, query, sprints, releases and features (#744). Teams and the signed-in My work need People & teams (who). */
export function fltN(flt: Flt, ooOn = false, who: Who | null = null) {
 return flt.hide.length + (flt.owner && ooOn ? 1 : 0) + (flt.owners?.length ? 1 : 0) + (flt.teams?.length && who ? 1 : 0) + (mineOn(flt, who) ? 1 : 0) + (flt.labels?.length ? 1 : 0) + (flt.sts?.length ? 1 : 0) + (flt.q?.trim() ? 1 : 0) + (flt.sprints?.length ? 1 : 0) + (flt.rels?.length ? 1 : 0) + (flt.feats?.length ? 1 : 0);
}
export const fltOn = (flt: Flt, ooOn = false, who: Who | null = null) => fltN(flt, ooOn, who) > 0;
const mineOn = (flt: Flt, who: Who | null) => flt.mine === true ? !!who : typeof flt.mine === 'string';
/** Is this item the viewer's for My work: owned by the signed-in person, or by the owner text picked without one? */
/** Owner text, and a task's Team, as they are compared: trimmed, in any case. */
export const ownKey = (o: string) => o.trim().toLowerCase();
/** A name's initials for an avatar: the first letter of its first two words (a login splits at @ . _ -). */
/** Every owner the plan's tasks name, then `extra` (people, saved filter picks), once each in any case as first
 * written, by name. */
export function planOwners(C: { order: readonly Item[] }, extra: readonly string[] = []): string[] {
  const m = new Map<string, string>();
  for (const n of [...C.order.map(t => t.owner), ...extra]) { const k = ownKey(n); if (k && !m.has(k)) m.set(k, n.trim()) }
  return [...m.values()].sort((a, b) => a.localeCompare(b));
}
/** The first letter or digit of the first two words that have one; a name with none gives none. */
export const initials = (s: string) => s.split(/[\s@._-]+/).flatMap(w => /[\p{L}\p{N}]/u.exec(w)?.[0] ?? []).slice(0, 2).join('').toUpperCase();
/** A person's colour, the same wherever the Calendar shows them: a --who-N token by id. */
export const whoColor = (id: number) => `var(--who-${(id - 1) % 9 + 1})`;
/** Every team the items name, once each in any case as first written (as the Gantt's By team), by name. */
export function planTeams(items: readonly Pick<Item, 'team'>[]): { key: string; name: string }[] {
  const m = new Map<string, string>();
  for (const n of items) { const k = ownKey(n.team); if (k && !m.has(k)) m.set(k, n.team.trim()) }
  return [...m].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
}
export function isMine(it: Pick<Item, 'owner' | 'ownerId'>, mine: true | string, who: Who | null) {
 return mine === true ? !!who && ownerOf(it, [who.me])?.id === who.me.id : ownKey(it.owner) === ownKey(mine);
}
/** My work (#333): the viewer's tasks, milestones and externals, and what they wait on: their predecessors, with a
 * feature or objective as a predecessor standing for its tasks. */
export function mineSet(C: Computed, mine: true | string, who: Who | null): Set<string> {
 const s = new Set<string>();
 for (const n of [...C.order, ...C.mss, ...C.exts]) if (isMine(n, mine, who)) {
  s.add(n.id);
  for (const l of C.links(n)) { const p = C.map[l.id]; if (!p) continue; if (p.type === 'feat' || p.type === 'obj') for (const t of tasksUnder(C, p)) s.add(t.id); else s.add(p.id) }
 }
 return s;
}
/** The ids the filter shows, or null with it off. The open item and the open release's work always show. */
function fltSet(S: Plan, C: Computed, v: Pick<ViewCtx, 'flt' | 'sel' | 'selRel' | 'oo' | 'ooOn' | 'who'>): Set<string> | null {
 const who = v.who ?? null, f = liveFlt(S, v.flt);
 if (!fltOn(f, v.ooOn, who)) return null;
 const s = new Set<string>(), h = new Set(f.hide), hd = h.has('done'), sel = v.sel;
 const rx = v.selRel ? C.rel.find(x => x.r.id === v.selRel) : undefined;
 // "Owner out" (#200) keeps only the tasks whose owner is out.
 const oo = f.owner && v.ooOn ? v.oo ?? new Map<string, string>() : null;
 const ow = f.owners?.length ? new Set(f.owners.map(ownKey)) : null, tm = f.teams?.length && who ? new Set(f.teams) : null;
 const qk = f.q ? queryKeep(S, C, f.q) : null;
 const lb = f.labels?.length ? new Set(f.labels.map(labKey)) : null, SL = statuses(S), sl = f.sts?.some(id => SL.some(s => s.id === id)) ? new Set(f.sts) : null;
 const mn = f.mine !== undefined && mineOn(f, who) ? mineSet(C, f.mine, who) : null;
 // Sprints (#552): a task's own sprint only, as the Grid's Sprint filter, not its feature's.
 const sp = f.sprints?.length ? new Set(f.sprints) : null;
 const rl = f.rels?.length ? new Set(f.rels) : null, fe = f.feats?.length ? new Set(f.feats) : null;
 const keep = (t: Item) => (!oo || oo.has(t.id)) && (!ow || ow.has(ownKey(t.owner))) && (!tm || tm.has(ownerOf(t, who!.people)?.team_id ?? -1)) && (!mn || mn.has(t.id)) && (!lb || hasLabel(t, lb)) && (!sl || sl.has(stOf(SL, t).id)) && (!qk || qk(t)) && (!sp || sp.has(t.sprint || '')) && (!rl || rl.has(C.relOf[t.id]!)) && (!fe || fe.has(t.parent!));
 for (const t of C.order) if ((!h.has(taskState(C, t)) || f.stuck && heldUp(C, t)) && keep(t) || t.id === sel || rx?.ids.has(t.id) || rx?.need.has(t.id)) s.add(t.id);
 for (const n of [...C.mss, ...C.exts]) if (!(hd && C.done(n.id)) && (!mn || mn.has(n.id)) && (!qk || qk(n)) || n.id === sel) s.add(n.id);
 // A group stays visible while any task or placed milestone/external under it is.
 const anyIn = (it: Item) => placedIn(C, it).some(n => s.has(n.id));
 for (const f of S.items) if (f.type === 'feat') { const ts = tasksUnder(C, f); if (!ts.length || f.id === sel || ts.some(t => s.has(t.id)) || anyIn(f)) s.add(f.id) }
 for (const o of S.items) if (o.type === 'obj') { const fs = (C.kids[o.id] || []).filter(f => f.type === 'feat'); if (!fs.length || o.id === sel || fs.some(f => s.has(f.id)) || anyIn(o)) s.add(o.id) }
 return s;
}
/** Why the filter hides n, for its ghost on the map (#552, #616): a word or two and the same for a tip, both '' when the
 * reason has no short name. Only a task the Sprint filter hides names its sprint. */
export function whyHidden(C: Computed, v: Pick<ViewCtx, 'flt' | 'who'>, n: Item): { word: string; tip: string } {
 const flt = v.flt, who = v.who ?? null;
 if (n.type === 'feat' || n.type === 'obj') return { word: KIND[n.type].toLowerCase(), tip: 'none of its tasks show' };
 if (n.type === 'task' && flt.sprints?.length && !flt.sprints.includes(n.sprint || '')) return { word: n.sprint || 'no sprint', tip: n.sprint ? 'in ' + n.sprint : 'no sprint' };
 const st = n.type === 'task' ? taskState(C, n) : 'done';
 if (n.type === 'task' ? flt.hide.includes(st) && !(flt.stuck && heldUp(C, n)) : flt.hide.includes('done') && C.done(n.id)) { const w = (n.type === 'ext' ? 'Delivered' : n.type === 'ms' ? 'Reached' : LBL[st]!.split(',')[0]!).toLowerCase(); return { word: w, tip: w } }
 // Its owner only where a filter on people hides it: Owner, Team or My work.
 const notTheirs = () => !!flt.owners?.length && !flt.owners.some(o => ownKey(o) === ownKey(n.owner)) || !!flt.teams?.length && !!who && !flt.teams.includes(ownerOf(n, who.people)?.team_id ?? -1)
  || flt.mine !== undefined && mineOn(flt, who) && !mineSet(C, flt.mine, who).has(n.id);
 if (n.type === 'task' && notTheirs()) return { word: n.owner.trim() || 'no owner', tip: n.owner.trim() ? 'owned by ' + n.owner.trim() : 'no owner' };
 return { word: '', tip: '' };
}
/** The steps the map shows: all, or with the filter's "Close up empty steps" only those holding a shown task. */
export function stepsShown(C: Computed, flt: Flt) {
 const all = Array.from({ length: C.N }, (_, i) => i + 1);
 if (!C.fs || !flt.compact) return all;
 const s = new Set<number>(); C.order.forEach(t => { if (C.fs!.has(t.id)) s.add(C.step[t.id]!) });
 return s.size ? [...s].sort((a, b) => a - b) : all;
}
/** "Hide the rest" (#70): with a release selected on the map, only the rows holding what focusSet() highlights. */
function relHideSet(S: Plan, C: Computed, v: ViewCtx): Set<string> | null {
 if (!v.relHide || v.relHide !== v.selRel || v.view !== 'map') return null;
 const F = focusSet(C, v); if (!F) return null;
 const s = new Set(F);
 for (const it of S.items) if ((it.type === 'feat' || it.type === 'obj') && (tasksUnder(C, it).some(t => F.has(t.id)) || placedIn(C, it).some(n => F.has(n.id)))) s.add(it.id);
 return s;
}
/** Rows for the map, Grid and Gantt. With prio there are no objective or feature rows: milestones and externals in
 * their top sections, the ranked tasks in priority order, a "Not prioritized" divider, then the rest in outline order.
 * Otherwise each group's rows in groupRows() order, under their objective or feature unless it's collapsed.
 * col: the Gantt's own collapsed item ids and section keys (#244) in place of the plan's; a collapsed section's header
 * then carries its items in hid. keep, when given, replaces the status filter's set (a Grid view's own filters). */
export function rowsVisible(S: Plan, C: Computed, o?: { prio?: boolean; col?: ReadonlySet<string>; keep?: Set<string> | null }): Row[] {
 const P = !!o?.prio, col = o?.col, r: Row[] = [], F = o && 'keep' in o ? o.keep : C.fs, H = C.hr, ok = (n: Item) => (!F || F.has(n.id)) && (!H || H.has(n.id)), top = (n: Item) => (P || inTop(n)) && ok(n), ms = C.mss.filter(top), xs = C.exts.filter(top);
 const grp = (g: string) => { for (const n of groupRows(C, g)) if (ok(n)) { r.push(n); if ((n.type === 'obj' || n.type === 'feat') && !(col ? col.has(n.id) : n.collapsed)) grp(n.id) } };
 const head = (id: string, type: HeadRow['type']): HeadRow => ({ id, type });
 const sec = (id: string, type: HeadRow['type'], ns: Item[], shut: boolean) => { if (!ns.length) return; if (col) shut = col.has(id); r.push(shut && col ? { id, type, hid: ns } : head(id, type)); if (!shut) r.push(...ns) };
 sec('__ms', 'msh', ms, S.msCollapsed); sec('__ext', 'exth', xs, !!S.extCollapsed);
 if (P) { const ts = C.order.filter(ok); if (ts.length) r.push(...ts.filter(t => C.rank[t.id]).sort((a, b) => C.rank[a.id]! - C.rank[b.id]!), head('__np', 'nph'), ...ts.filter(t => !C.rank[t.id])); return r }
 grp(ROOT);
 return r;
}
/** The dates an item shows on the timeline (a group: its tasks'). */
export function tlDates(C: Computed, n: Item): number[] {
  const ok = (v: number | null): v is number => v !== null;
  if (n.type === 'task') return [n.startBy, n.startedOn, n.due, n.doneOn].map(dn).filter(ok);
  if (n.type === 'ms') return [dn(n.due)].filter(ok);
  if (n.type === 'ext') return [n.due, n.doneOn].map(dn).filter(ok);
  if (n.type === 'feat' || n.type === 'obj') return tasksUnder(C, n).flatMap(t => tlDates(C, t));
  return [];
}
/** Why typed text can't be a priority (#594); '' when it can, blank (not prioritized) included. */
export const prioWhy = (s: string) => !s.trim() || /^0*[1-9]\d*$/.test(s.trim()) ? '' : 'Priority is a whole number from 1 (first), or blank for not prioritised.';
/** Puts task id at index i (from 0) of the priority list, or takes it off with i null. Call inside mutate(). */
export function prioPut(S: Plan, C: Computed, id: string, i: number | null) { const p = S.prio.filter(x => x !== id && C.rank[x]); if (i !== null) p.splice(Math.max(0, Math.min(p.length, i)), 0, id); S.prio = p }
/** The selected item's dependency chain: base, up (everything it waits on) and down (everything waiting on it). */
export function selChain(C: Computed, sel: string | null) {
 const it = sel ? C.map[sel] : undefined; if (!it) return null;
 const base = it.type === 'ms' || it.type === 'ext' ? [it.id] : tasksUnder(C, it).map(t => t.id); if (!base.length) return null;
 return { base: new Set(base), up: upOf(C, base), down: downOf(C, base) };
}
/** What the map highlights: a release's work, the selected item's chain, or a summary chip's items. null for nothing. */
export function focusSet(C: Computed, v: Pick<ViewCtx, 'sel' | 'selRel' | 'focus'>): Set<string> | null {
 const { sel, selRel, focus } = v;
 if (selRel) { const x = C.rel.find(x => x.r.id === selRel); if (x && x.ids.size) return new Set([...x.ids, ...x.need]) }
 if (sel && C.map[sel]) { const c = selChain(C, sel); return c && new Set([...c.base, ...c.up, ...c.down]) }
 if (focus === 'warn') return new Set(Object.keys(C.warn).flatMap(id => [id, ...C.warn[id]!.map(l => l.id)]));
 if (focus === 'bklink') return new Set(C.order.filter(t => C.links(t).some(l => l.st === 'blocked')).flatMap(t => [t.id, ...C.links(t).filter(l => l.st === 'blocked').map(l => l.id)]));
 if (focus === 'ext') { const xs = C.exts.filter(x => !C.done(x.id)).map(x => x.id); return new Set([...xs, ...downOf(C, xs)]) }
 if (focus === 'late') return new Set([...C.mss, ...C.exts, ...C.order].filter(n => C.df[n.id]?.ls || C.df[n.id]?.od || lateHeld(C, n.id)).map(n => n.id));
 if (focus === 'risk') return new Set([...C.mss, ...C.exts, ...C.order].filter(n => C.df[n.id]?.rk).map(n => n.id));
 if (focus) return new Set(C.order.filter(t => focus === 'blocked' ? isBlocked(t) || heldUp(C, t) : taskState(C, t) === focus).map(t => t.id));
 return null;
}
