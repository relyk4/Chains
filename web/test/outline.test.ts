// The list an objective links plan items from (#643): every kind of item, not only tasks.
import { expect, test } from 'bun:test';
import { compute } from '../src/model/compute';
import { norm } from '../src/model/core';
import { outline, outlineLabel } from '../src/model/outline';

test('every item is listed once with what it is, milestones and externals first', () => {
  const C = compute(norm({ title: 'P', items: [
    { id: 'o', type: 'obj', name: 'Goal' }, { id: 'f', type: 'feat', parent: 'o', name: 'Checkout' }, { id: 't', type: 'task', parent: 'f', name: 'Build' },
    { id: 'm', type: 'ms', name: 'Beta' }, { id: 'mf', type: 'ms', parent: 'f', name: 'Demo' }, { id: 'x', type: 'ext', name: 'Vendor' },
  ] })!);
  const list = outline(C);
  expect(list.map(i => i.id).slice(-3)).toEqual(['o', 'f', 't']);
  expect(list.map(i => i.id).slice(0, 3).sort()).toEqual(['m', 'mf', 'x']);
  expect(list.map(i => outlineLabel(C, i)).slice(-3)).toEqual(['1 Goal · Objective', '1.1 Checkout · Feature', '1.1.1 Build']);
  expect(outlineLabel(C, C.map.x!)).toEndWith('Vendor · External dependency');
});
