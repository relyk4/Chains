import { expect, test } from 'bun:test';
import type { KeyboardCoordinateGetter } from '@dnd-kit/core';
import { gridKeys } from '../src/ui/dnd';

// Three columns: a and b are wide, c sits beside b, d is on the last row.
const at = (left: number, top: number, width: number) => ({ left, top, width, height: 100, right: left + width, bottom: top + 100 });
const RECTS = new Map([['a', at(0, 0, 200)], ['b', at(0, 110, 200)], ['c', at(210, 110, 100)], ['d', at(0, 220, 200)]]);

/** Where the arrow sends card c while it is over `over`: the place whose centre the carried card then sits on. */
function step(code: string, over: string): string | undefined {
  const ctx = { active: { id: 'c', data: { current: { sortable: { items: ['a', 'b', 'c', 'd'] } } } }, over: { id: over }, collisionRect: RECTS.get('c'), droppableRects: RECTS };
  const p = gridKeys({ code, preventDefault: () => undefined } as KeyboardEvent, { context: ctx } as unknown as Parameters<KeyboardCoordinateGetter>[1]);
  return p ? [...RECTS].find(([, r]) => r.left + r.width / 2 === p.x + 50 && r.top + 50 === p.y + 50)?.[0] : undefined;
}

test('arrow keys move a dashboard widget one place, whatever the widths (#684)', () => {
  expect(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].map(k => step(k, 'c'))).toEqual(['d', 'd', 'b', 'b']);
  expect([step('ArrowDown', 'd'), step('ArrowUp', 'a'), step('KeyX', 'c')]).toEqual([undefined, undefined, undefined]);
});
