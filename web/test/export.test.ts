import { expect, test } from 'bun:test';
import { csvText } from '../src/model/export';

test('csvText guards formulas and quotes cells', () => {
  expect(csvText([['=HYPERLINK("x")', '+1', '@a', '-2+3', '-4.5', '- note', 'a,b', null, 3], ['x']], '\r\n'))
    .toBe(`"'=HYPERLINK(""x"")",'+1,'@a,'-2+3,-4.5,- note,"a,b",,3\r\nx`);
});
