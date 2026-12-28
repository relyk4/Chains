// When the What's new card keeps out of the way (#988): something is being typed or picked in a form, or a panel, the
// phone's sidebar, picked rows or a full screen view has the corner. Dialogs cover it by themselves (news.css).
import { useEffect, useState } from 'react';
import { chatOpen } from '../state/chat';
import { useStore } from '../state/hooks';

const TYPES = 'textarea,[contenteditable=true],input:not([type=search],[type=checkbox],[type=radio],[type=button],[type=file])';
/** A choice made by pressing something, which types nothing. */
const PICKS = 'select,input,[role=radio],[role=checkbox],[role=switch],[role=combobox],[aria-pressed],[aria-haspopup]';

/** Held back on this page or view (key) from the first time something is in its way until the person goes somewhere else,
 * so it doesn't come and go between one cell typed in and the next. Being in a field isn't enough: Tab passes through
 * them on its way to the card. */
export function useHeldBack(key: string): boolean {
  const busy = useStore(s => !!(s.v.sel || s.v.selRel || s.v.calOpen || s.v.histOpen || s.v.railOpen || s.v.full || s.v.msel.length)), chat = chatOpen.use();
  const [held, setHeld] = useState({ key, on: false });
  if (held.key !== key) setHeld({ key, on: false }); else if ((busy || chat) && !held.on) setHeld({ key, on: true });
  useEffect(() => {
    const typed = (e: Event) => { if (e.target instanceof Element && e.target.matches(TYPES)) setHeld({ key, on: true }) };
    const picked = (e: Event) => { if (e.target instanceof Element && e.target.closest('form') && e.target.closest(PICKS)) setHeld({ key, on: true }) };
    document.addEventListener('input', typed, true); document.addEventListener('click', picked, true);
    return () => { document.removeEventListener('input', typed, true); document.removeEventListener('click', picked, true) };
  }, [key]);
  return held.key === key && held.on || busy || chat;
}
