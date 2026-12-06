// The keyboard shortcut scheme (#256, decision 99): one list, read by the shortcuts sheet (?), the command palette,
// menus and tooltips. surfaces/Keys.tsx is the one page-wide listener that acts on them. Single keys only, plus
// Ctrl/Cmd+K, Ctrl/Cmd+Z and Ctrl/Cmd+A: never an Alt or Ctrl combination the browser or a screen reader owns.
import { cell } from './cell';
import { K, LS } from './prefs';

/** Single-key shortcuts (letters, digits and symbols) on: a per-browser preference in Settings, for WCAG 2.1.4. */
export const singleKeys = cell(LS.get(K.keys) !== '0');
export function setSingleKeys(on: boolean) { LS.set(K.keys, on ? '1' : '0'); singleKeys.set(on) }

/** What each key reads as in a menu row or a tooltip. */
export const KEY = {
  find: 'Ctrl K', sheet: '?', undo: 'Ctrl Z', newTask: 'N', edit: 'E', del: 'Del', link: 'L', lines: 'L', tags: 'T',
  map: 'G M', grid: 'G G', gantt: 'G T', rel: 'G R', cal: 'G C', poker: 'G P', settings: 'G S',
  today: 'T', prev: '[', next: ']', week: 'W', month: 'M', year: 'Y',
} as const;

/** A tooltip with its key: "Undo (Ctrl Z)". */
export const withKey = (tip: string, k: keyof typeof KEY) => `${tip} (${KEY[k]})`;

export type Group = 'General' | 'Go to' | 'Items' | 'Map' | 'Grid' | 'Calendar' | 'Poker';
/** The sheet, by group. A key's text splits at ", or ", ", ", " + " and " then " into separate keys. */
export const SHEET: [Group, [string, string][]][] = [
  ['General', [
    ['Ctrl/⌘ + K', 'Search: items and releases in every plan (notes too), plans, people and sprints, or run an action by name'],
    ['/', 'Quick find: the same search'],
    ['Page Down, or Page Up', 'In search: the next or previous group of results'],
    ['Ctrl/⌘ + Enter', 'In search: show every match in this plan on the map, Grid or Gantt (‹ › step through them, Esc clears)'],
    ['?', 'This list of keyboard shortcuts'],
    ['Ctrl/⌘ + Z', 'Undo the last change (outside text fields)'],
    ['Esc', 'Close a dialog, menu or the editor; clear the selection; cancel a drag; leave full screen'],
    ['← →', 'On the view tabs: switch between Map, Grid, Gantt and Releases'],
    ['← →', 'On a column or panel edge: resize it (Shift for bigger steps)'],
  ]],
  ['Go to', [
    ['G then M', 'Dependency map'], ['G then G', 'Grid'], ['G then T', 'Gantt'], ['G then R', 'Releases'],
    ['G then C', 'Calendar (signed in, when it is on)'], ['G then P', 'Scrum poker (signed in, when it is on)'], ['G then S', 'Settings'],
  ]],
  ['Items', [
    ['N', 'New task, in the selected feature or the last one'],
    ['E', 'Edit the selection in the side panel'],
    ['Enter', 'On a map row or the page: open the selection in quick edit (a feature or objective in the side panel)'],
    ['Shift + Enter on a row', 'Open that row in the side panel'],
    ['Del, or Backspace', 'On a map row or the page: delete the selection, after you confirm'],
    ['L', 'Add a dependency to the selection'],
    ['↑ ↓', 'On a map row or the page: select the previous or next item'],
    ['Shift + click', 'Select tasks, milestones and external items for bulk changes'],
    ['Ctrl/⌘ + A', 'Select every task, milestone and external item in view'],
  ]],
  ['Map', [
    ['← →', 'On a map row or the page: select the item\'s parent, or its first child'],
    ['L', 'Show or hide dependency lines (nothing selected)'],
    ['T', 'Show or hide link tags'],
    ['Hold Space + drag', 'Pan the map'],
    ['Ctrl/⌘ + wheel, or pinch', 'Zoom the map'],
    ['Enter on a link tag', 'Open that link in the editor'],
    ['↑ ↓ on the timeline edge', 'Resize the timeline (Shift for bigger steps)'],
  ]],
  ['Grid', [
    ['↑ ↓ ← →', 'Move between cells'],
    ['Esc', 'Leave the cell first: while a cell is selected, letters (G and N too) type into it'],
    ['Enter, or F2', 'Edit the cell'],
    ['Tab', 'Next cell'],
    ['Del', 'Clear the cell'],
    ['Esc', 'Leave the cell'],
  ]],
  ['Calendar', [
    ['T', 'Today'], ['[, ]', 'Previous and next'], ['W', 'Week'], ['M', 'Month'], ['Y', 'Year'],
  ]],
  ['Poker', [
    ['1 … 9, 0', 'Vote the card at that place in the deck'], ['?', 'Not sure'], ['C', 'The coffee card'], ['R', 'Reveal the votes'],
    ['Enter', 'Save the estimate, after the reveal'], ['V', 'Vote again'],
  ]],
];

/** Focus is in a field that takes typing, or the key came from inside an open dialog, menu or popover. */
export function typingIn(t: EventTarget | null) {
  const a = (t instanceof HTMLElement ? t : null) ?? (document.activeElement as HTMLElement | null);
  return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
}
/** Item keys (Enter, Delete, arrows) only on the page itself, a map row or bar, or the Grid; never a button or link. */
export const onItems = (t: EventTarget | null) => t === document.body || t instanceof Element && t.matches('#board, #grid, #gridv, .lr, .b, .mk, .xk');
export const overlayOpen = () => !!document.querySelector('.ov,[role=dialog],[role=menu],[role=listbox]');
