// The keyboard shortcut scheme (#256, decisions 99 and 278): one list, read by the shortcuts sheet (?), the command palette,
// menus and tooltips. surfaces/Keys.tsx is the one page-wide listener that acts on them. Single keys only, plus
// Mod+K, Mod+Z and Mod+A (Ctrl or ⌘, either works on every platform): never an Alt or Ctrl combination the browser or
// a screen reader owns. Keys are written platform-neutral ('Mod K'); platform.ts's kl() labels them (⌘K or Ctrl+K).
import { keyIs } from '../model/keys';
import { cell } from './cell';
import { kl } from './platform';
import { K, LS } from './prefs';

/** Single-key shortcuts (letters, digits and symbols) on: a per-browser preference in Settings, for WCAG 2.1.4. */
export const singleKeys = cell(LS.get(K.keys) !== '0');
export function setSingleKeys(on: boolean) { LS.set(K.keys, on ? '1' : '0'); singleKeys.set(on) }

/** Every key the page answers, written once: Keys.tsx and a poker round match on it, and the sheet, the palette, menus
 * and tooltips show it. 'G M' is G, then M. */
const KEYS = {
  find: 'Mod K', slash: '/', sheet: '?', undo: 'Mod Z', redo: 'Mod Shift Z', redo2: 'Mod Y', selAll: 'Mod A', onMap: 'Mod Enter', esc: 'Esc',
  newTask: 'N', edit: 'E', open: 'Enter', del: 'Del', del2: 'Backspace', link: 'L', lines: 'L', tags: 'T',
  map: 'G M', grid: 'G G', gantt: 'G T', rel: 'G R', board: 'G B', backlog: 'G K', metrics: 'G I', story: 'G Y', cal: 'G C', poker: 'G P', settings: 'G S',
  decisions: 'G D', raid: 'G A', report: 'G O', roadmap: 'G H',
  today: 'T', prev: '[', next: ']', week: 'W', month: 'M', year: 'Y',
  countdown: 'T', reveal: 'R', save: 'Enter', again: 'V',
} as const;
export type KeyId = keyof typeof KEYS;
/** What each key reads as in a menu row or a tooltip. */
export const KEY = Object.fromEntries(Object.entries(KEYS).map(([k, d]) => [k, kl(d)])) as Record<KeyId, string>;
/** The press is that shortcut. For one that starts with G, its second key. */
export const pressed = (e: KeyboardEvent, id: KeyId) => keyIs(e, KEYS[id].replace(/^G /, ''));
/** The key that starts the Go to shortcuts. */
export const goStart = (e: KeyboardEvent) => keyIs(e, 'G');
/** A key as the sheet writes it: 'Mod + K', 'G then M'. */
const as = (id: KeyId) => { const d = KEYS[id]; return d.startsWith('G ') ? 'G then ' + d.slice(2) : d.replaceAll(' ', ' + ') };

/** A tooltip with its key: "Undo (Ctrl+Z)", "Undo (⌘Z)". */
export const withKey = (tip: string, k: KeyId) => `${tip} (${KEY[k]})`;

type Group = 'General' | 'Go to' | 'Items' | 'Map' | 'Grid' | 'Gantt' | 'Board' | 'Backlog' | 'Calendar' | 'Scrum poker';
/** The sheet, by group. A key's text splits at ", or ", ", ", " + " and " then " into separate keys; each goes through kl(). */
export const SHEET: [Group, [string, string][]][] = [
  ['General', [
    [as('find'), 'Search: items and releases in every plan (notes too), plans, people and sprints, or run an action by name'],
    [as('slash'), 'Quick find: the same search'],
    ['Page Down / Page Up', 'In search: the next or previous group of results'],
    [as('onMap'), 'In search: show every match in this plan on the map, Grid or Gantt (‹ › step through them, Esc clears)'],
    [as('find'), 'In search: what you can do with the marked item (change its status, owner or sprint, add a link, open or delete it); Backspace goes back'],
    [as('sheet'), 'This list of keyboard shortcuts'],
    [as('undo'), 'Undo the last change (outside text fields)'],
    [as('redo'), `Redo what Undo took back, until you change something else (${KEY.redo2} too)`],
    ['Esc', 'Close a dialog, menu or the editor (the item stays selected); press again to clear the selection; cancel a drag; leave full screen'],
    ['← →', 'On the view tabs: switch between Dependency map, Grid, Gantt, Releases, Board, Backlog, Story map, Metrics and the plan\'s other pages'],
    ['← →', 'On a column or panel edge: resize it (Shift for bigger steps)'],
    ['Alt + ← →', 'On a step\'s edge on the map: resize every step without its own width'],
  ]],
  ['Go to', [
    [as('map'), 'Dependency map'], [as('grid'), 'Grid'], [as('gantt'), 'Gantt'], [as('rel'), 'Releases'], [as('board'), 'Board'], [as('backlog'), 'Backlog'], [as('story'), 'Story map'], [as('metrics'), 'Metrics'],
    [as('decisions'), 'Decision log (when it is on)'], [as('raid'), 'Risks & issues (when it is on)'], [as('report'), 'Status report (when it is on)'], [as('roadmap'), 'High-level roadmap (when it is on)'],
    [as('cal'), 'Calendar (signed in, when it is on)'], [as('poker'), 'Scrum poker (signed in, when it is on)'], [as('settings'), 'Settings'],
  ]],
  ['Items', [
    [as('newTask'), 'New task, in the selected feature or the last one'],
    [as('edit'), 'Edit the selection in the side panel'],
    [as('open'), 'On a map row or the page: open the selection in quick edit (a feature or objective in the side panel)'],
    ['Shift + Enter on a row', 'Open that row in the side panel'],
    [`${as('del')}, or ${as('del2')}`, 'On a map row: delete that item; on the page: the selection. Asks first'],
    [as('link'), 'Add a link to the row with focus, or the selection'],
    ['↑ ↓', 'On a map row or the page: select the previous or next item'],
    ['Shift + click', 'Select tasks, milestones and external items for bulk changes'],
    [as('selAll'), 'Select every task, milestone and external item in view'],
  ]],
  ['Map', [
    ['← →', 'On a map row or the page: select the item\'s parent, or its first child'],
    [as('lines'), 'Show or hide dependency lines (no row with focus, nothing selected)'],
    [as('tags'), 'Show or hide link tags'],
    ['Hold Space + drag', 'Pan the map'],
    ['Mod + wheel, or pinch', 'Zoom the map'],
    ['Enter on a link tag', 'Open that link in the editor'],
    ['↑ ↓ on the timeline edge', 'Resize the timeline (Shift for bigger steps)'],
  ]],
  ['Grid', [
    ['↑ ↓ ← →', 'Move between cells'],
    ['Esc', 'Leave the cell first: while a cell is selected, letters (G and N too) type into it'],
    ['Enter, or F2', 'Edit the cell'],
    ['Tab', 'Next cell; with no cell selected, the Grid\'s buttons (sort, collapse, add)'],
    ['Shift + Enter', 'Open the row in the side panel'],
    ['Alt + ↑ ↓', 'Move the row up or down; past its group\'s end, into the parent before or after'],
    ['Shift + F10', 'The row\'s actions'],
    ['Shift + ← → ↑ ↓', 'Select a block of cells (or Shift+click its far corner)'],
    ['Shift + Space', 'Select the row for bulk changes; Shift + ↑ ↓ then adds rows'],
    ['Mod + C, Mod + V', 'Copy and paste cells, also to and from a spreadsheet'],
    ['Mod + D', 'Fill down: the top cell into the ones below, or the cell above into this one'],
    ['Del', 'Clear the cell, or what can be cleared in a block; on Name or Status alone, delete the item, asking first'],
    ['Esc', 'Leave the cell'],
  ]],
  ['Gantt', [
    ['← →', 'On a bar or marker: move its dates a day (Shift for a week)'],
    ['Alt + ← →', 'On a bar: move only its end'],
  ]],
  ['Board', [
    ['↑ ↓ ← →', 'Move between cards'],
    ['Shift + ← →', 'Move the card to the column before or after: its status changes'],
    ['Enter', 'Open the card'],
    ['E', 'Open the card in the side panel'],
  ]],
  ['Backlog', [
    ['↑ ↓', 'Move between tasks'],
    ['Shift + ↑ ↓', 'Move the task up or down the ranking; past a sprint\'s first or last task, into the sprint before or after'],
  ]],
  ['Calendar', [
    [as('today'), 'Today'], [`${as('prev')}, ${as('next')}`, 'Previous and next'], [as('week'), 'Week'], [as('month'), 'Month'], [as('year'), 'Year'],
  ]],
  ['Scrum poker', [
    ['1 … 9, 0', 'Vote the card at that place in the deck'], ['?', 'Not sure'], [as('countdown'), 'Count down 3, 2, 1, then the cards turn over'], [as('reveal'), 'Reveal the votes'],
    [as('save'), 'Save the estimate, after the reveal'], [as('again'), 'Vote again'],
  ]],
];

/** Focus is in a field that takes typing, or the key came from inside an open dialog, menu or popover. */
export function typingIn(t: EventTarget | null) {
  const a = (t instanceof HTMLElement ? t : null) ?? (document.activeElement as HTMLElement | null);
  return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
}
// The text as last typed into the field with focus, since it got focus.
let typed: { el: EventTarget; text: string } | null = null;
export function watchTyping(): () => void {
  const focus = () => { typed = null }, input = (e: Event) => { const el = e.target as HTMLInputElement; typed = { el, text: el.value } };
  document.addEventListener('focusin', focus); document.addEventListener('input', input, true);
  return () => { document.removeEventListener('focusin', focus); document.removeEventListener('input', input, true) };
}
/** Whether Undo and Redo keys are the field's own: it holds text typed since it got focus. A field only focused (the
 * side panel's Name as it opens) or emptied since (the Backlog's add box after Enter) has nothing to undo, so the keys
 * go to the plan. A Grid cell being edited keeps them, as it writes what it shows when left. */
export function undoesTyping(t: EventTarget | null) {
  if (!typingIn(t)) return false;
  const a = (t instanceof HTMLElement ? t : document.activeElement) as HTMLInputElement;
  return a.isContentEditable || !!a.closest('td.editing') || typed?.el === a && typed.text === a.value;
}
/** Item keys (Enter, Delete, arrows) only on the page itself, a map row or bar, or the Grid; never a button or link. */
export const onItems = (t: EventTarget | null) => t === document.body || t instanceof Element && t.matches('#board, #grid, #gridv, .gt, .lr, .b, .mk, .xk');
/** A tour (#990) isn't one: the page and its keys work on under it, but for the two that ask touring(). */
export const overlayOpen = () => !!document.querySelector('.ov,[role=dialog]:not(#tour),[role=menu],[role=listbox]');
/** A tour is showing: Ctrl+A and Delete wait, as they act on many items or remove one. */
export const touring = () => !!document.getElementById('tour');
