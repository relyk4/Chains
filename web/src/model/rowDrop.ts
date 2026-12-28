// Where a dragged Work breakdown row can land: the drop spots between rows, the one at a height, and the edit it makes.
// The map's labels (surfaces/mapDrag.ts) and the Grid (surfaces/gridDrag.ts, RH 1: heights in rows) share it.
import { groupOf, prioPut, ROOT } from './compute';
import { markAt, markRows, placeItem, placeMark, spotPh } from './items';
import type { Computed, Item, Plan, Row } from './types';

/** A drop spot. A milestone's or external's (#175) is index k of group g's rows; spots for several groups at one
 * height are alternatives (alt, the first included), picked by lv, their outline level. */
export interface Slot { y: number; p?: string | null; ref?: string | null; after?: boolean; same: boolean; at?: number | null; txt?: string; g?: string | null; k?: number; lv?: number; x?: number; ph?: string; alt?: Slot[] }
/** Drop spots by height, and spans that snap to their nearer edge; lv and cg: the dragged item's level and group (#175). */
export interface Slots { by: Map<number, Slot>; spans: [number, number, Slot?][]; lv?: number; cg?: string | null }
export const rowUnder = (C: Computed, n: Row, a: Row) => { for (let p = C.map[(n as Item).parent!]; p; p = C.map[p.parent!]) if (p === a) return true; return false };
export const rowNo = (it: Item) => "Can't drop here. " + (it.type === 'task' ? 'Tasks go inside a feature' : it.type === 'feat' ? 'Features go inside an objective' : it.type === 'obj' ? 'Objectives go between objectives' : `Drop it between tasks, features or objectives, or in the ${it.type === 'ms' ? 'Milestones' : 'External dependencies'} section`);
function rowSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number): Slots {
  const T = it.type, pk = it.parent || null, by = new Map<number, Slot>(), spans: Slots['spans'] = [];
  const at = S.items.filter(n => (n.parent || null) === pk && n.type === T && n !== it).map(n => n.id), now = S.items.filter(n => (n.parent || null) === pk && n.type === T).indexOf(it);
  const add = (y: number, p: string | null, ref: string | null, after: boolean) => { const same = ref === it.id || p === pk && (ref ? at.indexOf(ref) + (after ? 1 : 0) : at.length) === now, o = by.get(y); if (o && (o.same || !same && !after)) return; by.set(y, { y, p, ref, after, same }) };
  rows.forEach((n, i) => {
    const np = (n as Item).parent || null;
    if (n.type === T) {
      let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, n)) j++;
      add(i * RH, np, n.id, false); add((j + 1) * RH, np, n.id, true); spans.push([i * RH, (j + 1) * RH]);
    } else if ((T === 'task' && n.type === 'feat' || T === 'feat' && n.type === 'obj') && !(rows[i + 1]?.type === T && (rows[i + 1] as Item).parent === n.id)) add((i + 1) * RH, n.id, null, false);
  });
  return { by, spans };
}
/** A milestone's or external's row group's outline level (#175): 0 for its top section and between objectives. */
const markLv = (C: Computed, g: string | null) => g === null || g === ROOT ? 0 : C.map[g]?.type === 'obj' ? 1 : 2;
/** Where index k of group g's rows puts milestone or external it: "between 1.2.1 and 1.2.2", "first in 1.2", "after 3". */
const markPh = (C: Computed, it: Item, g: string | null, k: number) =>
  spotPh(C, markRows(C, it.id, g), k, g === ROOT, g === null ? (it.type === 'ms' ? 'Milestones' : 'External dependencies') : C.lbl[g]!);
/** Milestones and externals (#175): at each edge of a row, a spot in the row's group, and in an objective or feature
 * right under its row (its end when it's collapsed). Rows of the other kind's top section offer none. */
function markSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number, pad: (lv: number) => number): Slots {
  const by = new Map<number, Slot>(), spans: Slots['spans'] = [], cur = markAt(C, it.id), seen = new Set<string>(), ms = it.type === 'ms';
  const add = (y: number, g: string | null, k: number) => {
    const key = `${y} ${g} ${k}`; if (seen.has(key)) return; seen.add(key);
    const lv = markLv(C, g), ph = markPh(C, it, g, k), s: Slot = { y, g, k, lv, x: pad(lv), ph, txt: ph[0]!.toUpperCase() + ph.slice(1), same: g === cur.g && k === cur.k }, o = by.get(y);
    if (o) (o.alt ??= [o]).push(s); else by.set(y, s);
  };
  rows.forEach((r, i) => {
    if (r.type === 'msh' || r.type === 'exth' || r.type === 'nph') { if (r.type === (ms ? 'msh' : 'exth') && !(ms ? S.msCollapsed : S.extCollapsed)) add((i + 1) * RH, null, 0); return }
    const n = r as Item, g = groupOf(n); if (g === null && n.type !== it.type) return;
    spans.push([i * RH, (i + 1) * RH]);
    if (n === it) { add(i * RH, cur.g, cur.k); add((i + 1) * RH, cur.g, cur.k); return }
    let j = i; while (j + 1 < rows.length && rowUnder(C, rows[j + 1]!, n)) j++;
    const k = markRows(C, it.id, g).indexOf(n); add(i * RH, g, k); add((j + 1) * RH, g, k + 1);
    if (n.type === 'obj' || n.type === 'feat') add((i + 1) * RH, n.id, n.collapsed ? markRows(C, it.id, n.id).length : 0);
  });
  return { by, spans, lv: markLv(C, cur.g), cg: cur.g };
}
function prSlots(S: Plan, C: Computed, it: Item, rows: Row[], RH: number): Slots {
  const by = new Map<number, Slot>(), spans: Slots['spans'] = [], p = S.prio.filter(x => C.rank[x]), qq = p.filter(x => x !== it.id), di = rows.findIndex(r => r.type === 'nph');
  const add = (y: number, at: number | null) => { const o: Slot = { y, at, same: at === null ? !C.rank[it.id] : p.indexOf(it.id) === at, txt: at === null ? 'Take it off the priority list' : `Move to priority ${at + 1}` }; by.set(y, o); return o };
  let last = -1;
  rows.forEach((n, i) => { if (n.type === 'task' && C.rank[n.id]) { add(i * RH, n.id === it.id ? p.indexOf(it.id) : qq.indexOf(n.id)); spans.push([i * RH, (i + 1) * RH]); last = i } });
  if (last < 0) add(di * RH, qq.length); else add((last + 1) * RH, rows[last]!.id === it.id ? p.indexOf(it.id) : qq.indexOf(rows[last]!.id) + 1);
  spans.push([(di + 1) * RH, rows.length * RH, add((di + 1) * RH, null)]);
  return { by, spans };
}
/** The drop spot at height y. Of alternatives at one height, the one nearest level lv, then the one in the dragged
 * item's own group, then the deeper. */
export function rowSlotAt(m: Slots, y: number, RH: number, lv = m.lv ?? 0) {
  const sp = m.spans.find(([a, b]) => y >= a && y < b); let s: Slot | null = null;
  if (sp) s = sp[2] || m.by.get(y - sp[0] < sp[1] - y ? sp[0] : sp[1]) || null;
  else { let bd = RH * .75; for (const o of m.by.values()) { const d = Math.abs(o.y - y); if (d < bd) { bd = d; s = o } } }
  const rank = (o: Slot) => [Math.abs(o.lv! - lv), o.g === m.cg ? 0 : 1, -o.lv!];
  return s?.alt ? s.alt.reduce((b, o) => { const ro = rank(o), rb = rank(b), i = ro.findIndex((v, j) => v !== rb[j]); return i >= 0 && ro[i]! < rb[i]! ? o : b }) : s;
}
export const slotsFor = (S: Plan, C: Computed, it: Item, rows: Row[], RH: number, pr: boolean, pad: (lv: number) => number) => pr ? prSlots(S, C, it, rows, RH) : C.isP(it.id) ? markSlots(S, C, it, rows, RH, pad) : rowSlots(S, C, it, rows, RH);
/** The change a drop spot makes, run inside mutate(): a priority, a place among a group's rows, or a place in the
 * outline (a parent it lands in opens). */
export const rowPut = (id: string, s: Slot) => (S: Plan, C: Computed) => {
  if ('at' in s && s.at !== undefined) { prioPut(S, C, id, s.at); return }
  if (s.k !== undefined) { placeMark(S, C, id, s.g ?? null, s.k); return }
  const it = C.map[id]!, np = s.p !== (it.parent || null); placeItem(S, C, id, s.p!, s.ref!, s.after); if (np && C.map[s.p!]) C.map[s.p!]!.collapsed = false;
};
export const slotTxt = (C: Computed, s: Slot) => s.txt || (s.ref ? `Move to ${s.after ? 'after' : 'before'} ${C.lbl[s.ref]}` : `Move into ${C.lbl[s.p!]}`);
