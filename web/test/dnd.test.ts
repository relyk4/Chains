// What a Board card dragged between columns is over (#579): the column under the pointer, even an empty or collapsed
// one beside a column of cards. Rects are the sample plan's Board at 1440x900 with Blocked emptied.
import { describe, expect, test } from 'bun:test';
import type { ClientRect, CollisionDetection, DroppableContainer, UniqueIdentifier } from '@dnd-kit/core';
import { groupCollision } from '../src/ui/dnd';

type Args = Parameters<CollisionDetection>[0];
const rect = (left: number, top: number, width: number, height: number): ClientRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height });
/** A column's own drop zone, or a card in a column (dnd-kit's sortable data names its column). */
const zone = (col: string, r: ClientRect) => ({ id: 'dnd-group:' + col, r, data: { group: col } });
const card = (id: string, col: string, i: number, n: number, r: ClientRect) =>
  ({ id, r, data: { sortable: { containerId: col, index: i, items: Array<string>(n) } } });

const COL = { doing: 556, blocked: 848, done: 1140 }, TOP = 286, W = 284, H = 891;
const cards = (col: keyof typeof COL, ids: string[]) =>
  ids.map((id, i) => card(id, col, i, ids.length, rect(COL[col] + 5, TOP + 5 + i * 89, 274, 85)));
function board(collapsed: boolean) {
  const blocked = collapsed ? rect(COL.blocked, TOP, 44, H) : rect(COL.blocked, TOP, W, H);
  return [
    zone('doing', rect(COL.doing, TOP, W, H)), zone('blocked', blocked), zone('done', rect(COL.done, TOP, W, H)),
    ...cards('doing', ['1.3.1', '1.2.2', '3.1.1', '2.1.3', '3.1.3']),
    ...cards('done', ['1.1.1', '1.1.2', '1.1.3', '1.2.1']),
  ];
}
/** 3.1.3, picked up 137px from its left and 60px from its top, with the pointer at x, y. */
function over(x: number, y: number | null, collapsed = false) {
  const all = board(collapsed), pointer = y === null ? null : { x, y }, py = y ?? TOP + 16;
  const droppableContainers: DroppableContainer[] = all.map(d =>
    ({ id: d.id, key: d.id, data: { current: d.data }, disabled: false, node: { current: null }, rect: { current: d.r } }));
  const args: Args = {
    active: { id: '3.1.3', data: { current: {} }, rect: { current: { initial: null, translated: null } } },
    collisionRect: rect(x - 137, py - 60, 274, 85),
    droppableRects: new Map<UniqueIdentifier, ClientRect>(all.map(d => [d.id, d.r])),
    droppableContainers, pointerCoordinates: pointer,
  };
  return groupCollision(args)[0]?.id;
}

describe('groupCollision', () => {
  test('a card dropped near the top of an empty column lands there, not on the next column\'s top card', () => {
    expect(over(990, 302)).toBe('dnd-group:blocked');
  });
  test('in the middle of the empty column too', () => { expect(over(990, 700)).toBe('dnd-group:blocked') });
  test('a collapsed column\'s strip takes the drop', () => { expect(over(870, 362, true)).toBe('dnd-group:blocked') });
  test('over a column with cards, the nearest card in that column', () => {
    expect(over(1282, 440)).toBe('1.1.2');
    expect(over(698, 302)).toBe('1.3.1');
  });
  test('without a pointer (a keyboard drag), the nearest corners as before', () => { expect(over(1282, null)).toBe('1.1.1') });
});
