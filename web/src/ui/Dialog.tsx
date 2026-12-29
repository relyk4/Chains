// The modal dialog shell (docs/DESIGN.md, Dialog): Radix Dialog on the classic markup, .ov the backdrop (with the
// dialog's classic id) and .dlg the box. Every dialog picks what closes it (#211):
// - 'backdrop': Esc, its buttons and a click or tap on the backdrop itself (Settings, Holidays, Import's empty form);
// - 'form': the same while `dirty` is false; once something changed, a backdrop click is refused with a nudge on the
//   buttons and the hint "You have unsaved changes: Save or Cancel";
// - 'any': also any click outside (Quick find and the shortcuts list);
// - 'none': only its buttons (the save conflict, which must be answered).
// The browser's Back and Forward do what a click on the backdrop does (state/dialogs.ts).
// Only the backdrop itself counts: a click in a menu or date picker opened from the dialog, or in a dialog stacked over
// it, lands outside the box but not on this backdrop, so it never closes the dialog under it. While such a pop-up is
// open, a backdrop click closes only the pop-up.
import * as Dialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { dialogs, type OpenDialog } from '../state/dialogs';
import { useBack } from './back';
import { IconButton } from './controls';
import { InDialog } from './menus';

type Outside = { preventDefault: () => void; target: EventTarget | null };

/** onOpenAutoFocus for a question whose answer deletes or ends something: Enter as it opens cancels (#816). */
export function focusCancel(e: Event) {
  const no = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('.btns .btn')].find(b => b.textContent === 'Cancel');
  if (no) { e.preventDefault(); no.focus() }
}

/** onOpenAutoFocus for a dialog that opens by itself: the focus goes to the dialog, so a key meant for the field someone
 * was typing in presses nothing; Tab goes to its first button. */
export function focusBox(e: Event) { e.preventDefault(); (e.currentTarget as HTMLElement).focus() }

export function DialogShell({ open, onClose, ovId, top, className, id, label, labelledBy, describedBy, dismiss, dirty = false, live = false, onEscape, onKeyDown, onOpenAutoFocus, onCloseAutoFocus, children }: {
  open: boolean; onClose?: () => void; ovId?: string; top?: boolean; className?: string; id?: string;
  label?: string; labelledBy?: string; describedBy?: string; dismiss: 'backdrop' | 'form' | 'any' | 'none'; dirty?: boolean;
  /** Esc goes here instead of closing: 'nudge' shows the unsaved-changes nudge (dismiss 'form'). */
  onEscape?: () => 'nudge' | 'done';
  /** Its edits save as they're made (mutate()), so Undo still works while it's open (Keys.tsx). */
  live?: boolean;
  onKeyDown?: (e: KeyboardEvent) => void; onOpenAutoFocus?: (e: Event) => void; onCloseAutoFocus?: (e: Event) => void; children: ReactNode;
}) {
  const ov = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), [nudge, setNudge] = useState(0), back = useBack();
  // A dialog that names neither its title nor its description takes its first heading and its lead paragraph (#481).
  const name = () => {
    const b = box.current; if (!b) return;
    const link = (attr: string, el: Element | null, pre: string) => { if (!el) return; el.id ||= pre + (b.id || Math.random().toString(36).slice(2)); b.setAttribute(attr, el.id) };
    if (!label && !labelledBy) link('aria-labelledby', b.querySelector('h2, h3'), 'dlg-t-');
    if (!describedBy) link('aria-describedby', b.querySelector(':scope > p:not(.dlg-nudge), :scope > .panel-hd + p'), 'dlg-d-');
  };
  // Without its own close handler a dialog gives focus back to what opened it (useBack): Radix does only for its Trigger.
  const openFocus = (e: Event) => { name(); if (!onCloseAutoFocus) back.onOpenAutoFocus(e); onOpenAutoFocus?.(e) };
  const closeFocus = onCloseAutoFocus ?? back.onCloseAutoFocus;
  const esc = () => { if (onEscape?.() === 'nudge') setNudge(n => n + 1) };
  // The hint goes once the form is back as it was (or the dialog closes).
  if (nudge && (!dirty || !open)) setNudge(0);
  useLayoutEffect(() => {
    if (!open) return;
    const d: OpenDialog = { holds: dismiss === 'none' || dismiss === 'form' && dirty, nudge: () => setNudge(n => n + 1), close: () => onClose?.() };
    dialogs.add(d);
    return () => { dialogs.delete(d) };
  }, [open, dismiss, dirty, onClose]);
  const outside = dismiss === 'any' ? undefined : (e: Outside) => {
    if (dismiss === 'none' || e.target !== ov.current || document.querySelector('.menu.indlg')) { e.preventDefault(); return }
    if (dismiss === 'form' && dirty) { e.preventDefault(); setNudge(n => n + 1) }
  };
  // Radix sends a pointerdown and then a focus-outside for one click; count the nudge once.
  const focusOut = dismiss === 'any' ? undefined : (e: Event) => e.preventDefault();
  return <Dialog.Root open={open} onOpenChange={o => { if (!o) onClose?.() }}>
    <Dialog.Portal>
      <Dialog.Overlay className={top ? 'ov top' : 'ov'} id={ovId} ref={ov}>
        <Dialog.Content ref={box} className={'dlg' + (className ? ' ' + className : '') + (nudge ? ' nudge' : '')} id={id} aria-modal="true" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy}
          data-nudge={nudge ? nudge % 2 : undefined} data-live={live ? '' : undefined}
          onEscapeKeyDown={onEscape ? e => { e.preventDefault(); esc() } : dismiss === 'none' ? e => e.preventDefault() : undefined} onPointerDownOutside={outside} onFocusOutside={focusOut}
          onKeyDown={onKeyDown} onOpenAutoFocus={openFocus} onCloseAutoFocus={closeFocus}>
          <InDialog value>{children}</InDialog>
          {/* Last, so the dialog's own first control still takes focus. A .flush dialog lays out its own header. */}
          {dismiss === 'none' || !onClose || className?.split(' ').includes('flush') ? null : <IconButton icon="x" className="quiet dlg-x" label="Close" onClick={onEscape ? esc : onClose} />}
          {/* Always present, so the status region exists before its text arrives; a new span per nudge is announced each time. */}
          {dismiss === 'form' ? <p className="dlg-nudge" role="status">{nudge ? <span key={nudge}>You have unsaved changes: Save or Cancel</span> : null}</p> : null}
        </Dialog.Content>
      </Dialog.Overlay>
    </Dialog.Portal>
  </Dialog.Root>;
}
