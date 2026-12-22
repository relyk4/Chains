// A typed number (#584): out of range or off the step is refused, never changed to fit.
import { expect, test } from 'bun:test';
import { numIn } from '../src/model/numText';

test('a number in range and on its step is taken as typed', () => {
  expect([numIn('0', 0, 999, 0.5), numIn('12.5', 0, 999, 0.5), numIn(' 999 ', 0, 999, 0.5), numIn('100', 1, 100), numIn('0.07', 0, 1e9, 0.01)]).toEqual([0, 12.5, 999, 100, 0.07]);
});
test('out of range, off the step, blank or not a number is refused, not clamped', () => {
  for (const [s, min, max, step] of [['-3', 0, 999, 0.5], ['1000', 0, 999, 0.5], ['1.25', 0, 999, 0.5], ['0', 1, 100, 1], ['101', 1, 100, 1], ['-5', 1, 100, 1], ['-1', 0, 50, 1], ['51', 0, 50, 1], ['1.5', 1, 10, 1], ['', 0, 9, 1], ['abc', 0, 9, 1]] as const)
    expect(numIn(s, min, max, step)).toBeNull();
});
