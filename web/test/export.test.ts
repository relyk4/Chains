import { expect, test } from 'bun:test';
import { csvText, xmlSafe } from '../src/model/export';

test('csvText guards formulas and quotes cells', () => {
  expect(csvText([['=HYPERLINK("x")', '+1', '@a', '-2+3', '-4.5', '- note', 'a,b', null, 3], ['x']], '\r\n'))
    .toBe(`"'=HYPERLINK(""x"")",'+1,'@a,'-2+3,-4.5,- note,"a,b",,3\r\nx`);
});

test('xmlSafe drops the characters XML forbids and keeps the rest', () => {
  expect(xmlSafe('a\u0001b\u000Bc\u0000d\uFFFEe\uD800f')).toBe('abcdef');
  expect(xmlSafe('tab\there\nline\r · café 😀 \uE000')).toBe('tab\there\nline\r · café 😀 \uE000');
});
