import { expect, test } from 'bun:test';
import { keyLabel, macLike } from '../src/model/keys';

test('keyLabel writes Ctrl elsewhere', () => {
  expect(keyLabel('Mod K', false)).toBe('Ctrl+K');
  expect(keyLabel('Mod Shift Enter', false)).toBe('Ctrl+Shift+Enter');
  expect(keyLabel('Shift Mod Z', false)).toBe('Ctrl+Shift+Z');
  expect(keyLabel('Alt', false)).toBe('Alt');
  expect(keyLabel('Mod click', false)).toBe('Ctrl+click');
  expect(keyLabel('G M', false)).toBe('G M');
});

test('keyLabel writes symbols on a Mac', () => {
  expect(keyLabel('Mod K', true)).toBe('⌘K');
  expect(keyLabel('Mod Shift Enter', true)).toBe('⇧⌘Enter');
  expect(keyLabel('Shift', true)).toBe('⇧');
  expect(keyLabel('Alt', true)).toBe('⌥');
  expect(keyLabel('Mod click', true)).toBe('⌘-click');
  expect(keyLabel('?', true)).toBe('?');
});

test('macLike reads the first platform string present', () => {
  expect(macLike(undefined, 'MacIntel', 'x')).toBe(true);
  expect(macLike('macOS')).toBe(true);
  expect(macLike(undefined, '', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe(true);
  expect(macLike('Linux', 'MacIntel')).toBe(false);
  expect(macLike('Windows', 'Win32')).toBe(false);
});
