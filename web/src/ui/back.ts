// Focus back to the opener when a dialog closes (core.js dlgOpen/dlgClose). Radix Dialog returns focus only to its own
// Trigger, and these dialogs open from many places (a key, a menu item, the rail), so each remembers what had focus.
import { useRef } from 'react';

/** What had focus, or for a menu item the menu's button: the item is gone by the time the dialog closes (#255). */
function openerOf(a: HTMLElement | null): HTMLElement | null {
  const m = a?.closest<HTMLElement>('[role="menu"]');
  return (m?.id ? document.querySelector<HTMLElement>(`[aria-controls="${m.id}"]`) : null) ?? (a === document.body ? null : a);
}
/** Where focus came from as it first entered each dialog. One whose own field has autoFocus is focused before Radix
 * looks, so it gets no open event to remember it by (#648). */
const came = new WeakMap<EventTarget, HTMLElement>();
/** The button of the list one of whose choices has the focus: a picked choice is off the page before a dialog it opens can look (#1030). */
let picker: HTMLElement | null = null;
document.addEventListener('focusin', e => {
  const l = e.target instanceof Element ? e.target.closest('[role="listbox"]') : null;
  picker = l?.id ? document.querySelector<HTMLElement>(`button[aria-controls="${l.id}"]`) : null;
  const d = e.target instanceof Element ? e.target.closest('[role="dialog"]') : null, a = e.relatedTarget;
  if (!d || came.has(d) || !(a instanceof HTMLElement) || d.contains(a)) return;
  const b = openerOf(a);
  if (b) came.set(d, b);
}, true);

/** Where focus goes when what had it is gone or off: the heading of `near`, else of the dialog still open, or of the page. */
export function toHeading(d: Document, near?: Element | null) {
  const box = near?.isConnected ? near as HTMLElement : [...d.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? d.querySelector('main');
  for (const el of box ? [...box.querySelectorAll<HTMLElement>('h1, h2, h3'), box] : []) {
    el.tabIndex = -1; el.focus();
    if (d.activeElement === el) return;
  }
}
/** Focus back to b, or the button drawn in its place. A list that comes in later may still take it off the page (a deleted
 * idea's row, #992): then the focus goes on to the heading. */
export function giveBack(b: HTMLElement) {
  const d = b.ownerDocument, to = b.isConnected ? b : b.id ? d.getElementById(b.id) : null; to?.focus();
  if (!to || d.activeElement !== to) { toHeading(d); return }
  const seen = new MutationObserver(() => {
    if (d.activeElement === to) return;
    seen.disconnect();
    if (!to.isConnected && d.activeElement === d.body) giveBack(to);
  });
  seen.observe(d.body, { childList: true, subtree: true });
}

/** A button drawn anew meanwhile (the page's first objective moves Add) is found again by its id.
 * first: what to focus on open; without it Radix focuses the dialog's first control. */
export function useBack(first?: () => HTMLElement | null | undefined) {
  const opener = useRef<HTMLElement | null>(null), skip = useRef(false);
  return {
    /** A close that moves focus elsewhere itself (Quick find's pick) calls this first. */
    stay: () => { skip.current = true },
    onOpenAutoFocus(e: Event) { opener.current = openerOf(document.activeElement as HTMLElement | null) ?? picker; skip.current = false; if (first) { e.preventDefault(); first()?.focus() } },
    onCloseAutoFocus(e: Event) {
      e.preventDefault();
      const b = opener.current ?? (e.target ? came.get(e.target) : undefined); opener.current = null;
      if (!skip.current && b) giveBack(b);
    },
  };
}
