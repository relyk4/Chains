// Focus back to the opener when a dialog closes (core.js dlgOpen/dlgClose). Radix Dialog returns focus only to its own
// Trigger, and these dialogs open from many places (a key, a menu item, the rail), so each remembers what had focus.
import { useRef } from 'react';

/** What had focus, or for a menu item the menu's button: the item is gone by the time the dialog closes (#255). */
function opened(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null, m = a?.closest<HTMLElement>('[role="menu"]');
  return (m?.id ? document.querySelector<HTMLElement>(`[aria-controls="${m.id}"]`) : null) ?? (a === document.body ? null : a);
}

/** first: what to focus on open; without it Radix focuses the dialog's first control. */
export function useBack(first?: () => HTMLElement | null | undefined) {
  const opener = useRef<HTMLElement | null>(null), skip = useRef(false);
  return {
    /** A close that moves focus elsewhere itself (Quick find's pick) calls this first. */
    stay: () => { skip.current = true },
    onOpenAutoFocus(e: Event) { opener.current = opened(); skip.current = false; if (first) { e.preventDefault(); first()?.focus() } },
    onCloseAutoFocus(e: Event) { e.preventDefault(); const b = opener.current; opener.current = null; if (!skip.current && b?.isConnected) b.focus() },
  };
}
