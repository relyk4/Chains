// Quick find (Ctrl/Cmd+K, /, View > Find an item) and the Keyboard shortcuts panel (?), from find.js. Both are Radix
// dialogs on the classic markup (.ov.top > .dlg.flush.qf-dlg). While one is open it takes the keys it answers, so the
// page underneath doesn't act on them; Keys.tsx skips keys while any dialog is open.
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { KIND, LBL, RST, tkKey } from '../model/core';
import { tasksUnder } from '../model/compute';
import type { Computed, Plan } from '../model/types';
import { openRel } from '../state/actions';
import { leaveSettings } from '../state/route';
import { go } from '../state/items';
import { cell } from '../state/cell';
import { usePlan, useView } from '../state/hooks';
import { setView, store } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';

const QF_MAX = 50;
/** The shortcuts panel open. Quick find's own flag is v.findOpen. */
const keysOpen = cell(false);
export function openFind() { keysOpen.set(false); setView({ findOpen: true }) }
export function openKeys() { setView({ findOpen: false }); keysOpen.set(true) }

interface Hit { kind: 'item' | 'rel'; id: string; type?: string; eff?: string; code: string; name: string; owner: string; st: string; hay: string }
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
const icon = (h: Hit) => <span className="qf-ic">{h.kind === 'rel' ? <Ico n="flag" /> : GLYPH[h.type!] ? <span className={`${GLYPH[h.type!]} ${h.eff}`}></span> : <Ico n={h.type === 'obj' ? 'tree' : 'gantt'} />}</span>;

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
  const all = useMemo(() => open ? rank(pool(S, C), ws) : [], [open, S, C, ws]), hits = all.slice(0, QF_MAX);
  useEffect(() => { document.getElementById('qf-o' + at)?.scrollIntoView?.({ block: 'nearest' }) }, [at, hits.length]);
  const pick = (i: number) => {
    const h = hits[i]; if (!h) return;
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
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
          <input id="qf-q" ref={qref} className="qf-q" type="text" role="combobox" aria-expanded="true" aria-controls="qf-list" aria-autocomplete="list" aria-label="Find an item or release by name, ID, ticket key or owner" autoComplete="off" spellCheck={false} placeholder="Name, ID, ticket key or owner"
            aria-activedescendant={hits.length ? 'qf-o' + at : undefined} value={q} onChange={e => { setQ(e.target.value); setAt(0) }} />
          <ul id="qf-list" className="qf-list" role="listbox" aria-label="Matches" onMouseDown={e => e.preventDefault()}>
            {hits.length ? hits.map((h, i) => <li key={h.kind + h.id} id={'qf-o' + i} className={'qf-o' + (i === at ? ' on' : '')} role="option" data-qi={i} aria-selected={i === at} onClick={() => pick(i)} onMouseMove={() => { if (i !== at) setAt(i) }}>
              {icon(h)}<span className="qf-cd">{h.code}</span><span className="qf-nm">{hi(h.name, ws)}</span><span className="qf-ow">{hi(h.owner, ws)}</span><span className="qf-st">{h.st}</span></li>)
              : <li className="qf-none" role="presentation">{store.get().cur ? 'Nothing matches.' : 'Open a plan first.'}</li>}
            {all.length > QF_MAX ? <li className="qf-none" role="presentation">{`Showing the first ${QF_MAX} of ${all.length}. Type more to narrow it down.`}</li> : null}
          </ul>
          <p className="qf-foot"><span className="qf-fk"><kbd>↑</kbd><kbd>↓</kbd>{' choose · '}</span><kbd>Enter</kbd>{' open · '}<kbd>Esc</kbd>{' close · '}<kbd>?</kbd>{' all shortcuts'}</p>
  </DialogShell>;
}

const QF_KEYS: [string, string][] = [
  ['Ctrl/⌘ + K, or /', 'Quick find: jump to any item or release'],
  ['?', 'This list of keyboard shortcuts'],
  ['↑ ↓, Enter', 'Choose and open a match in Quick find'],
  ['Esc', 'Close a dialog, menu or the editor; cancel a drag; leave full screen'],
  ['Ctrl/⌘ + Z', 'Undo the last change (outside text fields)'],
  ['L', 'Show or hide dependency lines on the map'],
  ['T', 'Show or hide link tags on the map'],
  ['Hold Space + drag', 'Pan the map'],
  ['Ctrl/⌘ + wheel, or pinch', 'Zoom the map'],
  ['Enter or Space on a row', 'Open that row in quick edit, or a feature in the editor (map and Gantt); Esc puts you back on it'],
  ['Shift + Enter on a row', 'Open that row in the side panel'],
  ['Shift + click', 'Select tasks, milestones and external items for bulk changes. On Grid row numbers, it selects a range'],
  ['Ctrl + A', 'Select every task, milestone and external item in view. Esc clears the selection'],
  ['Enter on a link tag', 'Open that link in the editor'],
  ['← → on the view tabs', 'Switch between Map, Grid, Gantt and Releases'],
  ['← → on a column or panel edge', 'Resize it (Shift for bigger steps)'],
  ['↑ ↓ on the timeline edge', 'Resize the timeline (Shift for bigger steps)'],
  ['↑ ↓ on the Add button', 'Open the Add menu'],
];
export function Shortcuts() {
  const open = keysOpen.use(), x = useRef<HTMLButtonElement>(null);
  const key = (e: KeyboardEvent) => { if (e.key === 'Tab') e.preventDefault(); if (e.key === '?') { e.preventDefault(); keysOpen.set(false) } };
  return <Wrap id="qf-keys" label="Keyboard shortcuts" open={open} onClose={() => keysOpen.set(false)} onKey={key} focus={() => x.current}>
    <PanelHeader title="Keyboard shortcuts" close={{ label: 'Close', 'data-qfx': '', ref: x, onClick: () => keysOpen.set(false) }} />
    {/* A shortcut's text split at its separators: fixed for each shortcut, so a part's place is its identity. */}
    {/* eslint-disable-next-line @eslint-react/no-array-index-key */}
    <dl className="qf-kl">{QF_KEYS.map(([k, d]) => <Fragment key={k}><dt>{k.split(/(, or |, | \+ )/).map((p, i) => i % 2 ? p : <kbd key={i}>{p}</kbd>)}</dt><dd>{d}</dd></Fragment>)}</dl>
  </Wrap>;
}
