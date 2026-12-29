// A release's editor in the drawer. Ported from editor.js (renderDrawer) and actions.js (relGateRow).
import { footBar } from '../ui/foot';
import { useState } from 'react';
import { pl, RST, unspace } from '../model/core';
import type { Computed, RelStat, RelStatus } from '../model/types';
import { moveRelGate, gateTxt } from '../state/items';
import { beginEdit, mutate, setView, soft } from '../state/store';
import { useStore } from '../state/hooks';
import { CheckRow, PanelHeader } from '../ui/controls';
import { Select } from '../ui/fields';
import { EditOnly, act, Arm, DateIn, FeatDot, ItemChip, J, RelSay } from './edparts';
import { delRel, relLeft } from '../state/releases';
import { closeEditor } from './Editor';
import { Tip } from '../ui/Tip';
import { sumTxt, timeSum } from '../model/time';
import { Ico } from '../ui/Icon';
import { LinkTextArea } from './LinkText';

function RelGateRow({ C, x }: { C: Computed; x: RelStat }) {
  const p = x.r.gate, last = x.at >= C.N;
  return <div className="btns"><button className="btn" data-act="rg-l" disabled={x.at <= x.land} onClick={act('rg-l', () => moveRelGate(x.r.id, x.at - 1))}><Ico n="chev-left" />Earlier gate</button><Tip tip={last ? 'Already at the last gate' : undefined} wrap={last}><button className="btn" data-act="rg-r" disabled={last} onClick={act('rg-r', () => moveRelGate(x.r.id, x.at + 1))}>Later gate<Ico n="chev-right" /></button></Tip>{p ? <button className="btn" data-act="rg-x" onClick={() => moveRelGate(x.r.id, x.land)}><Ico n="reset" />Reset to auto</button> : null}<span className="muted">{p ? (p >= x.land ? `Pinned to ${gateTxt(p)}. Its last task lands in step ${x.land}.` : `Pinned to ${gateTxt(p)}, but its last task lands in step ${x.land}.`) : `At ${gateTxt(x.at)}, where its last task lands. Drag its triangle on the map to pin it later.`}</span></div>;
}

// ------------------------------------------------------------------ release editor
export function ReleaseEditor({ C, rx }: { C: Computed; rx: RelStat }) {
  const map = useStore(s => s.v.view) === 'map', relHide = useStore(s => s.v.relHide);
  const r = rx.r, rid = r.id, pct = rx.ts.length ? Math.round(rx.done / rx.ts.length * 100) : 0, lp = relLeft(rx);
  const [lst, setLst] = useState<string | null>(null), lk = lst && lp.some(p => p.k === lst) ? lst : '';
  const setR = (f: 'name' | 'target' | 'notes' | 'due', val: string) => soft(S => { const x = S.releases.find(x => x.id === rid); if (x) x[f] = f === 'name' ? unspace(val) : val });
  const rf = (f: 'name' | 'target' | 'notes', idd: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input id={idd} data-rf={f} value={r[f]} onFocus={beginEdit} onChange={e => setR(f, e.target.value)} {...extra} />;
  const chips = (ids: string[], all = true) => ids.map(d => <ItemChip key={d} C={C} d={d} all={all} />);
  return <>
    <PanelHeader title="Release" close={{ label: 'Close side panel', 'data-act': 'close', onClick: closeEditor }} />
    <EditOnly>
    <div className={'info' + (rx.ts.length && !lp.length ? ' ready' : '')}>{!rx.ts.length ? J(<b>No tasks yet</b>, '. Assign a feature or task to this release to see what is left.')
      : lp.length ? J(<b>Left to release:</b>, ' ', lp.map((p, i) => [i ? ' · ' : '', <button className="lnk rlp" id={'rl-' + p.k} data-rl={p.k} aria-expanded={p.k === lk} onClick={() => setLst(p.k === lk ? null : p.k)}>{p.t}</button>]))
      : r.status === 'released' ? J(<b>Released</b>, '. Every task in it is done.') : J(<b>Ready to release</b>, '. Every task in it is done and nothing it waits on is still open.')}</div>
    {lk ? <div className="ilist">{chips(rx[lk as 'todo' | 'up' | 'ms' | 'xt'])}</div> : null}
    {map && rx.ts.length ? <><CheckRow cls="pk rhd" id="f-rhide" checked={relHide === rid} onChange={on => setView({ relHide: on ? rid : null })} inner={<span className="nm">Hide the rest</span>} /><p className="hint">Shows only the rows with this release's work and what it waits on, until you close the release.</p></> : null}
    <label className="field">Name{rf('name', 'f-name')}</label>
    <div className="two"><label className="field">Target text{rf('target', 'f-target', { placeholder: 'e.g. end of PI or a date' })}</label><label className="field">Status<Select id="f-rstatus" data-rf="status" value={r.status} onChange={v => { const val = v as RelStatus; mutate(S => { const x = S.releases.find(x => x.id === rid); if (x) x.status = val }) }} options={Object.entries(RST).map(([v, l]) => ({ v, l }))} /></label></div>
    <DateIn label="Due date" id="f-rdue" data-rf="due" value={r.due || ''} set={(S, val) => { const x = S.releases.find(x => x.id === rid); if (x) x.due = val }} />{rx.land ? <RelGateRow C={C} x={rx} /> : null}<RelSay C={C} x={rx} />
    <div className="info">{J(<b>{`${rx.done} of ${pl(rx.ts.length, 'task')} done (${pct}%)`}</b>, rx.land ? [<br />, `Last task lands after step ${rx.land}.`] : null, rx.blk ? [<br />, `${rx.blk} blocked or held up by a blocker.`] : null, (s => s ? [<br />, `Time: ${s}.`] : null)(sumTxt(timeSum(rx.ts))))}</div>
    <h3>{'Features '}<span>{rx.feats.length}</span></h3><div className="ilist">{rx.feats.length ? rx.feats.map(d => <ItemChip key={d} C={C} d={d} pre={<FeatDot C={C} f={C.map[d]!} />} />) : <p className="muted">Assign a feature from its editor.</p>}</div>
    <h3>{'Tasks '}<span>{rx.ts.length}</span></h3><div className="ilist">{rx.ts.length ? chips(rx.ts.map(t => t.id)) : <p className="muted">No tasks yet.</p>}</div>
    <h3>{'Needed from outside '}<span>{rx.up.length}</span></h3><div className="ilist">{rx.up.length ? chips(rx.up) : <p className="muted">This release depends only on its own work.</p>}</div>
    {rx.xt.length ? <><h3>{'External items '}<span>{rx.xt.length}</span></h3><div className="ilist">{chips(rx.xt, false)}</div></> : null}
    <label className="field">Notes<LinkTextArea md id="f-notes" data-rf="notes" aria-label="Notes" placeholder="Scope, release criteria, links. Type # to link an item; **bold**, - lists and `code` work" value={r.notes} onFocus={beginEdit} onType={v => setR('notes', v)} /></label>
    <div className="acts" ref={footBar}><Arm key={rid} className="btn danger" data-act="del-rel" icon="trash" label="Delete release" armed="Click again to delete. Its tasks stay where they are" onFire={() => delRel(rid)} /></div>
    </EditOnly>
  </>;
}
