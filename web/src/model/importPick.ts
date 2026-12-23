// The Import dialog's preview (#186): the items a file makes, laid out as the plan's tree, and the ticks that choose
// which of the file's rows to import. Pure data; surfaces/ImportPick.tsx draws it, buildImport({ pick }) reads the ticks.
import { cell, dayFirst, pdate, rowDone, type Built, type ImpItem, type ImportSrc } from './import';
import type { ItemType } from './types';

/**
 * A line of the preview, in plan order (objective → feature → task, then milestones and externals, then rows that make
 * nothing): an item of the import, made by `rows` (none for a group the import makes up, or a row without a name, whose
 * type is null). `par` is its parent's index (-1 at the top, or under an item already in the plan: `pid`, the item's
 * parent id, '' for none), `end` one past its last descendant; `k` stays the same while the column mapping changes, as
 * far as the rows allow. key to ftype are what the table shows; ftype is the file's own type, done whether its status
 * maps to done. why: for a row that makes nothing, the reason: it has no name, or repeats a ticket key (#663).
 */
export interface PNode {
  k: string; id: string; rows: number[]; type: ItemType | null; status: string; par: number; pid: string; end: number; depth: number;
  key: string; name: string; fstatus: string; owner: string; due: string; ftype: string; done: boolean; why: '' | 'name' | 'dup';
}

/** gone: the ids of groups the import made up and, into the open plan, has no use for (#663): they are left out, and
 * what was under them (items the plan already has) moves to the top. */
export function impTree(b: Built, { rows, m, from }: ImportSrc, gone?: ReadonlySet<string>): PNode[] {
  const byId = new Map(b.items.map(i => [i.id, i])), rowsOf = new Map<string, number[]>(), kids = new Map<string, ImpItem[]>(), dup = new Set(b.dup.map(d => d[0]));
  b.rowItem.forEach((id, ri) => { if (id) { const l = rowsOf.get(id); if (l) l.push(ri); else rowsOf.set(id, [ri]) } });
  for (const it of b.items) {
    if (gone?.has(it.id)) continue;
    const p = it.parent && byId.has(it.parent) && !gone?.has(it.parent) ? it.parent : '', l = kids.get(p); if (l) l.push(it); else kids.set(p, [it]);
  }
  const out: PNode[] = [], df = dayFirst(rows.map(r => cell(r, m, 'due')));
  // The type as the file words it (#660): a tool's reader rewrites it for the import ("Epic" to "Initiative").
  const tc = from?.get(m.type!)?.[0], ftype = (r: string[]) => tc === undefined ? cell(r, m, 'type') : String(r[tc] ?? '').trim();
  const walk = (it: ImpItem, par: number, depth: number, pk: string) => {
    const rs = rowsOf.get(it.id) ?? [], r = rs.length ? rows[rs[0]!]! : null, i = out.length, k = r ? 'r' + rs[0] : pk + '/' + it.name.toLowerCase();
    out.push({
      k, id: it.id, rows: rs, type: it.type, status: it.status, par, pid: it.parent || '', end: 0, depth, key: it.key || '', name: it.name,
      fstatus: r ? cell(r, m, 'status') || cell(r, m, 'cat') : '',
      owner: it.owner || '', due: r ? pdate(cell(r, m, 'due'), df) : '', ftype: r ? ftype(r) : '', done: !!r && rowDone(r, m), why: '',
    });
    for (const c of kids.get(it.id) ?? []) walk(c, i, depth + 1, k);
    out[i]!.end = out.length;
  };
  for (const it of kids.get('') ?? []) walk(it, -1, 0, '');
  rows.forEach((r, ri) => {
    if (b.rowItem[ri]) return;
    out.push({ k: 'r' + ri, id: '', rows: [], type: null, status: '', par: -1, pid: '', end: out.length + 1, depth: 0, key: cell(r, m, 'key'), name: '', fstatus: cell(r, m, 'status'), owner: cell(r, m, 'owner'), due: pdate(cell(r, m, 'due'), df), ftype: ftype(r), done: false, why: dup.has(ri) ? 'dup' : 'name' });
  });
  return out;
}

/** The rows ticked, and the rows of parents ticked on purpose (a click on their box): those stay ticked when every row
 * under them is unticked; any other parent is unticked with its last row. */
export interface Ticks { on: ReadonlySet<number>; own: ReadonlySet<number> }

/** Per node: 0 when nothing in it (itself and everything under it) is ticked, 1 some, 2 all. */
export function tickState(nodes: readonly PNode[], on: ReadonlySet<number>): number[] {
  const tot = new Array<number>(nodes.length).fill(0), got = new Array<number>(nodes.length).fill(0);
  for (let i = nodes.length - 1; i >= 0; i--) {
    const x = nodes[i]!; for (const r of x.rows) { tot[i]!++; if (on.has(r)) got[i]!++ }
    if (x.par >= 0) { tot[x.par]! += tot[i]!; got[x.par]! += got[i]! }
  }
  return got.map((g, i) => g === 0 ? 0 : g === tot[i] ? 2 : 1);
}

/** Unticks parent j when nothing is ticked under it, unless it was ticked on purpose. */
function settle(nodes: readonly PNode[], on: Set<number>, own: ReadonlySet<number>, j: number) {
  const x = nodes[j]!; if (x.rows.some(r => own.has(r))) return;
  for (let q = j + 1; q < x.end; q++) if (nodes[q]!.rows.some(r => on.has(r))) return;
  for (const r of x.rows) on.delete(r);
}

/**
 * Ticks (v) or unticks nodes idx and everything under them. Ticking also ticks each parent above for which need(j)
 * holds (one the import has to make anyway); `purpose` marks a ticked parent as ticked on purpose. Unticking also
 * unticks the parents left with nothing ticked under them.
 */
export function setTicks(nodes: readonly PNode[], T: Ticks, idx: readonly number[], v: boolean, need: (j: number) => boolean, purpose = false): Ticks {
  const on = new Set(T.on), own = new Set(T.own);
  for (const i of idx) {
    const x = nodes[i]!;
    for (let j = i; j < x.end; j++) for (const r of nodes[j]!.rows) if (v) on.add(r); else { on.delete(r); own.delete(r) }
    if (!v) continue;
    if (purpose && x.end > i + 1) for (const r of x.rows) own.add(r);
    for (let j = x.par; j >= 0; j = nodes[j]!.par) if (need(j)) for (const r of nodes[j]!.rows) on.add(r);
  }
  if (!v) {
    // Every parent above is looked at once, the deepest first (a parent comes before its children in the list):
    // unticking every row of a long file would otherwise scan the file once per row or per feature (#655).
    const ps = new Set<number>();
    for (const i of idx) for (let j = nodes[i]!.par; j >= 0 && !ps.has(j); j = nodes[j]!.par) ps.add(j);
    for (const j of [...ps].sort((a, b) => b - a)) settle(nodes, on, own, j);
  }
  return { on, own };
}

/** Unticks just these nodes' own rows, leaving what's under and above them (Only new). */
export function untickOnly(nodes: readonly PNode[], T: Ticks, idx: readonly number[]): Ticks {
  const on = new Set(T.on), own = new Set(T.own);
  for (const i of idx) for (const r of nodes[i]!.rows) { on.delete(r); own.delete(r) }
  return { on, own };
}

/** Ticks every parent above a ticked row: into a new plan, the import makes them all. */
export function tickParents(nodes: readonly PNode[], T: Ticks): Ticks {
  const on = new Set(T.on), st = tickState(nodes, T.on);
  nodes.forEach((x, i) => { if (st[i]) for (const r of x.rows) on.add(r) });
  return { on, own: T.own };
}
