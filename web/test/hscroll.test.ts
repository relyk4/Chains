// Sideways reveal on focus (#344): only focus without a press slides the view, so a press on a Gantt bar or a cell
// doesn't move it under the pointer.
import { describe, expect, test } from 'bun:test';
import { focusTarget } from '../src/state/hsfocus';

/** Just enough of an Element for focusTarget: its own closest() over a parent chain. */
function el(tag: string, cls = '', parent: El | null = null): El {
  const e: El = { tag, cls, parent, closest: (sel: string) => { for (let x: El | null = e; x; x = x.parent) if (sel.split(',').some(s => s === x.tag || s === '.' + x.cls)) return x; return null } };
  return e;
}
interface El { tag: string; cls: string; parent: El | null; closest: (s: string) => El | null }
const box = el('div'), row = el('tr', '', box), td = el('td', '', row), inp = el('input', '', td), hsb = el('div', 'hsb', box);
const T = (tg: El, down: boolean) => focusTarget(box, tg, down);

describe('focusTarget', () => {
  test('keyboard focus inside a cell reveals the cell', () => { expect(T(inp, false)).toBe(td) });
  test('focus that comes with a press reveals nothing', () => { expect(T(inp, true)).toBeNull() });
  test('the box itself, its scrollbar and the whole table reveal nothing', () => { for (const e of [box, hsb, el('table', 'gt', box)]) expect(T(e, false)).toBeNull() });
});
