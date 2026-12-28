import { expect, test } from 'bun:test';
import { keyIs, keyLabel, macLike } from '../src/model/keys';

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

/** A press as a browser reports it. */
const press = (key: string, code: string, o: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'altGr', boolean>> = {}) =>
  ({ type: 'keydown', key, code, keyCode: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, ...o, getModifierState: (k: string) => k === 'AltGraph' && !!o.altGr }) as unknown as KeyboardEvent;

test('a shortcut works on a layout with other letters, by the key\'s place', () => {
  expect(keyIs(press('т', 'KeyN'), 'N', 'windows')).toBe(true);
  expect(keyIs(press('л', 'KeyK', { ctrlKey: true }), 'Mod K')).toBe(true);
  expect(keyIs(press('л', 'KeyK', { metaKey: true }), 'Mod K')).toBe(true);
  expect(keyIs(press('&', 'Digit1'), '1', 'linux')).toBe(true);
});

test('a Latin letter is itself, wherever its key is', () => {
  // German: Z and Y trade places.
  expect(keyIs(press('z', 'KeyY', { ctrlKey: true }), 'Mod Z')).toBe(true);
  expect(keyIs(press('z', 'KeyY', { ctrlKey: true }), 'Mod Y')).toBe(false);
  expect(keyIs(press('/', 'Digit7', { shiftKey: true }), '/', 'windows')).toBe(true);
  expect(keyIs(press('-', 'Slash'), '/', 'windows')).toBe(false);
});

test('AltGr types a character, not a Ctrl+Alt shortcut', () => {
  expect(keyIs(press('[', 'Digit8', { ctrlKey: true, altKey: true, altGr: true }), '[', 'windows')).toBe(true);
  expect(keyIs(press('[', 'Digit8', { altGr: true }), '[', 'linux')).toBe(true);
  expect(keyIs(press('µ', 'KeyM', { altGr: true }), 'M', 'windows')).toBe(false);
});

test('keys an input method is reading, and other modifiers held, are not the shortcut', () => {
  expect(keyIs(press('n', 'KeyN', { isComposing: true }), 'N', 'windows')).toBe(false);
  expect(keyIs(press('z', 'KeyZ', { ctrlKey: true, shiftKey: true }), 'Mod Z')).toBe(false);
  expect(keyIs(press('N', 'KeyN'), 'N', 'windows')).toBe(true);
  expect(keyIs(press('Escape', 'Escape'), 'Esc', 'windows')).toBe(true);
});
