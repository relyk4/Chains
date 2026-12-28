// What the Grid's cells say, for the parts that need it without drawing them.
import { heldUp, isBlocked, lateHeld } from './compute';
import { cellVal, depsText } from './cells';
import { cfOfKey } from './fields';
import type { GCol } from './gridCols';
import { XSL } from './core';
import { isGrp } from './grpDates';
import { statuses, stOf } from './statuses';
import type { Computed, Item, Plan } from './types';

/** A task's, milestone's or external's date and link flags, as [chip classes, words]. */
export function flagChips(C: Computed, it: Item): [string, string][] {
  const f = C.df[it.id] || {}, o: [string, string][] = [];
  if (isBlocked(it)) o.push(['chip late bad', 'Blocked']);
  else if (heldUp(C, it)) o.push(['chip late bad', 'Held by blocker']);
  if (f.od) o.push(['chip late', `Overdue ${f.od}d`]); else if (f.ls) o.push(['chip late', `Late start ${f.ls}d`]);
  if (f.rk && !f.od) o.push(['chip late rk', 'At risk']);
  if (lateHeld(C, it.id) && !f.od) o.push(['chip late rk', 'Held by overdue']);
  if (C.warn[it.id]) o.push(['chip late bad', 'Link conflict']);
  return o;
}

type Cols = readonly (GCol & { cw?: number })[];
/** About how wide text is in the Grid, in px. */
function width(t: string) {
  let w = 0;
  for (const c of t) w += 'iljtfrI.,:;\'|!()[] '.includes(c) ? 4.5 : 'mwMW@%—'.includes(c) ? 12 : c >= 'A' && c <= 'Z' ? 9.5 : 7.8;
  return w;
}
/** No cell is drawn wider (lists.css, .gt td), so a wider one settles its column. */
const FULL = 300;
/** A chip's or a status glyph's own width beside its words. */
const CHIP = 22;
/** Lines of text of these widths take, wrapped at w. */
const wrapped = (ws: number[], w: number) => { let n = 1, x = 0; for (const a of ws) { if (x && x + a > w) { n++; x = 0 } x += a } return n };

/** How tall a row is, in words: 'L' and the lines its labels wrap to, or 'N' and those of its note where notes are shown in
 * full. An estimate: rows alike in this are taken as equally tall until they are drawn. */
export function rowLook(it: Item, cols: Cols, wrap: boolean): string {
  const col = (k: string) => cols.find(c => c.k === k), lab = it.labels?.length ? col('labels') : undefined, note = wrap && it.notes ? col('notes') : undefined;
  const l = lab ? wrapped(it.labels!.map(t => CHIP + width(t)), (lab.cw ?? lab.w) - 16) : 1;
  const n = note ? it.notes.split('\n').reduce((n, t) => n + Math.max(1, Math.ceil(width(t) / ((note.cw ?? note.w) - 16))), 0) : 1;
  return n > l ? 'N' + n : 'L' + l;
}
/**
 * The row with the widest cell of each column whose width follows its content: drawn along with the ones on screen
 * they give every column the width it has with all rows drawn, so columns stay still as the page scrolls. px: how wide
 * text is as drawn, asked only about cells that may be the widest. change: the words of an item's Change cell.
 */
export function widest(S: Plan, C: Computed, items: readonly Item[], cols: Cols, px: (t: string, bold: boolean) => number, change: (id: string) => string[]): string[] {
  const L = statuses(S), rel = new Map(S.releases.map(r => [r.id, r.name])), out = new Set<string>();
  // The cell's words, and what is drawn beside them.
  const say = (it: Item, k: string): [words: string, more: number] => {
    const chips = (ts: readonly string[]): [string, number] => [ts.join(' '), ts.length * CHIP];
    if (k === 'parent') { const p = C.map[it.parent!]; return [p ? `${C.lbl[p.id]} ${p.name}` : '', 0] }
    if (k === 'status') return [isGrp(it) ? '' : it.type === 'task' ? stOf(L, it).name : it.type === 'ext' ? XSL[it.status] ?? '' : 'Reached', CHIP];
    if (k === 'rel') return [rel.get(it.type === 'task' ? C.relOf[it.id] ?? '' : it.rel) ?? '', 0];
    // Labels wrap, so the longest one counts.
    if (k === 'labels') return [(it.labels ?? []).reduce((a, b) => b.length > a.length ? b : a, ''), CHIP];
    if (k === 'flags') return isGrp(it) ? ['', 0] : chips(flagChips(C, it).map(f => f[1]));
    if (k === 'chg') return chips(change(it.id));
    if (k === 'deps') return [depsText(C, it), 0];
    if (k === 'notes') { const [a = '', more] = (it.notes ?? '').split('\n', 2); return [a, more === undefined ? 0 : 60] }
    const v = cellVal(C, L, it, k); return [cfOfKey(S, k)?.type === 'text' ? v.split('\n', 1)[0]! : v, 0];
  };
  for (const c of cols) {
    if (c.k === 'name' || c.k === 'kind' || c.cw) continue;
    // Less than the column's least width can't matter.
    let best = c.w - 20, id = '';
    for (const it of items) {
      const [t, more] = say(it, c.k); if (16 * t.length + more <= best || 1.3 * width(t) + more <= best) continue;
      const w = px(t, isGrp(it)) + more; if (w > best) { best = w; id = it.id } if (w > FULL) break;
    }
    if (id) out.add(id);
  }
  return [...out];
}
