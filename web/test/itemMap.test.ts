import { expect, test } from 'bun:test';
import { norm, sample } from '../src/model/core';
import { recalc } from '../src/model/compute';
import { itemRows, MAP_ROWS } from '../src/model/itemMap';
import type { ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null };
const S = norm(sample())!, { C } = recalc(S, V), by = (l: string) => S.items.find(i => C.lbl[i.id] === l)!;
const got = (l: string, whole: boolean, all = true) => { const r = itemRows(S, C, by(l), whole, all ? Infinity : MAP_ROWS); return { ...r, rows: r.rows.map(n => C.lbl[n.id]!) } };

test('direct links are the item, what it waits on and what waits on it, in the map\'s order', () => {
  const r = got('1.3.2', false);
  expect(r.rows).toEqual(['X3', '1.2.2', '1.3.1', '1.3.2', '1.3.3', '2.1.2']);
  // Only the steps those rows span.
  expect(r.steps).toEqual([2, 3, 4, 5]);
});
test('the whole chain has everything upstream and downstream, and the counts are the same in both views', () => {
  const near = got('1.3.2', false), r = got('1.3.2', true);
  expect(r.rows).toHaveLength(1 + r.up + r.down);
  expect([near.up, near.down]).toEqual([r.up, r.down]);
  expect(near.rows.every(x => r.rows.includes(x))).toBe(true);
  expect(r.rows.length).toBeLessThan(C.order.length + C.mss.length + C.exts.length);
});
test('a feature stands for its tasks, linked to each other or not', () => {
  const r = got('1.3', false);
  expect(r.rows.filter(x => x.startsWith('1.3.'))).toEqual(['1.3.1', '1.3.2', '1.3.3', '1.3.4']);
  expect(r.rows).toContain('X3');
});
test('a milestone and an external show with what they are linked to', () => {
  expect(got('M4', false).rows).toEqual(['M4', '2.1.4', '2.2.2', '3.2.1']);
  expect(got('X3', false).rows).toContain('1.3.2');
});
test('a long chain is cut to the item and its direct links first, and says how many it leaves out', () => {
  const cut = got('1.3.2', true, false), all = got('1.3.2', true);
  expect(cut.rows).toHaveLength(MAP_ROWS);
  expect(cut.more).toBe(all.rows.length - MAP_ROWS);
  for (const x of got('1.3.2', false).rows) expect(cut.rows).toContain(x);
});
test('a feature with more tasks than fit still shows what it is linked to, and the tasks that link to it', () => {
  const S4 = structuredClone(S), f = by('1.3').id, t = S4.items.find(i => i.id === by('1.3.1').id)!;
  for (let k = 0; k < 16; k++) S4.items.splice(S4.items.indexOf(t), 0, { ...structuredClone(t), id: 'x' + k, name: 'Extra ' + k, deps: [] });
  const { C: C4 } = recalc(S4, V), r = itemRows(S4, C4, S4.items.find(i => i.id === f)!, false, MAP_ROWS), ids = r.rows.map(n => n.id);
  expect(ids).toHaveLength(MAP_ROWS);
  for (const l of ['X3', '1.2.2', '1.3.2', '1.3.3', 'M3']) expect(ids).toContain(by(l).id);
});
test('a filter or collapsed row on the plan\'s map hides nothing here', () => {
  const S2 = structuredClone(S); for (const i of S2.items) if (i.type === 'feat' || i.type === 'obj') i.collapsed = true; S2.msCollapsed = true;
  const { C: C2 } = recalc(S2, { ...V, flt: { hide: ['todo', 'doing', 'done'], compact: true } });
  expect(itemRows(S2, C2, S2.items.find(i => i.id === by('1.3.2').id)!, false, Infinity).rows.map(n => n.id)).toEqual(itemRows(S, C, by('1.3.2'), false, Infinity).rows.map(n => n.id));
});
test('an item with no links is its own row', () => {
  const S3 = structuredClone(S), t = S3.items.find(i => i.id === by('1.3.2').id)!; for (const i of S3.items) i.deps = [];
  const { C: C3 } = recalc(S3, V), r = itemRows(S3, C3, t, true, MAP_ROWS);
  expect(r).toMatchObject({ rows: [t], more: 0, up: 0, down: 0 });
  expect(r.steps).toHaveLength(1);
});
