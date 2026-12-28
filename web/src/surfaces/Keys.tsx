// The one page-wide key listener (#256; the scheme is state/shortcuts.ts). An open dialog, menu or popover answers its
// own keys (Radix handles Esc and marks it handled), and a drag cancelled by Esc or a Grid cell marks its keys too, so a
// key already handled is skipped. Nothing fires while typing in a field. On Scrum poker the round owns the single keys
// (votes, ?, C, R, V, Enter), so only Ctrl/Cmd+K, / and the G sequences apply there. Settings can turn the single keys off.
import { useEffect, useRef } from 'react';
import { CAL, delSel, delAsk, delText, editSel, goCalendar, goPoker, goSettings, goView, keysOpen, linkSel, moveSel, newTask, openSel, toggleLines, toggleTags } from './commands';
import { del } from '../state/items';
import { inSettings } from '../state/route';
import { onItems, overlayOpen, singleKeys, typingIn } from '../state/shortcuts';
import { redo, setView, store, undo } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { openFind } from './Find';
import { shutEditor } from './Editor';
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
  if (v.sel || v.selRel || v.calOpen) setView({ sel: null, selRel: null, calOpen: false });
  else if (v.focus && v.view === 'map') setView({ focus: null });
  else if (v.full) { if (document.fullscreenElement) Promise.resolve(document.exitFullscreen()).catch(() => {}); setView({ full: false }) }
}
/** With nothing selected, an item key pressed on a focused map row starts from that row (#687). */
function adoptRow(t: EventTarget | null) {
  const id = t instanceof HTMLElement && t.matches('#grid .lr') ? t.dataset.id : undefined;
  if (id && !store.get().v.sel && store.get().plan.C.map[id]) setView({ sel: id, selRel: null, drShut: id });
}
/** A single key on the plan's views. true: it was used. */
function planKey(e: KeyboardEvent, k: string, single: boolean): boolean {
  if (/^(Arrow|Delete$|Backspace$)/.test(e.key) || single && k === 'e') adoptRow(e.target);
  const v = store.get().v, items = onItems(e.target);
  if (!items && (e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace')) return false;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') return !e.shiftKey && moveSel(e.key);
  if (e.key === 'Enter') { if (!v.sel) return false; openSel(); return true }
  if (e.key === 'Delete' || e.key === 'Backspace') { if (!v.sel) return false; delSel(); return true }
  if (!single) return false;
  if (k === 'n') { newTask(); return true }
  if (k === 'e') { if (!v.sel) return false; editSel(); return true }
  // L links from the selection; with nothing selected it is the View menu's Dependency lines, as before.
  if (k === 'l') { if (v.sel) return linkSel(); if (v.view !== 'map') return false; toggleLines(); return true }
  if (k === 't' && v.view !== 'rel' && v.linesOn) { toggleTags(); return true }
  return false;
}

function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  // AltGr (Ctrl+Alt on Windows) types [ and ] on many layouts: not a modifier here.
  const altGr = e.getModifierState('AltGraph'), mod = !altGr && (e.ctrlKey || e.metaKey), alt = !altGr && e.altKey, k = e.key.toLowerCase();
  const undoKey = mod && k === 'z' && !e.shiftKey && !typingIn(e.target);
  // Redo (#571): Shift with Undo's key, or Ctrl+Y.
  const redoKey = mod && !alt && (k === 'z' ? e.shiftKey : k === 'y' && !e.shiftKey) && !typingIn(e.target);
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
  if (inSettings()) return;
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
      <button className="btn danger" id="del-yes" onClick={() => { const d = delAsk.get(); delAsk.set(null); if (d) del(d) }}><Ico n="trash" />Delete</button>
      <button className="btn" id="del-no" ref={no} onClick={() => delAsk.set(null)}>Cancel</button>
    </div>
  </DialogShell>;
}

export function Keys() {
  useEffect(() => { document.addEventListener('keydown', keydown); return () => document.removeEventListener('keydown', keydown) }, []);
  return <DelConfirm />;
}
