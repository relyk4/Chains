// Where an arrow key sends an item picked up by its grip (#610, #684).
import { describe, expect, test } from 'bun:test';
import { listStep, nextPlace, placed, type Box, type Groups, type Place } from '../src/ui/dndKeys';

const box = (left: number, top: number, w = 100, h = 100): Box => ({ left, top, right: left + w, bottom: top + h });
/** Two slices of three features; the middle cell of the first is empty. */
const G: Groups = { a1: ['x', 'y', 'z'], b1: [], c1: ['p'], a2: ['q'], b2: ['r', 's'], c2: [] };
const CELLS = new Map(Object.keys(G).map(k => [k, box('abc'.indexOf(k[0]!) * 100, (+k[1]! - 1) * 100)]));
const go = (group: string, at: number, code: string): Place | null => nextPlace(G, { group, at }, code, CELLS);

describe('nextPlace', () => {
  test('left and right go to the cell beside it, an empty one too, never past it', () => {
    expect(go('a1', 0, 'ArrowRight')).toEqual({ group: 'b1', at: 0 });
    expect(go('a1', 2, 'ArrowRight')).toEqual({ group: 'b1', at: 0 });
    expect(go('c1', 0, 'ArrowLeft')).toEqual({ group: 'b1', at: 0 });
  });
  test('sideways it stays as far down as the other cell has room for', () => {
    expect(nextPlace(G, { group: 'a1', at: 1 }, 'ArrowRight', new Map([...CELLS].filter(([k]) => k !== 'b1')))).toEqual({ group: 'c1', at: 1 });
  });
  test('up and down go a place at a time, then into the next slice at the near end', () => {
    expect(go('a1', 0, 'ArrowDown')).toEqual({ group: 'a1', at: 1 });
    expect(go('a1', 2, 'ArrowDown')).toEqual({ group: 'a2', at: 0 });
    expect(go('b1', 0, 'ArrowDown')).toEqual({ group: 'b2', at: 0 });
    expect(go('a2', 0, 'ArrowUp')).toEqual({ group: 'a1', at: 3 });
  });
  test('between containers with no order of their own, every arrow goes to another one, at its end', () => {
    const to = (at: number, code: string) => nextPlace(G, { group: 'a1', at }, code, CELLS, false);
    expect([to(0, 'ArrowDown'), to(1, 'ArrowUp'), to(0, 'ArrowRight')]).toEqual([{ group: 'a2', at: 1 }, null, { group: 'b1', at: 0 }]);
  });
  test('nowhere to go at the edges, or for another key', () => {
    expect([go('a1', 0, 'ArrowLeft'), go('a1', 0, 'ArrowUp'), go('c2', 0, 'ArrowRight'), go('c2', 0, 'ArrowDown'), go('a1', 0, 'KeyX')])
      .toEqual([null, null, null, null, null]);
  });
  test('between containers of different widths and heights, the one level with it', () => {
    // A narrow collapsed column between two wide ones, then a full-width section under them all.
    const boxes = new Map([['a1', box(0, 0, 280, 900)], ['b1', box(288, 0, 44, 900)], ['c1', box(340, 0, 280, 900)], ['a2', box(0, 908, 620, 40)]]);
    expect(nextPlace(G, { group: 'a1', at: 0 }, 'ArrowRight', boxes)?.group).toBe('b1');
    expect(nextPlace(G, { group: 'c1', at: 0 }, 'ArrowDown', boxes)?.group).toBe('a2');
  });
});

test('there and back puts the lists as they were', () => {
  const there = placed(G, 'x', { group: 'b1', at: 0 });
  expect([there.a1, there.b1]).toEqual([['y', 'z'], ['x']]);
  expect(placed(there, 'x', { group: 'a1', at: 0 })).toEqual(G);
});

test('in one list only the keys along it move an item; a wrapping grid takes all four, one place each', () => {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'KeyX'];
  expect((['x', 'y', 'grid'] as const).map(a => keys.map(k => listStep(k, a)))).toEqual([[1, 0, -1, 0, 0], [0, 1, 0, -1, 0], [1, 1, -1, -1, 0]]);
});
