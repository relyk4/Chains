// Tooltips (docs/DESIGN.md, Tooltip): one look for every hint, on @radix-ui/react-tooltip, instead of the browser's
// title. TipProvider at the root sets the delay; Tip wraps one element, which keeps its own DOM, ids and handlers.
// The drawn views (map, Gantt, Grid rows, releases) have hundreds of hinted elements, so they carry data-tip instead and
// share TipLayer's one tooltip, which follows the pointer or keyboard focus to them.
import * as T from '@radix-ui/react-tooltip';
import { useEffect, useRef, useState, type FocusEvent as RFocusEvent, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

/** True while focus is moving by Tab, or by arrows along a chart's marks ([data-rove]): only then does focus show a tip. Focus put back on a menu's button as it closes,
 * or moved by a script, shows none (it would cover what the user is reading or press Esc into). */
let tabbed = false;

/** The page's tooltip timing: a short wait before the first, none while moving between neighbours. */
export function TipProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { tabbed = e.key === 'Tab' || e.key.startsWith('Arrow') && e.target instanceof Element && !!e.target.closest('[data-rove]') }, press = () => { tabbed = false };
    window.addEventListener('keydown', key, true); window.addEventListener('pointerdown', press, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', press, true) };
  }, []);
  return <T.Provider delayDuration={400} skipDelayDuration={300}>{children}</T.Provider>;
}

/**
 * Shows `tip` on hover and keyboard focus of its one child (an element that takes a ref); an empty tip shows nothing. Any
 * other props (a Radix trigger's, when a Tip is a menu's trigger) pass through to the child, merged with its own. A
 * disabled button gets no pointer events, so `wrap` puts it in a span that takes the hover. The tip describes: give an
 * icon-only control its name with aria-label.
 */
export function Tip({ tip, side = 'top', wrap, children, ...pass }: { tip?: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; wrap?: boolean; children: ReactElement } & Record<string, unknown>) {
  const has = tip !== undefined && tip !== null && tip !== false && tip !== '', [open, setOpen] = useState(false);
  // Set while the pointer rests on a control that lost focus (a click opened its menu): Radix would show the tip again at
  // the next move, over what just opened. It waits for the pointer to leave, or for Tab to come back.
  const quiet = useRef(false);
  // Radix would take Esc for itself (closing only the tip, and keeping it from a dialog, menu or page shortcut). The tip
  // is closed first, from window's capture phase, so its layer is gone before the key reaches the document.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') flushSync(() => setOpen(false)) };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [open]);
  return <T.Root open={has && open} onOpenChange={o => setOpen(o && !quiet.current)}>
    <T.Trigger asChild data-tipsay={typeof tip === 'string' && tip || undefined} {...pass} onFocus={(e: RFocusEvent<HTMLElement>) => { (pass.onFocus as ((e: RFocusEvent<HTMLElement>) => void) | undefined)?.(e); if (tabbed) quiet.current = false; else e.preventDefault() }}
      // Blur, or a click by key (Enter, which Radix doesn't close on as it does a press), ends the tip: the control may
      // have moved away under it (the phone sidebar closing).
      onBlur={(e: RFocusEvent<HTMLElement>) => { (pass.onBlur as ((e: RFocusEvent<HTMLElement>) => void) | undefined)?.(e); quiet.current = e.currentTarget.matches(':hover'); setOpen(false) }}
      onPointerLeave={(e: RPointerEvent<HTMLElement>) => { (pass.onPointerLeave as ((e: RPointerEvent<HTMLElement>) => void) | undefined)?.(e); quiet.current = false }}
      onClick={(e: RMouseEvent<HTMLElement>) => { (pass.onClick as ((e: RMouseEvent<HTMLElement>) => void) | undefined)?.(e); setOpen(false) }}>{wrap ? <span className="tipw">{children}</span> : children}</T.Trigger>
    {has ? <T.Portal><T.Content className="tip" side={side} sideOffset={6} collisionPadding={8}>{tip}</T.Content></T.Portal> : null}
  </T.Root>;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Gives a hinted element (data-tip, or a Tip's data-tipsay) its hint as its description, for a screen reader, which
 * never hovers (#934): what the hint says beyond the element's own name or text. A Tip's wrap describes the button in it. */
function describe(el: Element) {
  const to = el.classList.contains('tipw') ? el.firstElementChild ?? el : el;
  const tip = squash(el.getAttribute('data-tip') ?? el.getAttribute('data-tipsay') ?? ''), name = squash(to.getAttribute('aria-label') ?? to.textContent);
  // "Undo (Ctrl+Z)" on Undo leaves the key; "Import a CSV…" on Import reads on from the name, so it stays whole.
  const more = name && tip.startsWith(name) ? tip.slice(name.length) : '', say = name.toLowerCase().includes(tip.toLowerCase()) ? '' : /^ ?[.,:;(]/.test(more) ? more.replace(/^[ .,:;]+/, '') : tip;
  if (say) to.setAttribute('aria-description', say); else to.removeAttribute('aria-description');
}
const HINTED = '[data-tip],[data-tipsay]';
/** Keeps the descriptions as the page is drawn. Not in each component: the drawn views' marks are plain elements. */
function useDescriptions() {
  useEffect(() => {
    const all = (n: Node) => { if (!(n instanceof Element)) return; if (n.matches(HINTED)) describe(n); n.querySelectorAll(HINTED).forEach(describe) };
    all(document.body);
    const ob = new MutationObserver(ms => { for (const m of ms) if (m.type === 'childList') m.addedNodes.forEach(all); else describe(m.target as Element) });
    ob.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tip', 'data-tipsay'] });
    return () => ob.disconnect();
  }, []);
}

/** A pending or shown data-tip: its element, text and box (read in the event, not while rendering). */
interface Shown { text: string; box: { left: number; top: number; width: number; height: number } }
const DELAY = 400, SKIP = 300;
/** A hint longer than this, or on several lines, gets the wide tooltip that keeps line breaks (.tipl). */
const LONG = 120;

/** The one tooltip for every [data-tip] element: after DELAY on hover (none within SKIP of the last), at once on keyboard focus. */
export function TipLayer() {
  const [t, setT] = useState<Shown | null>(null);
  useDescriptions();
  useEffect(() => {
    let timer = 0, cur: Element | null = null, last = 0;
    // A [data-tipcut] element (a Grid note) shows its hint only when its text is on several lines or cut off; "child"
    // says its first child is the part that's cut (a Select's words).
    // One marked [data-tipat] (a long, bent line, whose box says little) shows it where the pointer came onto it.
    const show = (el: Element, x?: number, y?: number) => { const cut = el.getAttribute('data-tipcut'), box = cut === 'child' ? el.firstElementChild ?? el : el; if (cut !== null && !el.getAttribute('data-tip')!.includes('\n') && box.scrollWidth <= box.clientWidth) return; const r = x !== undefined && el.hasAttribute('data-tipat') ? new DOMRect(x, y, 0, 0) : el.getBoundingClientRect(); setT({ text: el.getAttribute('data-tip')!, box: { left: r.left, top: r.top, width: r.width, height: r.height } }) };
    const hide = () => { clearTimeout(timer); if (cur) last = performance.now(); cur = null; setT(null) };
    const over = (e: PointerEvent) => {
      if (e.buttons) { hide(); return } // a drag is under way: no tip over what it passes
      const el = e.pointerType === 'touch' ? null : (e.target as Element).closest?.('[data-tip]') ?? null;
      if (el === cur) return;
      hide(); if (!el) return;
      cur = el; timer = window.setTimeout(() => show(el, e.clientX, e.clientY), performance.now() - last < SKIP ? 0 : DELAY);
    };
    const focus = (e: FocusEvent) => {
      const t = e.target as Element;
      if (!tabbed || !t.matches?.(':focus-visible')) return;
      // A button whose cut-off words are in a part of it (a log's row) shows that part's hint.
      const el = t.matches('[data-tip]') ? t : t.matches('button,a') ? t.querySelector('[data-tipcut]') : null;
      if (el) { hide(); cur = el; show(el) }
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && cur) flushSync(hide) };
    document.addEventListener('pointerover', over); document.addEventListener('pointerdown', hide, true); document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide); document.addEventListener('scroll', hide, true); window.addEventListener('keydown', esc, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', over); document.removeEventListener('pointerdown', hide, true); document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide); document.removeEventListener('scroll', hide, true); window.removeEventListener('keydown', esc, true);
    };
  }, []);
  const text = t?.text ?? '';
  return <T.Root open={!!text} onOpenChange={o => { if (!o) setT(null) }} disableHoverableContent>
    <T.Trigger asChild><span className="tipa" aria-hidden="true" style={t?.box}></span></T.Trigger>
    {text ? <T.Portal><T.Content className={text.includes('\n') || text.length > LONG ? 'tip tipl' : 'tip'} side="top" sideOffset={6} collisionPadding={8}>{text}</T.Content></T.Portal> : null}
  </T.Root>;
}
