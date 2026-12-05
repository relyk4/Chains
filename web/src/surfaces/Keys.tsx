// The one page-wide key listener (#256; the scheme is state/shortcuts.ts). An open dialog, menu or popover answers its
// own keys (Radix handles Esc and marks it handled), and a drag cancelled by Esc or a Grid cell marks its keys too, so a
// key already handled is skipped. Nothing fires while typing in a field. On Scrum poker the round owns the single keys
// (votes, ?, R, V), so only Ctrl/Cmd+K and the G sequences apply there.
import { useEffect, useRef } from 'react';
import { delSel, delAsk, delText, editSel, goCalendar, goPoker, goSettings, goView, keysOpen, linkSel, moveSel, newTask, openSel } from './commands';
import { showView } from '../state/ooo';
import { del } from '../state/items';
import { inSettings } from '../state/route';
import { overlayOpen, typingIn } from '../state/shortcuts';
import { setLines, setTags, setView, store, undo } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { openFind } from './Find';
import { escHistory } from './History';
import { mselAll, mselClear } from './Bulk';

const GO: Record<string, () => void> = { m: () => goView('map'), g: () => goView('grid'), t: () => goView('gantt'), r: () => goView('rel'), c: goCalendar, p: goPoker, s: goSettings };
/** G was pressed: the next key, within a moment, picks where to go. */
let gAt = 0;
const G_WAIT = 1500;

function esc() {
  if (escHistory()) return;
  const v = store.get().v;
  if (v.msel.length && !v.sel) { mselClear(); return }
  if (v.sel || v.selRel || v.calOpen) setView({ sel: null, selRel: null, calOpen: false });
  else if (v.full) { if (document.fullscreenElement) Promise.resolve(document.exitFullscreen()).catch(() => {}); setView({ full: false }) }
}
const click = (id: string) => (document.getElementById(id) as HTMLButtonElement | null)?.click();
const CAL: Record<string, () => void> = { t: () => click('cal-today'), '[': () => click('cal-prev'), ']': () => click('cal-next'), w: () => showView('week'), m: () => showView('month'), y: () => showView('year') };

/** A single key on the plan's views. true: it was used. */
function planKey(e: KeyboardEvent, k: string): boolean {
  const v = store.get().v;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') return !e.shiftKey && moveSel(e.key);
  if (e.key === 'Enter') { if (!v.sel) return false; openSel(); return true }
  if (e.key === 'Delete' || e.key === 'Backspace') { if (!v.sel) return false; delSel(); return true }
  if (k === 'n') { newTask(); return true }
  if (k === 'e') { if (!v.sel) return false; editSel(); return true }
  // L links from the selection; with nothing selected it is the View menu's Dependency lines, as before.
  if (k === 'l') { if (v.sel) return linkSel(); if (v.view !== 'map') return false; setLines(!v.linesOn); return true }
  if (k === 't' && v.view !== 'rel' && v.linesOn) { setTags(!v.tagsOn); return true }
  return false;
}

function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  // Only the conflict dialog may sit open here (every other one takes its keys); Ctrl+K must not open Find over it.
  if (document.querySelector('.ov')) return;
  if (mod && !e.altKey && k === 'k') { e.preventDefault(); openFind(); return }
  if (mod && k === 'z' && !e.shiftKey && !typingIn(e.target)) { e.preventDefault(); undo(); return }
  if (e.key === 'Escape') { esc(); return }
  if (mod && !e.altKey && !e.shiftKey && k === 'a' && !typingIn(e.target) && !overlayOpen() && mselAll()) { e.preventDefault(); return }
  if (mod || e.altKey || typingIn(e.target) || overlayOpen()) return;
  const s = store.get(), poker = s.v.poker && !inSettings();
  if (gAt && performance.now() - gAt < G_WAIT && GO[k]) { gAt = 0; e.preventDefault(); GO[k](); return }
  gAt = 0;
  if (k === 'g' && !e.shiftKey) { gAt = performance.now(); e.preventDefault(); return }
  if (poker) return;
  if (e.key === '/') { e.preventDefault(); openFind(); return }
  if (e.key === '?') { e.preventDefault(); keysOpen.set(true); return }
  if (inSettings()) return;
  if (s.v.calendar) { const f = CAL[e.key]; if (f && !e.shiftKey) { e.preventDefault(); f() } return }
  if (s.cur && planKey(e, k)) e.preventDefault();
}

/** Delete from the keyboard asks first, in the words of the item menu's Delete. */
function DelConfirm() {
  const id = delAsk.use(), yes = useRef<HTMLButtonElement>(null), sure = id ? delText(id) : '';
  return <DialogShell open={!!id && !!sure} onClose={() => delAsk.set(null)} ovId="del-dlg" labelledBy="del-h" dismiss="backdrop"
    onOpenAutoFocus={e => { e.preventDefault(); yes.current?.focus() }}>
    <h2 id="del-h">{`${sure}?`}</h2><p>Undo puts it back.</p>
    <div className="btns">
      <button className="btn danger" id="del-yes" ref={yes} onClick={() => { const d = delAsk.get(); delAsk.set(null); if (d) del(d) }}><Ico n="trash" />Delete</button>
      <button className="btn" id="del-no" onClick={() => delAsk.set(null)}>Cancel</button>
    </div>
  </DialogShell>;
}

export function Keys() {
  useEffect(() => { document.addEventListener('keydown', keydown); return () => document.removeEventListener('keydown', keydown) }, []);
  return <DelConfirm />;
}
