// The Grid's cells against the reviewed column by type matrix (#565), and the rules that sit on top of it.
import { expect, test } from 'bun:test';
import { GCOLS } from '../src/model/gridCols';
import { cellEditable, cellMode, whyNone } from '../src/model/gridEdit';
import { mk } from '../src/model/core';
import { MATRIX, TYPES } from './gridMatrix';

/** Columns whose editing comes with the row changes (Type, Parent). */
const LATER = new Set(['kind', 'parent']);
const cols = Object.keys(MATRIX).filter(k => !LATER.has(k));

test('every Grid column is in the matrix, and every cell does what the matrix says', () => {
  expect(GCOLS.map(c => c.k).filter(k => !MATRIX[k])).toEqual([]);
  for (const k of cols) expect([k, ...TYPES.map(t => cellMode(t, k))]).toEqual([k, ...TYPES.map(t => MATRIX[k]![t])]);
});
test('a cell is editable exactly where the matrix says edit, and never in a plan that is view only for you', () => {
  for (const k of cols) for (const t of TYPES) {
    const it = mk('a', t, null, 'A');
    expect([k, t, cellEditable(it, k, false)]).toEqual([k, t, MATRIX[k]![t] === 'edit']);
    expect(cellEditable(it, k, true)).toBe(false);
  }
});
test('a cell that does not apply says why, and no other cell does', () => {
  for (const k of cols) for (const t of TYPES) expect([k, t, whyNone(t, k) !== '']).toEqual([k, t, MATRIX[k]![t] === 'none']);
  expect(whyNone('ms', 'startBy')).toBe('Milestones have one date: Target end');
});
test('a custom field is editable on every kind; a followed external keeps its status, dates and step', () => {
  for (const t of TYPES) expect(cellEditable(mk('a', t, null, 'A'), 'cf:x', false)).toBe(true);
  const x = { ...mk('x', 'ext', null, 'X'), xref: { plan: 'p', item: 'i' } };
  expect(['status', 'due', 'doneOn', 'step', 'owner', 'startBy'].map(k => cellEditable(x, k, false))).toEqual([false, false, false, false, true, true]);
});
