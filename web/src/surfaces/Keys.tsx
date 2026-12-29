// The one page-wide key listener (#256; the scheme is state/shortcuts.ts). An open dialog, menu or popover answers its
// own keys (Radix handles Esc and marks it handled), and a drag cancelled by Esc or a Grid cell marks its keys too, so a
// key already handled is skipped. Nothing fires while typing in a field. On Scrum poker the round owns the single keys
// (votes, ?, C, R, V, Enter), so only Ctrl/Cmd+K, / and the G sequences apply there. Settings can turn the single keys off.
import { useEffect, useRef } from 'react';
import { CAL, delSel, delAsk, delText, editSel, goCalendar, goPage, goPoker, goSettings, goView, keysOpen, linkSel, moveSel, newTask, openSel, selItem, toggleLines, toggleTags } from './commands';
import { del } from '../state/items';
import { leaveItemPage, onItemPage } from '../state/itemRoute';
import { inSettings } from '../state/route';
import { goStart, onItems, overlayOpen, pressed, singleKeys, touring, typingIn, undoesTyping, watchTyping, type KeyId } from '../state/shortcuts';
import { redo, setView, store, undo } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { openFind } from './Find';
import { edBack, shutEditor } from './Editor';
import { escHistory } from './History';
import { clearHits } from '../state/search';
import { mselAll, mselClear } from './Bulk';

const GO: [KeyId, () => void][] = [['map', () => goView('map')], ['grid', () => goView('grid')], ['gantt', () => goView('gantt')], ['rel', () => goView('rel')], ['board', () => goView('board')], ['backlog', () => goView('backlog')], ['metrics', () => goView('metrics')], ['story', () => goView('story')],
  ['decisions', () => goPage('decisions')], ['raid', () => goPage('raid')], ['report', () => goPage('report')], ['roadmap', () => goPage('roadmap')],
  ['cal', goCalendar], ['poker', goPoker], ['settings', goSettings]];
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const;
/** G was pressed: the next key, within a moment, picks where to go. */
let gAt = 0;
const G_WAIT = 1500;

function esc() {
  if (escHistory() || clearHits()) return;
  const v = store.get().v;
  if (v.msel.length && !v.sel) { mselClear(); return }
  if (v.sel && v.qe !== v.sel && v.drShut !== v.sel && !v.selRel && !v.calOpen) { shutEditor(); return }
  if (v.sel || v.selRel || v.calOpen) {
    const id = v.sel; setView({ sel: null, selRel: null, calOpen: false });
    // A row a filter hides shows only while it's selected: focus goes on to its ghost.
    if (id) requestAnimationFrame(() => { if (document.activeElement === document.body) edBack(store.get().v, id, null, false) });
  }
  else if (v.focus && v.view === 'map') setView({ focus: null });
  else if (v.full) { if (document.fullscreenElement) Promise.resolve(document.exitFullscreen()).catch(() => {}); setView({ full: false }) }
}
/** A single key on the plan's views. true: it was used. */
function planKey(e: KeyboardEvent, single: boolean): boolean {
  const v = store.get().v, it = selItem(), is = (id: KeyId) => pressed(e, id);
  if (onItems(e.target)) {
    const arrow = ARROWS.find(a => a === e.key);
    if (arrow) return !e.shiftKey && moveSel(arrow);
    if (is('open')) { if (!it) return false; openSel(); return true }
    if (is('del') || is('del2')) { if (!it || touring()) return false; delSel(); return true }
  }
  if (!single) return false;
  if (is('newTask')) { newTask(); return true }
  if (is('edit')) { if (!it) return false; editSel(); return true }
  // L links from the row with focus or the selection; with neither it is the View menu's Dependency lines, as before.
  if (it ? is('link') : is('lines')) { if (it) return linkSel(); if (v.view !== 'map') return false; toggleLines(); return true }
  if (is('tags') && v.view !== 'rel' && v.linesOn) { toggleTags(); return true }
  return false;
}

function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  const is = (id: KeyId) => pressed(e, id), run = (f: () => void) => { e.preventDefault(); f() };
  const undoKey = is('undo') && !undoesTyping(e.target), redoKey = (is('redo') || is('redo2')) && !undoesTyping(e.target);
  // Under a dialog only Undo and Redo go through, and only from one that saves as you go (Plan settings' rules and
  // scoring, a roadmap entry); Ctrl+K must not open Find over any dialog.
  const ov = [...document.querySelectorAll('.ov')].at(-1);
  if (ov) {
    // The key is taken either way: left to the browser, it takes back the last typing anywhere on the page, so in the
    // field under the dialog.
    if (undoKey || redoKey) run(ov.querySelector('.dlg[data-live]') ? undoKey ? undo : redo : () => {});
    return;
  }
  if (is('find')) { run(openFind); return }
  if (undoKey || redoKey) { run(undoKey ? undo : redo); return }
  if (e.key === 'Escape') { esc(); return }
  if (is('selAll') && !typingIn(e.target) && !overlayOpen() && !touring() && mselAll()) { e.preventDefault(); return }
  // AltGr (Ctrl+Alt on Windows) types [ and ] on many layouts: not a modifier here.
  if ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph') || typingIn(e.target) || overlayOpen()) return;
  const s = store.get(), single = singleKeys.get() && e.key.length === 1;
  if (single) {
    // A held G is one press: its repeats aren't the second G.
    if (e.repeat && goStart(e)) { e.preventDefault(); return }
    // A G waits for one more key: a letter that goes nowhere is swallowed, not run.
    if (gAt && performance.now() - gAt < G_WAIT) { gAt = 0; e.preventDefault(); GO.find(([id]) => is(id))?.[1](); return }
    gAt = 0;
    if (goStart(e)) { run(() => { gAt = performance.now() }); return }
    if (is('slash')) { run(openFind); return }
  }
  if (s.v.poker && !inSettings()) return;
  if (single && is('sheet')) { run(() => keysOpen.set(true)); return }
  if (inSettings() || onItemPage()) return;
  if (s.v.calendar) { const id = single && (Object.keys(CAL) as (keyof typeof CAL)[]).find(is); if (id) run(CAL[id]); return }
  if (s.cur && planKey(e, single)) e.preventDefault();
}

/** Delete from the keyboard asks first, in the words of the item menu's Delete. */
function DelConfirm() {
  const id = delAsk.use(), no = useRef<HTMLButtonElement>(null), back = useBack(() => no.current), sure = id ? delText(id) : '';
  // Focus starts on Cancel, and goes back where it was when the dialog closes.
  return <DialogShell open={!!id && !!sure} onClose={() => delAsk.set(null)} ovId="del-dlg" labelledBy="del-h" dismiss="backdrop"
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
    <h2 id="del-h">{`${sure}?`}</h2><p>Undo puts it back.</p>
    <div className="btns">
      <button className="btn danger" id="del-yes" onClick={() => { const d = delAsk.get(); delAsk.set(null); if (!d) return; del(d); if (onItemPage()) leaveItemPage(true) }}><Ico n="trash" />Delete</button>
      <button className="btn" id="del-no" ref={no} onClick={() => delAsk.set(null)}>Cancel</button>
    </div>
  </DialogShell>;
}

export function Keys() {
  useEffect(watchTyping, []);
  useEffect(() => { document.addEventListener('keydown', keydown); return () => document.removeEventListener('keydown', keydown) }, []);
  return <DelConfirm />;
}
