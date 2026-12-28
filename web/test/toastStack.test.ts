import { expect, test } from 'bun:test';
import { stacked, type ToastMsg } from '../src/model/toastStack';

const act = { label: 'Undo', run: () => {} };
/** u: with an Undo, e: an error, p: plain. */
const show = (...ms: string[]) => ms.map((msg, n): ToastMsg => ({ msg, n, ...(msg.startsWith('u') ? { act } : {}), ...(msg.startsWith('e') ? { err: true } : {}) })).reduce<ToastMsg[]>(stacked, []).map(t => t.msg).join(' ');

test('a plain message gives way to the next; an Undo and an error stay', () => {
  expect(show('p1', 'p2')).toBe('p2');
  expect(show('u1', 'p1', 'u2')).toBe('u1 p1 u2');
  expect(show('u1', 'u2', 'p1', 'u3')).toBe('u1 u2 u3');
  expect(show('e1', 'p1', 'p2')).toBe('e1 p2');
  expect(show('u1', 'u2', 'e1', 'u3')).toBe('u1 u2 e1 u3');
});
test('an error gives way to another error, but not before it has shown', () => {
  expect(show('e1', 'e2')).toBe('e2');
  expect(show('u1', 'u2', 'u3', 'e1', 'p1', 'e2')).toBe('u1 u2 u3 e1 e2');
  expect(show('u1', 'u2', 'u3', 'e1', 'e1')).toBe('u1 u2 u3 e1');
});
