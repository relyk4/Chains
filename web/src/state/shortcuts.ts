// The keyboard shortcut scheme (#256, decision 99): one list, read by the shortcuts sheet (?), the command palette,
// menus and tooltips. surfaces/Keys.tsx is the one page-wide listener that acts on them. Single keys only, plus
// Ctrl/Cmd+K, Ctrl/Cmd+Z and Ctrl/Cmd+A: never an Alt or Ctrl combination the browser or a screen reader owns.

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
    ['Ctrl/⌘ + K', 'Command palette: find any item or release, or run an action by name'],
    ['/', 'Quick find'],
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
    ['Enter', 'Open the selection in quick edit (a feature or objective in the side panel)'],
    ['Shift + Enter on a row', 'Open that row in the side panel'],
    ['Del, or Backspace', 'Delete the selection, after you confirm'],
    ['L', 'Add a dependency to the selection'],
    ['↑ ↓', 'Select the previous or next item (Map and Grid)'],
    ['Shift + click', 'Select tasks, milestones and external items for bulk changes'],
    ['Ctrl/⌘ + A', 'Select every task, milestone and external item in view'],
  ]],
  ['Map', [
    ['← →', 'Select the item\'s parent, or its first child'],
    ['L', 'Show or hide dependency lines (nothing selected)'],
    ['T', 'Show or hide link tags'],
    ['Hold Space + drag', 'Pan the map'],
    ['Ctrl/⌘ + wheel, or pinch', 'Zoom the map'],
    ['Enter on a link tag', 'Open that link in the editor'],
    ['↑ ↓ on the timeline edge', 'Resize the timeline (Shift for bigger steps)'],
  ]],
  ['Grid', [
    ['↑ ↓ ← →', 'Move between cells'],
    ['Enter, or F2', 'Edit the cell'],
    ['Tab', 'Next cell'],
    ['Del', 'Clear the cell'],
    ['Esc', 'Leave the cell'],
  ]],
  ['Calendar', [
    ['T', 'Today'], ['[, ]', 'Previous and next'], ['W', 'Week'], ['M', 'Month'], ['Y', 'Year'],
  ]],
  ['Poker', [
    ['1 … 9, 0', 'Vote that card'], ['?, or C', 'The coffee card'], ['R', 'Reveal the votes'], ['Enter', 'Save the estimate'], ['V', 'Vote again'],
  ]],
];

/** Focus is in a field that takes typing, or the key came from inside an open dialog, menu or popover. */
export function typingIn(t: EventTarget | null) {
  const a = (t instanceof HTMLElement ? t : null) ?? (document.activeElement as HTMLElement | null);
  return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
}
export const overlayOpen = () => !!document.querySelector('.ov,[role=dialog],[role=menu],[role=listbox]');
