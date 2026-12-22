import { expect, test } from 'bun:test';
import { csvText, exportText, xmlSafe } from '../src/model/export';
import { norm, sample } from '../src/model/core';

test('the plan file holds the whole plan (#658)', () => {
  const S = norm({ ...sample(), decisions: [{ id: 'd1', title: 'Use the vendor feed' }], raid: [{ id: 'r1', title: 'Feed is late' }],
    roadmap: { lanes: [{ id: 'l1', name: 'Platform' }] }, statuses: [{ id: 'todo', name: 'Backlog', cat: 'todo' }, { id: 'rev', name: 'In Review', cat: 'doing' }, { id: 'done', name: 'Done', cat: 'done' }],
    filters: [{ id: 'f1', name: 'Mine', q: 'owner:jo' }], gridViews: [{ id: 'v', name: 'V', cols: [] }] })!;
  for (const k of ['decisions', 'raid', 'roadmap', 'statuses', 'filters', 'gridViews'] as const) expect(S[k]).toBeDefined();
  expect(norm(JSON.parse(exportText(S)))).toEqual(S);
});

test('csvText guards formulas and quotes cells', () => {
  expect(csvText([['=HYPERLINK("x")', '+1', '@a', '-2+3', '-4.5', '- note', 'a,b', null, 3], ['x']], '\r\n'))
    .toBe(`"'=HYPERLINK(""x"")",'+1,'@a,'-2+3,-4.5,- note,"a,b",,3\r\nx`);
});

test('xmlSafe drops the characters XML forbids and keeps the rest', () => {
  expect(xmlSafe('a\u0001b\u000Bc\u0000d\uFFFEe\uD800f')).toBe('abcdef');
  expect(xmlSafe('tab\there\nline\r · café 😀 \uE000')).toBe('tab\there\nline\r · café 😀 \uE000');
});
