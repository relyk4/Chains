// The Keyboard shortcuts sheet (?), from find.js, and openFind() for the search dialog (Search.tsx, #242). A Radix
// dialog on the classic markup (.ov.top > .dlg.flush.qf-dlg). While one is open it takes the keys it answers, so the
// page underneath doesn't act on them; Keys.tsx skips keys while any dialog is open.
import { Fragment, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { isMac, kl } from '../state/platform';
import { itemAddr } from '../model/itemAddr';
import { SHEET } from '../state/shortcuts';
import { setView } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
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

export function Shortcuts() {
  const open = keysOpen.use(), x = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const key = (e: KeyboardEvent) => { if (e.key === 'Tab') e.preventDefault(); if (e.key === '?') { e.preventDefault(); keysOpen.set(false) } };
  return <Wrap id="qf-keys" label="Keyboard shortcuts" open={open} onClose={() => keysOpen.set(false)} onKey={key} focus={() => list.current}>
    <PanelHeader title="Keyboard shortcuts" close={{ label: 'Close', 'data-qfx': '', ref: x, onClick: () => keysOpen.set(false) }} />
    {/* The list takes focus, so the arrow keys and Page Down scroll it. */}
    <div className="qf-kg" ref={list} tabIndex={0} role="region" aria-label="Shortcuts by group">{SHEET.map(([g, rows]) => <section key={g} aria-labelledby={'qf-kh-' + g.replace(/\W/g, '')}>
      <h3 className="qf-kh" id={'qf-kh-' + g.replace(/\W/g, '')}>{g}</h3>
      <dl className="qf-kl">{rows.map(([k, d]) => <Fragment key={k + d}><dt><KeyCaps k={k} /></dt><dd>{d}</dd></Fragment>)}</dl>
    </section>)}</div>
  </Wrap>;
}
