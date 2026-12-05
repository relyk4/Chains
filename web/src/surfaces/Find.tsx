// Quick find, the command palette (Ctrl/Cmd+K, /, View > Find an item; #256 added actions by name), and the Keyboard
// shortcuts sheet (?), from find.js. Both are Radix
// dialogs on the classic markup (.ov.top > .dlg.flush.qf-dlg). While one is open it takes the keys it answers, so the
// page underneath doesn't act on them; Keys.tsx skips keys while any dialog is open.
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { KIND, LBL, RST, tkKey } from '../model/core';
import { tasksUnder } from '../model/compute';
import type { Computed, Plan } from '../model/types';
import { openRel } from '../state/actions';
import { leaveSettings } from '../state/route';
import { go } from '../state/items';
import { SHEET } from '../state/shortcuts';
import { usePlan, useView } from '../state/hooks';
import { setView, store } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { COMMANDS, keysOpen, type Cmd } from './commands';

const QF_MAX = 50;
/** Where focus was when the palette opened: an action run from it starts there, so a dialog it opens returns there. */
let findFrom: HTMLElement | null = null;
export function openFind() { keysOpen.set(false); setView({ findOpen: true }) }

interface Hit { kind: 'item' | 'rel' | 'cmd'; cmd?: Cmd; id: string; type?: string; eff?: string; code: string; name: string; owner: string; st: string; hay: string }
/** Everything findable in the open plan: items in outline order, then releases. */
function pool(S: Plan, C: Computed): Hit[] {
  const out: Hit[] = [], ord: Record<string, number> = {}; let i = 0;
  const walk = (p: string) => (C.kids[p] || []).forEach(n => { ord[n.id] = i++; walk(n.id) }); walk('root');
  for (const n of [...S.items].sort((a, b) => (ord[a.id] ?? 1e9) - (ord[b.id] ?? 1e9))) {
    const code = C.code[n.id] || '', lbl = C.lbl[n.id] || code, ts = n.type === 'obj' || n.type === 'feat' ? tasksUnder(C, n) : null;
    const st = ts ? `${ts.filter(t => t.status === 'done').length}/${ts.length} done` : LBL[C.eff[n.id]!] || '';
    out.push({ kind: 'item', id: n.id, type: n.type, eff: C.eff[n.id], code: lbl, name: n.name || '', owner: n.owner || '', st, hay: [n.name, lbl, code, tkKey(n), n.owner, n.team, KIND[n.type]].join('\n').toLowerCase() });
  }
  for (const r of S.releases) out.push({ kind: 'rel', id: r.id, code: '', name: r.name || 'Untitled release', owner: '', st: RST[r.status] || '', hay: [r.name, 'release', r.target, RST[r.status]].join('\n').toLowerCase() });
  return out;
}
/** The palette's actions that apply right now, before the items. */
const cmds = (): Hit[] => COMMANDS.filter(c => c.on()).map(c => ({ kind: 'cmd', cmd: c, id: c.id, code: '', name: c.name, owner: '', st: c.key || '', hay: c.name.toLowerCase() }));
/** Every word must appear somewhere (case-insensitive); name and ID hits rank first. */
function rank(all: Hit[], ws: string[]) {
  let hits = all.filter(h => ws.every(w => h.hay.includes(w)));
  if (ws.length) {
    const sc = (h: Hit) => { const nm = h.name.toLowerCase(), cd = h.code.toLowerCase(); return ws.some(w => cd === w) ? 0 : nm.startsWith(ws[0]!) ? 1 : ws.every(w => nm.includes(w)) ? 2 : 3 };
    hits = hits.map((h, i) => [sc(h), i, h] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  }
  return hits;
}
/** Text with each matched word in a <mark>. */
function hi(s: string, ws: string[]): ReactNode {
  if (!ws.length || !s) return s;
  const lo = s.toLowerCase(), on = new Uint8Array(s.length), out: ReactNode[] = [];
  for (const w of ws) for (let i = lo.indexOf(w); i >= 0; i = lo.indexOf(w, i + 1)) on.fill(1, i, i + w.length);
  let i = 0; while (i < s.length) { let j = i; while (j < s.length && on[j] === on[i]) j++; out.push(on[i] ? <mark key={i}>{s.slice(i, j)}</mark> : s.slice(i, j)); i = j }
  return out;
}
const GLYPH: Record<string, string> = { task: 'dot', ms: 'dia', ext: 'xq' };
const icon = (h: Hit) => <span className="qf-ic">{h.cmd ? <Ico n={h.cmd.icon} /> : h.kind === 'rel' ? <Ico n="flag" /> : GLYPH[h.type!] ? <span className={`${GLYPH[h.type!]} ${h.eff}`}></span> : <Ico n={h.type === 'obj' ? 'tree' : 'gantt'} />}</span>;

function Wrap({ id, label, open, onClose, onKey, focus, children }: { id: string; label: string; open: boolean; onClose: () => void; onKey: (e: KeyboardEvent) => void; focus: () => HTMLElement | null; children: ReactNode }) {
  const back = useBack(focus);
  return <DialogShell open={open} onClose={onClose} top className="flush qf-dlg" id={id} label={label} dismiss="any" onKeyDown={onKey}
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>{children}</DialogShell>;
}

export function QuickFind() {
  const open = useView().findOpen, { S, C } = usePlan(), [q, setQ] = useState(''), [at, setAt] = useState(0), qref = useRef<HTMLInputElement>(null), back = useBack(() => qref.current);
  // Opening starts a fresh search: adjust state while rendering rather than in an effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setQ(''); setAt(0) } }
  const ws = useMemo(() => { const v = q.trim().toLowerCase(); return v ? v.split(/\s+/) : [] }, [q]);
  const all = useMemo(() => open ? [...rank(cmds(), ws), ...rank(pool(S, C), ws)] : [], [open, S, C, ws]), hits = all.slice(0, QF_MAX);
  useEffect(() => { document.getElementById('qf-o' + at)?.scrollIntoView?.({ block: 'nearest' }) }, [at, hits.length]);
  const pick = (i: number) => {
    const h = hits[i]; if (!h) return;
    if (h.cmd) { const run = h.cmd.run, from = findFrom; back.stay(); setView({ findOpen: false }); setTimeout(() => { if (from?.isConnected) from.focus(); run() }); return }
    back.stay(); setView({ findOpen: false });
    // Found from the Settings page: leave it for the plan, unless unsaved settings hold it.
    if (!leaveSettings()) return;
    if (h.kind === 'rel') { openRel(h.id); setView({ selRel: h.id }); return }
    go(h.id);
    setTimeout(() => document.getElementById('f-name')?.focus());
  };
  const key = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length); return }
    if (e.key === 'Enter') { e.preventDefault(); pick(at); return }
    if (e.key === 'Tab') e.preventDefault();
  };
  return <DialogShell open={open} onClose={() => setView({ findOpen: false })} top className="flush qf-dlg" id="qf" label="Quick find" dismiss="any" onKeyDown={key}
    // A pick moves focus to the editor; only a plain close goes back to where it was.
    onOpenAutoFocus={e => { findFrom = document.activeElement as HTMLElement | null; back.onOpenAutoFocus(e) }} onCloseAutoFocus={back.onCloseAutoFocus}>
          <input id="qf-q" ref={qref} className="qf-q" type="text" role="combobox" aria-expanded="true" aria-controls="qf-list" aria-autocomplete="list" aria-label="Find an item or release by name, ID, ticket key or owner, or an action by name" autoComplete="off" spellCheck={false} placeholder="Find an item, or run an action"
            aria-activedescendant={hits.length ? 'qf-o' + at : undefined} value={q} onChange={e => { setQ(e.target.value); setAt(0) }} />
          <ul id="qf-list" className="qf-list" role="listbox" aria-label="Matches" onMouseDown={e => e.preventDefault()}>
            {hits.length ? hits.map((h, i) => <li key={h.kind + h.id} id={'qf-o' + i} className={'qf-o' + (i === at ? ' on' : '')} role="option" data-qi={i} aria-selected={i === at} onClick={() => pick(i)} onMouseMove={() => { if (i !== at) setAt(i) }}>
              {icon(h)}{h.cmd ? null : <span className="qf-cd">{h.code}</span>}<span className="qf-nm">{hi(h.name, ws)}</span><span className="qf-ow">{hi(h.owner, ws)}</span>{h.cmd && h.st ? <kbd className="vkb">{h.st}</kbd> : <span className="qf-st">{h.st}</span>}</li>)
              : <li className="qf-none" role="presentation">{store.get().cur || ws.length ? 'Nothing matches.' : 'Open a plan first.'}</li>}
            {all.length > QF_MAX ? <li className="qf-none" role="presentation">{`Showing the first ${QF_MAX} of ${all.length}. Type more to narrow it down.`}</li> : null}
          </ul>
          <p className="qf-foot"><span className="qf-fk"><kbd>↑</kbd><kbd>↓</kbd>{' choose · '}</span><kbd>Enter</kbd>{' open · '}<kbd>Esc</kbd>{' close · '}<kbd>?</kbd>{' all shortcuts'}</p>
  </DialogShell>;
}

export function Shortcuts() {
  const open = keysOpen.use(), x = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const key = (e: KeyboardEvent) => { if (e.key === 'Tab') e.preventDefault(); if (e.key === '?') { e.preventDefault(); keysOpen.set(false) } };
  return <Wrap id="qf-keys" label="Keyboard shortcuts" open={open} onClose={() => keysOpen.set(false)} onKey={key} focus={() => list.current}>
    <PanelHeader title="Keyboard shortcuts" close={{ label: 'Close', 'data-qfx': '', ref: x, onClick: () => keysOpen.set(false) }} />
    {/* The list takes focus, so the arrow keys and Page Down scroll it. */}
    <div className="qf-kg" ref={list} tabIndex={0} role="region" aria-label="Shortcuts by group">{SHEET.map(([g, rows]) => <section key={g} aria-labelledby={'qf-kh-' + g.replace(/\W/g, '')}>
      <h3 className="qf-kh" id={'qf-kh-' + g.replace(/\W/g, '')}>{g}</h3>
      {/* A shortcut's text split at its separators: fixed for each shortcut, so a part's place is its identity. */}
      {/* eslint-disable-next-line @eslint-react/no-array-index-key */}
      <dl className="qf-kl">{rows.map(([k, d]) => <Fragment key={k + d}><dt>{k.split(/(, or |, | \+ | then )/).map((p, i) => i % 2 ? p : <kbd key={i}>{p}</kbd>)}</dt><dd>{d}</dd></Fragment>)}</dl>
    </section>)}</div>
  </Wrap>;
}
