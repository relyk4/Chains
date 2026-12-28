// The timeline's connection lines (#564, model/tlLines.ts): where each line runs for an end before and after its
// marker's date, what stands in for an end that isn't drawn, and which dates conflict.
import { describe, expect, test } from 'bun:test';
import { dn, norm } from '../src/model/core';
import { recalc, rowsVisible } from '../src/model/compute';
import { tlGeometry } from '../src/model/timeline';
import { tlLines } from '../src/model/tlLines';
import type { ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'gantt', relHide: null, relPage: null };
const dep = (id: string, type = 'FS', st = 'auto') => ({ id, type, lag: 0, st });
/** A plan with one feature F of `tasks`, drawn on the Days scale as the Gantt does. Rows: the Milestones and External
 * headings with their items, O, F, then the tasks. */
function draw(marks: object[], tasks: object[], o: { only?: boolean; col?: string[]; hide?: string[]; feat?: object } = {}) {
  const S = norm({ title: 'P', cal: { asof: '2026-03-02' }, tl: { zoom: 'days', only: !!o.only }, items: [...marks, { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o', ...o.feat },
    ...tasks.map(t => ({ type: 'task', name: 'T', parent: 'f', ...t }))] })!;
  const C = recalc(S, { ...V, flt: { hide: o.hide ?? [], compact: true } }).C, L = tlGeometry(S, C, rowsVisible(S, C, { col: new Set(o.col) }), 1400, 300, true, 42);
  const X = (d: string) => (dn(d)! - L.lo) * L.ppd, { lines, stubs } = tlLines(C, L);
  return {
    lines, stubs, C,
    /** The middle of a day, where a marker sits; a bar's left edge on its first day and right edge on its last. */
    at: (d: string) => X(d) + L.ppd / 2, from: X, to: (d: string) => X(d) + L.ppd,
    mid: (id: string) => L.ids.indexOf(id) * L.RH2 + L.RH2 / 2, top: (id: string) => L.ids.indexOf(id) * L.RH2,
    of: (task: string | null) => lines.find(l => l.task === task)!,
  };
}
const ms = (due: string, ...deps: object[]) => ({ id: 'm', type: 'ms', name: 'M', due, deps });
const ext = (due: string, more = {}) => ({ id: 'x', type: 'ext', name: 'X', due, status: 'pending', ...more });

describe('a milestone\'s lines', () => {
  test('from a task ending before its date: along the row, then one shared upright line up into the diamond', () => {
    const G = draw([ms('2026-03-20', dep('a'), dep('b'))], [{ id: 'a', startBy: '2026-03-04', due: '2026-03-10' }, { id: 'b', startBy: '2026-03-04', due: '2026-03-12' }]), x = G.at('2026-03-20');
    expect(G.of('a').d).toBe(`M${G.to('2026-03-10')},${G.mid('a')}H${x}`);
    expect(G.of('b').d).toBe(`M${G.to('2026-03-12')},${G.mid('b')}H${x}`);
    expect(G.of(null).d).toBe(`M${x},${G.mid('b')}V${G.mid('m') + 9}`);
    expect(G.lines.map(l => [l.task, l.arrow, l.late])).toEqual([['a', false, false], ['b', false, false], [null, true, false]]);
    expect(G.of('a').tip).toBe('M1 is achieved when 1.1.1 and 1.1.2 are done · 0 of 2 done');
  });
  test('from a task ending after its date: into the gap above the row and back, as a conflict', () => {
    const G = draw([ms('2026-03-10', dep('a'))], [{ id: 'a', startBy: '2026-03-04', due: '2026-03-12' }]), x = G.at('2026-03-10'), r = G.to('2026-03-12');
    expect(G.of('a').d).toBe(`M${r},${G.mid('a')}H${r + 8}V${G.top('a')}H${x}`);
    expect(G.of(null).d).toBe(`M${x},${G.top('a')}V${G.mid('m') + 9}`);
    expect(G.of('a').late && G.of(null).late).toBe(true);
    expect(G.of('a').tip).toBe('Conflict: 1.1.1 is planned to finish Mar 12, but M1 is due Mar 10');
  });
  test('a milestone placed under its tasks takes its line from above', () => {
    const G = draw([], [{ id: 'a', due: '2026-03-10' }, { ...ms('2026-03-20', dep('a')), parent: 'f' }]);
    expect(G.of(null).d).toBe(`M${G.at('2026-03-20')},${G.mid('a')}V${G.mid('m') - 9}`);
  });
  test('a task done late is no conflict: nothing is left to wait for', () => {
    const G = draw([ms('2026-03-10', dep('a'))], [{ id: 'a', due: '2026-03-12', status: 'done', doneOn: '2026-03-12' }]);
    expect(G.lines.some(l => l.late)).toBe(false);
  });
});

describe('an external\'s lines', () => {
  const one = (due: string, type: string, t: object, more = {}) => draw([ext(due, more)], [{ id: 'a', deps: [dep('x', type)], ...t }]);
  const T = { startBy: '2026-03-10', due: '2026-03-14' };
  test('start ahead: down, then right into the bar\'s start', () => {
    const G = one('2026-03-06', 'FS', T), x = G.at('2026-03-06');
    expect(G.of(null).d).toBe(`M${x},${G.mid('x') + 7}V${G.mid('a')}`);
    expect(G.of('a').d).toBe(`M${x},${G.mid('a')}H${G.from('2026-03-10')}`);
    expect(G.of('a')).toMatchObject({ arrow: true, late: false, tip: '1.1.1 can\'t start until X1 is delivered (expected Mar 6)' });
  });
  test('start behind: along the gap above the row, then into the start from the left, as a conflict', () => {
    const G = one('2026-03-12', 'FS', T), x = G.at('2026-03-12'), l = G.from('2026-03-10');
    expect(G.of(null).d).toBe(`M${x},${G.mid('x') + 7}V${G.top('a')}`);
    expect(G.of('a').d).toBe(`M${x},${G.top('a')}H${l - 10}V${G.mid('a')}H${l}`);
    expect(G.of('a')).toMatchObject({ late: true, tip: 'Conflict: 1.1.1 is planned to start Mar 10, but X1 is expected Mar 12' });
  });
  test('expected the day the task starts: stepped round, but no conflict', () => {
    const G = one('2026-03-10', 'FS', T);
    expect(G.of('a').d).toContain('V');
    expect(G.of('a').late).toBe(false);
  });
  test('finish ahead: along the gap to past the end, then into it from the right', () => {
    const G = one('2026-03-06', 'FF', T), x = G.at('2026-03-06'), r = G.to('2026-03-14');
    expect(G.of('a').d).toBe(`M${x},${G.top('a')}H${r + 10}V${G.mid('a') + 4}H${r}`);
    expect(G.of('a')).toMatchObject({ late: false, tip: '1.1.1 can\'t finish until X1 is delivered (expected Mar 6)' });
  });
  test('finish behind: straight into the end from the right, as a conflict', () => {
    const G = one('2026-03-20', 'FF', T);
    expect(G.of('a').d).toBe(`M${G.at('2026-03-20')},${G.mid('a') + 4}H${G.to('2026-03-14')}`);
    expect(G.of('a')).toMatchObject({ late: true, tip: 'Conflict: 1.1.1 is planned to finish Mar 14, but X1 is expected Mar 20' });
  });
  test('delivered: from the delivered marker, never a conflict', () => {
    const G = one('2026-03-06', 'FS', T, { status: 'delivered', doneOn: '2026-03-12' });
    expect(G.of(null).d.startsWith(`M${G.at('2026-03-12')},`)).toBe(true);
    expect(G.of('a')).toMatchObject({ late: false, tip: '1.1.1 can start: X1 was delivered Mar 12' });
  });
  test('a link set on the feature reaches each of its tasks', () => {
    const G = draw([ext('2026-03-06')], [{ id: 'a', ...T }, { id: 'b', ...T }], { feat: { deps: [dep('x')] } });
    expect(G.lines.map(l => l.task)).toEqual(['a', 'b', null]);
  });
  test('links between tasks are not drawn', () => {
    expect(draw([], [{ id: 'a', ...T }, { id: 'b', ...T, deps: [dep('a')] }]).lines).toEqual([]);
  });
});

describe('ends that aren\'t drawn', () => {
  const T = { startBy: '2026-03-10', due: '2026-03-14' };
  test('a task with no dates: a stub on its own row, or at the marker with Dated items only', () => {
    const own = draw([ms('2026-03-20', dep('a'))], [{ id: 'a' }]);
    expect(own.stubs.map(s => [s.y, s.side, s.ends.map(e => [e.id, e.txt])])).toEqual([[own.mid('a'), 'L', [['a', '1.1.1 (no dates)']]]]);
    expect(own.of(null).d).toBe(`M${own.at('2026-03-20')},${own.mid('a')}V${own.mid('m') + 9}`);
    const G = draw([ms('2026-03-20', dep('a'))], [{ id: 'a' }], { only: true });
    expect(G.stubs.map(s => [s.y, s.ends[0]!.txt])).toEqual([[G.mid('m'), '1.1.1 (no dates)']]);
  });
  test('tasks in a collapsed feature: one stub at the marker, the ends past two counted', () => {
    const G = draw([ext('2026-03-06')], ['a', 'b', 'c'].map(id => ({ id, ...T, deps: [dep('x')] })), { col: ['f'] });
    expect(G.stubs.map(s => [s.y, s.side, s.ends.map(e => e.txt), s.more.map(e => e.txt)])).toEqual([[G.mid('x'), 'R', ['1.1.1 (hidden)', '1.1.2 (hidden)'], ['1.1.3 (hidden)']]]);
    expect(G.lines.length).toBe(1);
  });
  test('a marker the filter hides, or one with no date: a stub at the task\'s end it connects to', () => {
    const hid = draw([ms('2026-03-20', dep('a'), dep('b')), ext('2026-03-06', { status: 'delivered' })], [{ id: 'a', ...T, status: 'done', deps: [dep('x')] }, { id: 'b', ...T, deps: [dep('x')] }], { hide: ['done'] });
    expect(hid.stubs.map(s => [s.y, s.side, s.ends[0]!.txt])).toEqual([[hid.mid('m'), 'L', '1.1.1 (hidden)'], [hid.mid('b'), 'L', 'X1 (hidden)']]);
    const none = draw([ms('', dep('a')), ext('')], [{ id: 'a', ...T, deps: [dep('x', 'FF')] }]);
    expect(none.stubs.map(s => [s.side, s.ends[0]!.txt])).toEqual([['R', 'M1 (no dates)'], ['R', 'X1 (no dates)']]);
    const [m, x] = none.stubs;
    expect(x!.x).toBeGreaterThan(m!.x + 50);
  });
  test('a collapsed Milestones section keeps its lines, from its one row', () => {
    const G = draw([ms('2026-03-20', dep('a'))], [{ id: 'a', ...T }], { col: ['__ms'] });
    expect(G.of(null).d).toBe(`M${G.at('2026-03-20')},${G.mid('a')}V${G.mid('__ms') + 9}`);
  });
});
