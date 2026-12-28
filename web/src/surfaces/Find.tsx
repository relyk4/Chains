// The Keyboard shortcuts sheet (?), from find.js, and openFind() for the search dialog (Search.tsx, #242). A Radix
// dialog on the classic markup (.ov.top > .dlg.flush.qf-dlg). While one is open it takes the keys it answers, so the
// page underneath doesn't act on them; Keys.tsx skips keys while any dialog is open.
import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { isMac, kl } from '../state/platform';
import { itemAddr } from '../model/itemAddr';
import { SHEET } from '../state/shortcuts';
import { setView } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { SearchField } from '../ui/SearchField';
import { findItem, keysOpen, selItem } from './commands';

/** Focus moves into the dialog, so the item the actions are for is noted first. */
export function openFind() { findItem.set(selItem() ?? itemAddr(location.hash)?.item ?? null); keysOpen.set(false); setView({ findOpen: true }) }

/** A shortcut's keys as caps: its text split at its separators (", or ", ", ", " + ", " then "), each key through kl().
 * The sheet draws them, and so does the legend on a poker round (#837). */
export function KeyCaps({ k }: { k: string }) {
  // The split is fixed for each shortcut, so a part's place is its identity.
  // eslint-disable-next-line @eslint-react/no-array-index-key
  return <>{(isMac ? k.replace(/(Mod|Shift|Alt|Ctrl) \+ (?=[a-z])/g, '$1 ') : k).split(/(, or |, | \+ | then )/).map((p, i) => i % 2 ? (isMac && p === ' + ' ? ' ' : p) : <kbd key={i}>{kl(p)}</kbd>)}</>;
}

function Wrap({ id, label, open, onClose, onKey, focus, children }: { id: string; label: string; open: boolean; onClose: () => void; onKey: (e: KeyboardEvent) => void; focus: () => HTMLElement | null; children: ReactNode }) {
  const back = useBack(focus);
  return <DialogShell open={open} onClose={onClose} top className="flush qf-dlg" id={id} label={label} dismiss="any" onKeyDown={onKey}
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>{children}</DialogShell>;
}

/** The sheet's groups with the rows that have every word typed, in their keys, their text or their group's name; a
 * single character is a key, so 'ctrl z' finds Undo, not every row with a z. */
function sheetRows(q: string) {
  const words = (s: string) => s.toLowerCase().split(/[\s,+]+/).filter(Boolean), ws = words(q);
  return SHEET.flatMap(([g, rows]) => {
    const r = rows.filter(([k, d]) => { const t = `${g} ${k} ${k.split(/ \+ | then /).map(kl).join(' ')} ${d}`.toLowerCase(); const keys = words(t); return ws.every(w => w.length > 1 ? t.includes(w) : keys.includes(w)) });
    return r.length ? [[g, r] as const] : [];
  });
}
/** Keys that scroll the list from the search box, as a share of its height; the arrows a few rows. */
const SCROLL: Record<string, number> = { ArrowDown: .15, ArrowUp: -.15, PageDown: .9, PageUp: -.9 };

export function Shortcuts() {
  const open = keysOpen.use(), box = useRef<HTMLInputElement>(null);
  const key = (e: KeyboardEvent) => { if (e.key === '?' && e.target !== box.current) { e.preventDefault(); keysOpen.set(false) } };
  return <Wrap id="qf-keys" label="Keyboard shortcuts" open={open} onClose={() => keysOpen.set(false)} onKey={key} focus={() => box.current}><Sheet box={box} /></Wrap>;
}
/** Mounted as the dialog opens, so each time starts with every shortcut. */
function Sheet({ box }: { box: RefObject<HTMLInputElement | null> }) {
  const list = useRef<HTMLDivElement>(null), [q, setQ] = useState(''), groups = sheetRows(q), n = groups.reduce((t, [, r]) => t + r.length, 0);
  const scroll = (e: KeyboardEvent) => { const by = SCROLL[e.key], el = list.current; if (by && el) { e.preventDefault(); el.scrollTop += by * el.clientHeight } };
  return <>
    <PanelHeader title="Keyboard shortcuts" close={{ label: 'Close', 'data-qfx': '', onClick: () => keysOpen.set(false) }} />
    <div className="qf-kq"><SearchField ref={box} id="qf-kq" label="Search shortcuts" value={q} maxLength={100} placeholder="Search shortcuts" aria-controls="qf-kg" onChange={v => { setQ(v); if (list.current) list.current.scrollTop = 0 }} onKeyDown={scroll} /></div>
    <p className="vh" role="status">{q.trim() ? `${n} ${n === 1 ? 'shortcut' : 'shortcuts'}` : ''}</p>
    <div className="qf-kg" id="qf-kg" ref={list} tabIndex={0} role="region" aria-label="Shortcuts by group">{groups.map(([g, rows]) => <section key={g} aria-labelledby={'qf-kh-' + g.replace(/\W/g, '')}>
      <h3 className="qf-kh" id={'qf-kh-' + g.replace(/\W/g, '')}>{g}</h3>
      <dl className="qf-kl">{rows.map(([k, d]) => <Fragment key={k + d}><dt><KeyCaps k={k} /></dt><dd>{d}</dd></Fragment>)}</dl>
    </section>)}{n ? null : <p className="empty">No shortcut matches.</p>}</div>
  </>;
}
