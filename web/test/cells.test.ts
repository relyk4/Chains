// Writing Grid cells from text (#565, model/cells.ts): what a paste or fill puts in, what it refuses, and in what order.
import { expect, test } from 'bun:test';
import { blockText, parseBlock, toText, tryCells } from '../src/model/cells';
import { compute } from '../src/model/compute';
import { norm } from '../src/model/core';

const S = () => norm({ version: 3, name: 'P', base: '', releases: [{ id: 'r1', name: 'Fall' }], order: ['o'], collapsed: [], items: [
  { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', parent: 'o', name: 'F' }, { id: 'g', type: 'feat', parent: 'o', name: 'G' },
  { id: 'a', type: 'task', parent: 'f', name: 'A' }, { id: 'b', type: 'task', parent: 'f', name: 'B', startBy: '2030-01-10', due: '2030-02-10' }, { id: 'c', type: 'task', parent: 'f', name: 'C' },
  { id: 'm', type: 'ms', name: 'M' }] })!;
const put = (id: string, k: string, t: string) => ({ id, k, t });

test('a block survives the clipboard, with tabs, lines and quotes inside its cells', () => {
  const b = [['a', 'two\nlines', ''], ['tab\there', 'say "hi"', 'x']];
  expect(parseBlock(blockText(b))).toEqual(b); expect(parseBlock('5" pipe\t"open\r\nx\ty\r\n')).toEqual([['5" pipe', '"open'], ['x', 'y']]);
});
test('names go in as the ids they stand for, and read back the same', () => {
  const s = S(), r = tryCells(s, [put('a', 'status', 'done'), put('a', 'rel', 'fall'), put('a', 'parent', '1.2 G'), put('m', 'status', 'Reached')], undefined);
  expect(r.no).toEqual([]); expect(r.ok.map(x => x.v).sort()).toEqual(['done', 'done', 'g', 'r1']);
  const C = compute(s); expect([toText(s, C, C.map['b']!, 'parent'), toText(s, C, C.map['b']!, 'kind'), toText(s, C, C.map['b']!, 'rel')]).toEqual(['1.1 F', 'Task', '']);
});
test('cells that need each other go in whichever way round they were pasted', () => {
  const r = tryCells(S(), [put('b', 'startBy', '2030-05-01'), put('b', 'due', '2030-06-01'), put('a', 'doneOn', '2020-03-02'), put('a', 'startedOn', '2020-03-01'), put('a', 'status', 'Done')], undefined);
  expect(r.no).toEqual([]); expect(r.ok.map(x => x.k).sort()).toEqual(['doneOn', 'due', 'startBy', 'startedOn', 'status']);
});
test('what can\'t go in is named with why, and the plan passed in is untouched', () => {
  const s = S(), was = JSON.stringify(s), why = (id: string, k: string, t: string) => tryCells(s, [put(id, k, t)], undefined).no[0]?.why ?? '';
  expect(why('a', 'sp', '1.3')).toContain('halves'); expect(why('a', 'due', 'someday')).not.toBe(''); expect(why('b', 'due', '2029-01-01')).not.toBe('');
  expect(why('a', 'status', 'Nope')).toContain('Nope'); expect(why('a', 'rel', 'Nope')).toContain('Nope'); expect(why('a', 'parent', '1')).toContain("can't go in");
  expect(why('a', 'kind', 'Milestone')).toContain('Type'); expect(why('f', 'status', 'Done')).toContain('worked out'); expect(why('m', 'startBy', '2030-01-01')).not.toBe(''); expect(why('m', 'startBy', '')).toBe('');
  expect(JSON.stringify(s)).toBe(was);
});
test('two pasted dependencies can\'t make a loop between them', () => {
  const r = tryCells(S(), [put('a', 'deps', '1.1.2'), put('b', 'deps', '1.1.1')], undefined);
  expect(r.ok.map(x => x.id)).toEqual(['a']); expect(r.no.map(x => x.id)).toEqual(['b']);
});
