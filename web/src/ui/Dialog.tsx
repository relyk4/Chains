// The modal dialog shell (docs/DESIGN.md, Dialog): Radix Dialog on the classic markup, .ov the backdrop (with the
// dialog's classic id) and .dlg the box. Every dialog picks what closes it (#211):
// - 'backdrop': Esc, its buttons and a click or tap on the backdrop itself (Settings, Holidays, Import's empty form);
// - 'form': the same while `dirty` is false; once something changed, a backdrop click is refused with a nudge on the
//   buttons and the hint "You have unsaved changes: Save or Cancel";
// - 'any': also any click outside (Quick find and the shortcuts list);
// - 'none': only its buttons (the save conflict, which must be answered).
// Only the backdrop itself counts: a click in a menu or date picker opened from the dialog, or in a dialog stacked over
// it, lands outside the box but not on this backdrop, so it never closes the dialog under it. While such a pop-up is
// open, a backdrop click closes only the pop-up.
import * as Dialog from '@radix-ui/react-dialog';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { InDialog } from './menus';

/** What a dialog gives focus back to: the element that had it, or for a menu item the menu's button (the item is gone
 * by the time the dialog closes, #255). */
function opener(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null, m = a?.closest<HTMLElement>('[role="menu"]');
  return (m?.id ? document.querySelector<HTMLElement>(`[aria-controls="${m.id}"]`) : null) ?? (a === document.body ? null : a);
}

type Outside = { preventDefault: () => void; target: EventTarget | null };

export function DialogShell({ open, onClose, ovId, top, className, id, label, labelledBy, describedBy, dismiss, dirty = false, onKeyDown, onOpenAutoFocus, onCloseAutoFocus, children }: {
  open: boolean; onClose?: () => void; ovId?: string; top?: boolean; className?: string; id?: string;
  label?: string; labelledBy?: string; describedBy?: string; dismiss: 'backdrop' | 'form' | 'any' | 'none'; dirty?: boolean;
  onKeyDown?: (e: KeyboardEvent) => void; onOpenAutoFocus?: (e: Event) => void; onCloseAutoFocus?: (e: Event) => void; children: ReactNode;
}) {
  const ov = useRef<HTMLDivElement>(null), [nudge, setNudge] = useState(0), back = useRef<HTMLElement | null>(null);
  // Without its own close handler a dialog gives focus back to what opened it: Radix does only for its own Trigger.
  const openFocus = (e: Event) => { back.current = opener(); onOpenAutoFocus?.(e) };
  const closeFocus = onCloseAutoFocus ?? ((e: Event) => { const b = back.current; back.current = null; if (b?.isConnected) { e.preventDefault(); b.focus() } });
  // The hint goes once the form is back as it was (or the dialog closes).
  if (nudge && (!dirty || !open)) setNudge(0);
  const outside = dismiss === 'any' ? undefined : (e: Outside) => {
    if (dismiss === 'none' || e.target !== ov.current || document.querySelector('.menu.indlg')) { e.preventDefault(); return }
    if (dismiss === 'form' && dirty) { e.preventDefault(); setNudge(n => n + 1) }
  };
  // Radix sends a pointerdown and then a focus-outside for one click; count the nudge once.
  const focusOut = dismiss === 'any' ? undefined : (e: Event) => e.preventDefault();
  return <Dialog.Root open={open} onOpenChange={o => { if (!o) onClose?.() }}>
    <Dialog.Portal>
      <Dialog.Overlay className={top ? 'ov top' : 'ov'} id={ovId} ref={ov}>
        <Dialog.Content className={'dlg' + (className ? ' ' + className : '') + (nudge ? ' nudge' : '')} id={id} aria-modal="true" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy}
          data-nudge={nudge ? nudge % 2 : undefined}
          onEscapeKeyDown={dismiss === 'none' ? e => e.preventDefault() : undefined} onPointerDownOutside={outside} onFocusOutside={focusOut}
          onKeyDown={onKeyDown} onOpenAutoFocus={openFocus} onCloseAutoFocus={closeFocus}>
          <InDialog value>{children}</InDialog>
          {/* Always present, so the status region exists before its text arrives; a new span per nudge is announced each time. */}
          {dismiss === 'form' ? <p className="dlg-nudge" role="status">{nudge ? <span key={nudge}>You have unsaved changes: Save or Cancel</span> : null}</p> : null}
        </Dialog.Content>
      </Dialog.Overlay>
    </Dialog.Portal>
  </Dialog.Root>;
}
