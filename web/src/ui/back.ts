// Focus back to the opener when a dialog closes (core.js dlgOpen/dlgClose). Radix Dialog returns focus only to its own
// Trigger, and these dialogs open from many places (a key, a menu item, the rail), so each remembers what had focus.
import { useRef } from 'react';

/** Finds one place focus can go back to; null when it is gone. */
type Find = () => HTMLElement | null;
/** a, or the one drawn in its place: by its id, or by its item and which of the row's look-alikes it was (a Backlog row
 * moves to its new sprint; its Owner and Story points buttons differ only in place). */
function again(a: HTMLElement): Find {
  const d = a.ownerDocument, row = a.id ? null : a.closest<HTMLElement>('[data-id]');
  const alike = (r: HTMLElement) => (a === row ? [r] : [...r.querySelectorAll<HTMLElement>(a.tagName)]).filter(e => e.tagName === a.tagName && e.classList[0] === a.classList[0] && !e.closest('[hidden]'));
  const n = row ? alike(row).indexOf(a) : -1;
  return () => a.isConnected ? a : a.id ? d.getElementById(a.id)
    : row ? [...d.querySelectorAll<HTMLElement>(`[data-id="${row.dataset.id}"]`)].map(r => alike(r)[n]).find(Boolean) ?? null : null;
}
/** Layers with no button of their own, by id: each gives the focus back its own way (the right-click menu). */
export const layerBack = new Map<string, () => void>();
/** Where focus can go back to, best first: what had it, then the button of the menu, list or popover that was in, and so
 * on out. Those close as a dialog opens over them. A menu or list is always gone by then, so its button comes first (#255). */
function openerOf(a: HTMLElement | null): Find[] {
  const out: Find[] = [];
  for (let el = a; el && el !== el.ownerDocument.body;) {
    const d = el.ownerDocument, l = el.closest<HTMLElement>('[role="menu"],[role="listbox"],[role="dialog"]'), own = l && layerBack.get(l.id);
    if (!l || l.matches('[role="dialog"]')) out.push(again(el));
    if (own) out.push(() => { own(); return d.activeElement as HTMLElement | null });
    const b = l?.id ? d.querySelector<HTMLElement>(`[aria-controls="${l.id}"]`) : null;
    el = b && !l!.contains(b) ? b : null;
  }
  if (a && !out.length && a !== a.ownerDocument.body) out.push(again(a));
  return out;
}
/** Where focus came from as it first entered each dialog. One whose own field has autoFocus is focused before Radix
 * looks, so it gets no open event to remember it by (#648). */
const came = new WeakMap<EventTarget, Find[]>();
/** The button of the list one of whose choices has the focus: a picked choice is off the page before a dialog it opens can look (#1030). */
let picker: HTMLElement | null = null;
document.addEventListener('focusin', e => {
  const l = e.target instanceof Element ? e.target.closest('[role="listbox"]') : null;
  picker = l?.id ? document.querySelector<HTMLElement>(`button[aria-controls="${l.id}"]`) : null;
  const d = e.target instanceof Element ? e.target.closest('[role="dialog"]') : null, a = e.relatedTarget;
  if (!d || came.has(d) || !(a instanceof HTMLElement) || d.contains(a)) return;
  const b = openerOf(a);
  if (b.length) came.set(d, b);
}, true);

/** Where focus goes when what had it is gone or off: the heading of `near`, else of the dialog still open, or of the page. */
export function toHeading(d: Document, near?: Element | null) {
  const box = near?.isConnected ? near as HTMLElement : [...d.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? d.querySelector('main');
  for (const el of box ? [...box.querySelectorAll<HTMLElement>('h1, h2, h3'), box] : []) {
    el.tabIndex = -1; el.focus();
    if (d.activeElement === el) return;
  }
}
/** Focus back to the first of these that takes it, else to the heading. A list that comes in later may still take it off the
 * page (a deleted idea's row, #992): then the focus goes on to the heading, until the next key or press. A layer closing
 * with it inside puts the focus back itself, which comes first. */
function giveTo(d: Document, finds: Find[]) {
  let to: HTMLElement | null = null;
  for (const f of finds) { const el = f(); el?.focus(); if (el && el !== d.body && d.activeElement === el) { to = el; break } }
  if (!to) { toHeading(d); return }
  const end = () => { seen.disconnect(); d.removeEventListener('keydown', end, true); d.removeEventListener('pointerdown', end, true) };
  const seen = new MutationObserver(() => {
    if (d.activeElement === to) return;
    end();
    // After Radix's own timer for the layer that closed.
    if (!to.isConnected) setTimeout(() => { if (d.activeElement === d.body) giveTo(d, finds) });
  });
  seen.observe(d.body, { childList: true, subtree: true });
  d.addEventListener('keydown', end, true); d.addEventListener('pointerdown', end, true);
}
/** Focus back to b, or the button drawn in its place. */
export const giveBack = (b: HTMLElement) => giveTo(b.ownerDocument, [again(b)]);

/** A button drawn anew meanwhile (the page's first objective moves Add) is found again by its id.
 * first: what to focus on open; without it Radix focuses the dialog's first control. */
export function useBack(first?: () => HTMLElement | null | undefined) {
  const opener = useRef<Find[]>([]), skip = useRef(false);
  return {
    /** A close that moves focus elsewhere itself (a pick in search) calls this first. What it returns gives the focus back
     * after all, for an action that starts from there. */
    stay: () => { skip.current = true; const b = opener.current; return () => { if (b.length) giveTo(document, b) } },
    onOpenAutoFocus(e: Event) { const b = openerOf(document.activeElement as HTMLElement | null); opener.current = b.length || !picker ? b : openerOf(picker); skip.current = false; if (first) { e.preventDefault(); first()?.focus() } },
    onCloseAutoFocus(e: Event) {
      e.preventDefault();
      const b = opener.current.length ? opener.current : (e.target && came.get(e.target)) || []; opener.current = [];
      if (!skip.current && b.length) giveTo(document, b);
    },
  };
}
