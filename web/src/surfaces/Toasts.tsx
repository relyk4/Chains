// The short messages at the foot of the page (docs/DESIGN.md, Toast), on @radix-ui/react-toast. state/store.ts keeps the
// list and says which message gives way to which; Radix times each one, holds them all while the pointer or the focus is
// on one or the window is in the back, and closes one on a swipe.
import { FocusScope } from '@radix-ui/react-focus-scope';
import * as T from '@radix-ui/react-toast';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useStore } from '../state/hooks';
import { newestToast, store, TOAST_ACT_MS, TOAST_MS, TOASTS_MAX, toastShut, type ToastMsg } from '../state/store';
import { IconButton } from '../ui/controls';

/** Tells when a message closed by its time or a button has faded out and left the page. */
function Gone({ n, closing }: { n: number; closing: RefObject<boolean> }) {
  useEffect(() => () => { if (closing.current) toastShut(n) }, [n, closing]);
  return null;
}

/** One message; last: the newest, which has the ids. Focus leaves as it starts to close, not once it has faded. */
function Message({ t, last, still, leave }: { t: ToastMsg; last: boolean; still: boolean; leave: () => void }) {
  const closing = useRef(false);
  return <T.Root className={'toast' + (still ? ' still' : '')} id={last ? 'toast' : undefined} data-toast={t.n} duration={t.act ? TOAST_ACT_MS : TOAST_MS}
    style={{ pointerEvents: undefined }} onOpenChange={() => { closing.current = true; leave() }}>
    <Gone n={t.n} closing={closing} />
    <T.Description className="toast-m">{t.msg}</T.Description>
    {t.act ? <T.Action asChild altText={t.act.label} onClick={t.act.run}><button className="btn sm toast-act" id={last ? 'toast-act' : undefined}>{t.act.label}</button></T.Action> : null}
    <T.Close asChild><IconButton icon="x" className="quiet toast-x" label="Close" /></T.Close>
  </T.Root>;
}

export function Toasts() {
  const all = useStore(s => s.toasts), last = useStore(s => newestToast(s.toasts)), some = all.length > 0;
  const box = useRef<HTMLOListElement>(null), from = useRef<Element | null>(null);
  // Radix says each message once, as its box appears, so again whenever the boxes come back after an Esc (below). The
  // page's own status line says them instead, from the moment they are sent, and Radix speaks into nothing.
  const [mute] = useState(() => document.createElement('div')), [away, setAway] = useState(false);
  // The newest message as the last Esc went through: those up to it come back without motion.
  const [seen, setSeen] = useState(0);
  // F8 brought the focus here. A dialog keeps the focus to itself, and lets go while another focus scope is there.
  const [keys, setKeys] = useState(false);
  /** Focus goes back to where it was, or the other messages would wait for good. */
  const leave = () => {
    if (!box.current?.contains(document.activeElement)) return;
    if (from.current instanceof HTMLElement && from.current.isConnected) from.current.focus(); else (document.activeElement as HTMLElement).blur();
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
      flushSync(() => { setAway(true); setSeen(newestToast(store.get().toasts)?.n ?? 0) });
      clearTimeout(back); back = setTimeout(() => setAway(false));
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); clearTimeout(back); setAway(false) };
  }, [some]);
  return <T.Provider label="Message" swipeDirection="right" announcerContainer={mute}>
    <div className="vh" role="status" aria-live="polite">{last ? <span key={last.n}>{last.msg}{last.act ? ` ${last.act.label}: press F8, then Tab.` : ''}</span> : null}</div>
    {(away ? [] : all.slice(0, TOASTS_MAX)).map(t => <Message key={t.n} t={t} last={t === last} still={t.still || t.n <= seen} leave={leave} />)}
    <T.Viewport ref={box} className="toasts" label="Messages (F8)" hotkey={[]} />
    {keys && some ? <FocusScope className="vh" onMountAutoFocus={e => { e.preventDefault(); const ts = box.current?.querySelectorAll<HTMLElement>('[data-toast]'); ts?.[ts.length - 1]?.focus() }} onUnmountAutoFocus={e => e.preventDefault()} /> : null}
  </T.Provider>;
}
