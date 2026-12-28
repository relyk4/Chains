// The short messages at the foot of the page (docs/DESIGN.md, Toast), on @radix-ui/react-toast. state/store.ts keeps the
// list and says which message gives way to which; Radix times each one, holds them all while the pointer or the focus is
// on one or the window is in the back, and closes one on a swipe.
import { FocusScope } from '@radix-ui/react-focus-scope';
import * as T from '@radix-ui/react-toast';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { TOASTS_MAX, type ToastMsg } from '../model/toastStack';
import { useStore } from '../state/hooks';
import { newestToast, TOAST_ACT_MS, TOAST_MS, toastShut } from '../state/store';
import { IconButton } from './controls';

/** Each message's time left when it stepped out for an Esc (below), so it doesn't start over. */
const left = new WeakMap<ToastMsg, number>();
/** How long a closed message keeps its place where there is no pointer to wait for: a second tap comes sooner. */
const HOLD_MS = 500;

/** Enter held down on a message's button would press whatever has the focus next. */
function stopRepeat() {
  const off = () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', off, true) };
  const down = (e: KeyboardEvent) => { if (e.repeat) { e.preventDefault(); e.stopPropagation() } else off() };
  window.addEventListener('keydown', down, true); window.addEventListener('keyup', off, true);
}

/** Tells when a message has faded out and left the page. */
function Gone({ then }: { then: () => void }) {
  useEffect(() => then, [then]);
  return null;
}

/** One message. last: the newest of those shown, which has the ids. alone: no other is there. wait: F8 is here, perhaps before Radix
 * listens for the focus, which it does a moment after the first message shows. */
function Message({ t, last, alone, wait, leave }: { t: ToastMsg; last: boolean; alone: boolean; wait: boolean; leave: () => void }) {
  const [ms] = useState(() => left.get(t) ?? (t.act ? TOAST_ACT_MS : TOAST_MS)), run = useRef({ ms, since: 0 }), clicked = useRef(false), touch = useRef(false), li = useRef<HTMLLIElement>(null);
  const [held, setHeld] = useState(false), [open, setOpen] = useState(true), [back] = useState(() => left.has(t)), pause = () => { const r = run.current; if (r.since) { r.ms -= Date.now() - r.since; r.since = 0 } }, { n } = t;
  useEffect(() => {
    const r = run.current;
    r.since = Date.now();
    return () => { if (r.since) r.ms -= Date.now() - r.since; left.set(t, Math.max(1, r.ms)) };
  }, [t]);
  useEffect(() => {
    if (!held) return;
    const el = li.current, shut = () => toastShut(n), still = !alone && !touch.current && el?.matches(':hover'), timer = still ? 0 : setTimeout(shut, HOLD_MS);
    if (still) el!.addEventListener('pointerleave', shut);
    return () => { clearTimeout(timer); el?.removeEventListener('pointerleave', shut) };
  }, [held, alone, n]);
  // An Esc takes the messages away for a moment, and a closed one doesn't come back.
  useEffect(() => held ? () => toastShut(n) : undefined, [held, n]);
  const gone = useCallback(() => toastShut(n), [n]);
  const press = (e: MouseEvent) => { clicked.current = e.detail > 0; if (!clicked.current) stopRepeat() };
  return <T.Root ref={li} className={'toast' + (t.still || back ? ' still' : '') + (held ? ' held' : '')} id={last ? 'toast' : undefined} data-toast={n} duration={held || wait ? Infinity : ms} aria-hidden={held || undefined} tabIndex={held ? -1 : 0}
    onPointerDown={e => { touch.current = e.pointerType !== 'mouse' }} onMouseDown={e => { if (held) e.preventDefault() }}
    style={{ pointerEvents: undefined }} open={open} onOpenChange={() => { leave(); if (clicked.current && !held) setHeld(true); else setOpen(false) }} onPause={pause} onResume={() => { run.current.since = Date.now() }}>
    {open ? null : <Gone then={gone} />}
    <T.Description className="toast-m">{t.msg}</T.Description>
    {t.act ? <T.Action asChild altText={t.act.label} onClick={e => { press(e); t.act!.run() }}><button className="btn sm toast-act" id={last ? 'toast-act' : undefined}>{t.act.label}</button></T.Action> : null}
    <T.Close asChild onClick={press}><IconButton icon="x" className="quiet toast-x" label="Close" /></T.Close>
  </T.Root>;
}

export function Toasts() {
  const all = useStore(s => s.toasts), last = useStore(s => newestToast(s.toasts)), some = all.length > 0, shown = all.slice(0, TOASTS_MAX), top = newestToast(shown);
  const box = useRef<HTMLOListElement>(null), from = useRef<Element | null>(null);
  // Radix says each message once, as its box appears, so again whenever the boxes come back after an Esc (below). The
  // page's own status line says them instead, from the moment they are sent, and Radix speaks into nothing.
  const [mute] = useState(() => document.createElement('div')), [away, setAway] = useState(false);
  // F8 brought the focus here. A dialog keeps the focus to itself, and lets go while another focus scope is there.
  const [keys, setKeys] = useState(false);
  /** Focus goes back to where it was, or the other messages would wait for good. */
  const leave = () => {
    if (!box.current?.contains(document.activeElement)) return;
    if (from.current instanceof HTMLElement && from.current.isConnected && from.current !== document.body) from.current.focus(); else (document.activeElement as HTMLElement).blur();
  };
  // Native events: Radix moves the messages into its list, so React's own don't pass through it.
  useEffect(() => {
    const el = box.current!, outside = (e: FocusEvent) => !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget));
    const enter = (e: FocusEvent) => { if (outside(e)) from.current = e.relatedTarget as Element | null };
    const exit = (e: FocusEvent) => {
      if (!outside(e)) return;
      setKeys(false);
      // Tab past the last message would land on the page under an open dialog.
      const at = from.current, ov = at?.closest('.ov');
      if (ov?.isConnected && !(e.relatedTarget instanceof Node && ov.contains(e.relatedTarget))) (at as HTMLElement).focus();
    };
    el.addEventListener('focusin', enter); el.addEventListener('focusout', exit);
    return () => { el.removeEventListener('focusin', enter); el.removeEventListener('focusout', exit) };
  }, []);
  useEffect(() => {
    if (!some) return;
    let back: ReturnType<typeof setTimeout> | undefined;
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement;
      if (e.key === 'F8') { e.preventDefault(); if (!box.current?.contains(on)) { from.current = on; setKeys(true) } return }
      if (e.key !== 'Escape') return;
      if (on && box.current?.contains(on)) {
        e.preventDefault(); e.stopPropagation();
        const n = on.closest<HTMLElement>('[data-toast]')?.dataset.toast;
        leave(); if (n) toastShut(+n);
        return;
      }
      // Esc belongs to the dialog, menu or selection the person is in. Radix gives it to the layer opened last, which a
      // message would be, so the messages step out while the key goes through.
      flushSync(() => setAway(true));
      clearTimeout(back); back = setTimeout(() => setAway(false));
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); clearTimeout(back); setAway(false) };
  }, [some]);
  return <T.Provider label="Message" swipeDirection="right" announcerContainer={mute}>
    <div className="vh" role="status" aria-live="polite">{last ? <span key={last.n}>{last.msg}{last.act ? ` ${last.act.label}: press F8, then Tab.` : ''}</span> : null}</div>
    {(away ? [] : shown).map(t => <Message key={t.n} t={t} last={t === top} alone={all.length === 1} wait={keys} leave={leave} />)}
    <T.Viewport ref={box} className="toasts" label="Messages (F8)" hotkey={[]} />
    {keys && some ? <FocusScope className="vh" onMountAutoFocus={e => { e.preventDefault(); const ts = box.current?.querySelectorAll<HTMLElement>('[data-toast]:not(.held)'); ts?.[ts.length - 1]?.focus() }} onUnmountAutoFocus={e => e.preventDefault()} /> : null}
  </T.Provider>;
}
