// The one page-wide key listener (#256; the scheme is state/shortcuts.ts). An open dialog, menu or popover answers its
// own keys (Radix handles Esc and marks it handled), and a drag cancelled by Esc or a Grid cell marks its keys too, so a
// key already handled is skipped. Nothing fires while typing in a field. On Scrum poker the round owns the single keys
// (votes, ?, C, R, V, Enter), so only Ctrl/Cmd+K, / and the G sequences apply there. Settings can turn the single keys off.
import { useEffect, useRef } from 'react';
import { CAL, delSel, delAsk, delText, editSel, goCalendar, goPoker, goSettings, goView, keysOpen, linkSel, moveSel, newTask, openSel, selItem, toggleLines, toggleTags } from './commands';
import { del } from '../state/items';
import { leaveItemPage, onItemPage } from '../state/itemRoute';
import { inSettings } from '../state/route';
import { onItems, overlayOpen, singleKeys, typingIn, undoesTyping, watchTyping } from '../state/shortcuts';
import { redo, setView, store, undo } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { openFind } from './Find';
import { edBack, shutEditor } from './Editor';
import { escHistory } from './History';
import { clearHits } from '../state/search';
import { mselAll, mselClear } from './Bulk';

const GO: Record<string, () => void> = { m: () => goView('map'), g: () => goView('grid'), t: () => goView('gantt'), r: () => goView('rel'), b: () => goView('board'), k: () => goView('backlog'), i: () => goView('metrics'), y: () => goView('story'), c: goCalendar, p: goPoker, s: goSettings };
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
function planKey(e: KeyboardEvent, k: string, single: boolean): boolean {
  const v = store.get().v, items = onItems(e.target), it = selItem();
  if (!items && (e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace')) return false;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') return !e.shiftKey && moveSel(e.key);
  if (e.key === 'Enter') { if (!it) return false; openSel(); return true }
  if (e.key === 'Delete' || e.key === 'Backspace') { if (!it) return false; delSel(); return true }
  if (!single) return false;
  if (k === 'n') { newTask(); return true }
  if (k === 'e') { if (!it) return false; editSel(); return true }
  // L links from the row with focus or the selection; with neither it is the View menu's Dependency lines, as before.
  if (k === 'l') { if (it) return linkSel(); if (v.view !== 'map') return false; toggleLines(); return true }
  if (k === 't' && v.view !== 'rel' && v.linesOn) { toggleTags(); return true }
  return false;
}

function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  // AltGr (Ctrl+Alt on Windows) types [ and ] on many layouts: not a modifier here.
  const altGr = e.getModifierState('AltGraph'), mod = !altGr && (e.ctrlKey || e.metaKey), alt = !altGr && e.altKey, k = e.key.toLowerCase();
  const undoKey = mod && k === 'z' && !e.shiftKey && !undoesTyping(e.target);
  // Redo (#571): Shift with Undo's key, or Ctrl+Y.
  const redoKey = mod && !alt && (k === 'z' ? e.shiftKey : k === 'y' && !e.shiftKey) && !undoesTyping(e.target);
  // Under a dialog only Undo and Redo go through, and only from one that saves as you go (Plan settings' rules and
  // scoring, a roadmap entry); Ctrl+K must not open Find over any dialog.
  const ov = document.querySelector('.ov');
  if (ov) { if ((undoKey || redoKey) && ov.querySelector('.dlg[data-live]')) { e.preventDefault(); if (undoKey) undo(); else redo() } return }
  if (mod && !alt && k === 'k') { e.preventDefault(); openFind(); return }
  if (undoKey) { e.preventDefault(); undo(); return }
  if (redoKey) { e.preventDefault(); redo(); return }
  if (e.key === 'Escape') { esc(); return }
  if (mod && !alt && !e.shiftKey && k === 'a' && !typingIn(e.target) && !overlayOpen() && mselAll()) { e.preventDefault(); return }
  if (mod || alt || typingIn(e.target) || overlayOpen()) return;
  const s = store.get(), single = singleKeys.get() && e.key.length === 1;
  if (single) {
    // A G waits for one more key: a letter that goes nowhere is swallowed, not run.
    if (gAt && performance.now() - gAt < G_WAIT) { gAt = 0; e.preventDefault(); GO[k]?.(); return }
    gAt = 0;
    if (k === 'g' && !e.shiftKey) { gAt = performance.now(); e.preventDefault(); return }
    if (e.key === '/') { e.preventDefault(); openFind(); return }
  }
  if (s.v.poker && !inSettings()) return;
  if (single && e.key === '?') { e.preventDefault(); keysOpen.set(true); return }
  if (inSettings() || onItemPage()) return;
  if (s.v.calendar) { const f = CAL[k]; if (single && f && !e.shiftKey) { e.preventDefault(); f() } return }
  if (s.cur && planKey(e, k, single)) e.preventDefault();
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
