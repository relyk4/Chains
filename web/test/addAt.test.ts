// Right-click Add › Above or Below (#219): the new row lands right next to the clicked one, the milestones and externals
// placed around it (#175) keep their rows, and in priority rows it takes the next rank.
import { describe, expect, test } from 'bun:test';
import { norm, sample } from '../src/model/core';
import { compute, recalc, rowsVisible } from '../src/model/compute';
import { placeMark } from '../src/model/items';
import { addSpot, newItem } from '../src/model/addAt';
import type { ItemType, Plan, ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null };
const calc = (S: Plan) => recalc(S, V).C;
function plan() {
  const S = norm(sample())!, ids = Object.fromEntries(Object.entries(calc(S).code).map(([i, c]) => [c, i]));
  const code = (id: string) => ids.new === id ? 'new' : Object.entries(ids).find(([, i]) => i === id)?.[0] ?? id;
  /** Adds a t Above or Below the row coded c, as the menu does; the new row reads "new". */
  const add = (c: string, t: ItemType, below: boolean, prio = false) => {
    const s = addSpot(calc(S), ids[c]!, t, below, prio); if ('no' in s) return s.no;
    const it = newItem(t); ids.new = it.id; S.items.push(it); s.put(S, compute(S), it.id); return s.ph;
  };
  return { S, id: (c: string) => ids[c]!, add, rows: (prio = false) => rowsVisible(S, calc(S), { prio }).map(r => code(r.id)) };
}
const around = (l: string[], c: string) => l.slice(l.indexOf(c) - 1, l.indexOf(c) + 2);

describe('Add › Above or Below a row (#219)', () => {
  test('a task below a task goes between it and the milestones placed after it', () => {
    const { S, id, add, rows } = plan();
    placeMark(S, calc(S), id('M6'), id('1.2'), 2);
    expect(add('1.2.2', 'task', true)).toBe('between 1.2.2 and M6');
    expect(rows().slice(rows().indexOf('1.2.2'), rows().indexOf('1.2.3') + 1)).toEqual(['1.2.2', 'new', 'M6', '1.2.3']);
  });

  test('a task above an external at the end of a feature goes right above it, which stays last', () => {
    const { add, rows } = plan();
    expect(around(rows(), 'X5')).toEqual(['1.2.3', 'X5', '1.3']);
    add('X5', 'task', false);
    expect(rows().slice(rows().indexOf('1.2.3'), rows().indexOf('1.3'))).toEqual(['1.2.3', 'new', 'X5']);
  });

  test('a feature above a task goes before its feature; a milestone below a feature row goes first in it', () => {
    const { add, rows } = plan();
    add('1.2.2', 'feat', false);
    expect(around(rows(), 'new')).toEqual(['1.1.3', 'new', '1.2']);
    const p = plan();
    p.add('1.2', 'ms', true);
    expect(around(p.rows(), 'new')).toEqual(['1.2', 'new', '1.2.1']);
  });

  test('what can only go inside a row is refused above it', () => {
    const { add } = plan();
    expect(add('1.2', 'task', false)).toBe('Tasks go inside a feature. Use Below to add one first in 1.2');
    expect(add('1', 'feat', false)).toBe('Features go inside an objective. Use Below to add one first in 1');
    expect(add('M1', 'ext', true)).toBe("External items can't go in the Milestones section");
  });

  test('in priority rows a task below a ranked task takes the next rank, in its feature', () => {
    const { S, id, add, rows } = plan(), r = calc(S).rank[id('1.2.2')]!;
    expect(add('1.2.2', 'task', true, true)).toBe(`at priority ${r + 1}, in 1.2`);
    expect(around(rows(true), 'new')).toEqual(['1.2.2', 'new', '3.1.1']);
    expect(S.items.find(i => i.id === S.prio[r])!.parent).toBe(id('1.2'));
    expect(add('1.2.2', 'ms', true, true)).toBe('Switch to Breakdown rows to add this here');
  });
});
