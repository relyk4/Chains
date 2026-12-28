// When the What's new card keeps out of the way (#988): something is being typed or left half filled in, or a panel, the
// phone's sidebar, picked rows or a full screen view has the corner. Dialogs cover it by themselves (news.css).
import { useEffect, useState } from 'react';
import { useStore } from '../state/hooks';

const TYPES = 'textarea,[contenteditable=true],input:not([type=search],[type=checkbox],[type=radio],[type=button],[type=file])';

/** Held back on this page or view (key) from the first time something is in its way until the person goes somewhere else,
 * so it doesn't come and go between one cell typed in and the next. */
export function useHeldBack(key: string): boolean {
  const busy = useStore(s => !!(s.v.sel || s.v.selRel || s.v.calOpen || s.v.histOpen || s.v.railOpen || s.v.full || s.v.msel.length));
  const [at, setAt] = useState(''), [draft, setDraft] = useState(false);
  if (busy && at !== key) setAt(key);
  useEffect(() => {
    // The last field typed in that belongs to a form: until it is sent, emptied or gone, the form is half filled in.
    let last: HTMLInputElement | null = null, was = '', t = 0;
    const look = () => {
      const a = document.activeElement, open = !!last?.isConnected && last.value.trim() !== '' && last.value !== was;
      setDraft(open);
      if (open || a?.matches(TYPES)) setAt(key);
    };
    const later = () => { cancelAnimationFrame(t); t = requestAnimationFrame(look) };
    const input = (e: Event) => { const el = e.target as HTMLInputElement; if (el.matches(TYPES) && el.closest('form')) { if (el !== last) { last = el; was = el.defaultValue } } later() };
    const on = ['focusin', 'focusout', 'click', 'keyup'] as const;
    for (const k of on) document.addEventListener(k, later, true);
    document.addEventListener('input', input, true);
    later();
    return () => { cancelAnimationFrame(t); for (const k of on) document.removeEventListener(k, later, true); document.removeEventListener('input', input, true) };
  }, [key]);
  return at === key || busy || draft;
}
