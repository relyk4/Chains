// A new release's default name (#615): the number after the highest R number in use, not the count.
import { expect, test } from 'bun:test';
import { nextRelName } from '../src/model/core';

const rs = (...ns: string[]) => ns.map(name => ({ name }));

test('after R0, R1 and R2 comes R3, not R4', () => {
  expect(nextRelName(rs('R0 Foundations', 'R1 Ingest MVP', 'R2 Scale'))).toBe('R3');
});
test('with R1 deleted from R1, R2, R3 the next is R4, never a second R3', () => {
  expect(nextRelName(rs('R2', 'R3'))).toBe('R4');
});
test('names without an R number are skipped; an empty plan starts at R1', () => {
  expect(nextRelName(rs('Beta', 'r7 late', 'Release 9', 'R12x'))).toBe('R8');
  expect(nextRelName([])).toBe('R1');
});
