// The Grid's view controls (#187), in the toolbar while the Grid shows: the View menu (Default, my views, shared views
// and what can be done to the open one), Save / Save as new / Discard once it's edited, then Columns, Filter and Group.
// The active filters show as removable chips under the toolbar (GridViewChips). Views only change what the Grid shows.
import { useState, type ReactNode } from 'react';
import { allCols, DEFAULT_ID, DUES, filtCount, FLAGS, gcol, GROUPS } from '../model/gridCols';
import { openFields } from './CustomFields';
import { openStatuses } from './Statuses';
import { QueryFilter } from './QueryFilter';
import { STATUSES, TYPES_F } from '../model/gridView';
import { planLabels } from '../model/labels';
import type { Computed, GridView, GVFilt, Plan } from '../model/types';
import { useCanEdit, usePlan, useStore, useView } from '../state/hooks';
import { setFlt } from '../state/store';
import { FST, fltN, liveFlt } from '../model/compute';
import { WhoFilter } from './WhoFilter';
import { clearGridFilters, deleteGridView, discardGridView, duplicateGridView, editGridView, pickGridView, renameGridView, saveGridView, saveGridViewAs, shareGridView, useGridView, type GridViewNow } from '../state/gridViews';
import { CheckRow, Count, IconButton } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';

type Ask = { mode: 'new' } | { mode: 'rename'; id: string; name: string };

function ViewMenu({ g, ask }: { g: GridViewNow; ask: (a: Ask) => void }) {
  const b = g.base, item = (v: GridView) => <Check key={v.id} id={'gv-' + v.id} checked={b.id === v.id} onSelect={() => pickGridView(v.id)}>{v.name}</Check>;
  return <Menu id="gvm" label="Saved Grid views" trigger={<Tip tip="Saved Grid views: switch, save, share or rename"><button className="btn quiet gvb" id="gv-btn" aria-haspopup="true" aria-label={`Saved view: ${b.name}${g.edited ? ', edited' : ''}`}><Ico n="bookmark" /><span className="tbl">Saved view:</span><span className="gvn">{b.name + (g.edited ? ' · edited' : '')}</span><Ico n="chev-down" c="cv" /></button></Tip>}>
    <Check id="gv-default" checked={b.id === DEFAULT_ID} onSelect={() => pickGridView(DEFAULT_ID)}>Default</Check>
    {g.mine.length ? <><p className="fh" aria-hidden="true">My views</p>{g.mine.map(item)}</> : null}
    {g.shared.length ? <><p className="fh" aria-hidden="true">Shared views</p>{g.shared.map(item)}</> : null}
    <Sep />
    <Item id="gv-new" onSelect={() => ask({ mode: 'new' })}><Ico n="plus" />Save as new view…</Item>
    <Item id="gv-dup" onSelect={() => duplicateGridView(b.id)}><Ico n="copy" />{`Duplicate ${b.name}`}</Item>
    {g.own === 'default' ? null : <>
      <Item id="gv-ren" onSelect={() => ask({ mode: 'rename', id: b.id, name: b.name })}><Ico n="rename" />Rename…</Item>
      <Item id="gv-share" onSelect={() => shareGridView(b.id, g.own === 'mine')}><Ico n={g.own === 'mine' ? 'users' : 'lock'} />{g.own === 'mine' ? 'Share with the plan' : 'Make private'}<span className="msub">{g.own === 'mine' ? 'Everyone who opens this plan sees it' : 'Only you see it, in this browser'}</span></Item>
      <Item id="gv-del" onSelect={() => deleteGridView(b.id)}><Ico n="trash" />{`Delete ${b.name}`}</Item>
    </>}
  </Menu>;
}

function Columns({ V }: { V: GridView }) {
  const { S } = usePlan(), edit = useCanEdit(), shown = new Set(V.cols.map(c => c.k)), rest = allCols(S).filter(c => !shown.has(c.k));
  const toggle = (k: string, on: boolean) => editGridView(v => { if (on) v.cols.push({ k }); else { v.cols = v.cols.filter(c => c.k !== k); v.sort = v.sort.filter(s => s.k !== k) } });
  const move = (i: number, d: number) => editGridView(v => { const j = i + d; if (j < 1 || j >= v.cols.length) return; [v.cols[i], v.cols[j]] = [v.cols[j]!, v.cols[i]!] });
  // A view may still name a custom field since removed: it has no row.
  const row = (k: string, on: boolean, i: number) => { const l = gcol(S, k)?.l; return l === undefined ? null : <div className="gvc-r" key={k}>
    <CheckRow cls="fo" data-gvc={k} checked={on} disabled={k === 'name'} onChange={o => toggle(k, o)} inner={<span className="fl1">{l}</span>} />
    {on && k !== 'name' ? <><IconButton icon="arrow-up" className="sm" label={`Move ${l} left`} disabled={i <= 1} onClick={() => move(i, -1)} /><IconButton icon="arrow-down" className="sm" label={`Move ${l} right`} disabled={i >= V.cols.length - 1} onClick={() => move(i, 1)} /></> : null}
  </div> };
  return <Pop id="gvc" className="menu fl" label="Columns" trigger={<Tip tip="Columns: choose and order the Grid's columns"><button className="btn quiet" id="gvc-btn" aria-haspopup="true"><Ico n="list-checks" /><span className="tbl">Columns</span><Ico n="chev-down" c="cv" /></button></Tip>}>
    <p className="fh">Columns shown, in order</p>
    {V.cols.map((c, i) => row(c.k, true, i))}
    {rest.length ? <><p className="fh">Hidden</p>{rest.map(c => row(c.k, false, -1))}</> : null}
    <p className="fn">Name always shows first. Drag a column header to move it, or its right edge to resize it.</p>
    <div className="fq"><button className="btn sm" id="gvc-reset" disabled={!V.cols.some(c => c.w)} onClick={() => editGridView(v => { v.cols = v.cols.map(c => ({ k: c.k })) })}>Reset widths</button><button className="btn sm" id="gvc-fields" onClick={openFields}><Ico n="plus" />Custom fields…</button>{edit ? <button className="btn sm" id="gvc-statuses" onClick={openStatuses}><Ico n="list-checks" />Statuses…</button> : null}</div>
  </Pop>;
}

type ArrK = 'status' | 'st' | 'type' | 'owner' | 'rel' | 'pi' | 'sprint' | 'label' | 'under' | 'flags';
const numColl = new Intl.Collator(undefined, { numeric: true });
/** The PIs or sprints the plan's items use, in natural order (Sprint 2 before Sprint 10), then none. */
const psList = (S: Plan, f: 'pi' | 'sprint', none: string): [string, string][] => [...[...new Set(S.items.map(i => i[f] || '').filter(Boolean))].sort(numColl.compare).map(x => [x, x] as [string, string]), ['', none]];
const setF = <K extends keyof GVFilt>(k: K, val: GVFilt[K]) => editGridView(v => { if (val === undefined || val === '' || Array.isArray(val) && !val.length) delete v.filt[k]; else v.filt[k] = val });
const tog = (f: GVFilt, k: ArrK, x: string, on: boolean) => { const s = new Set<string>(f[k]); if (on) s.add(x); else s.delete(x); setF(k, [...s] as GVFilt[ArrK]) };
/** The choices each list filter offers, with their names. */
function filterOpts(S: Plan, C: Computed): Record<ArrK, [string, string][]> {
  const owners = [...new Set(S.items.map(i => i.owner.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return {
    status: STATUSES, type: TYPES_F, flags: FLAGS, st: (S.statuses ?? []).map(s => [s.id, s.name]),
    owner: [...owners.map(o => [o, o] as [string, string]), ['', 'No owner']],
    rel: [...S.releases.map(r => [r.id, r.name || 'Untitled release'] as [string, string]), ['', 'No release']],
    pi: psList(S, 'pi', 'No PI'), sprint: psList(S, 'sprint', 'No sprint'), label: [...planLabels(S.items).map(x => [x.l, x.l] as [string, string]), ['', 'No label']],
    under: S.items.filter(i => i.type === 'obj' || i.type === 'feat').map(i => [i.id, `${C.lbl[i.id] || ''} ${i.name || 'Untitled'}`]),
  };
}
const F_NAMES: Record<ArrK, string> = { status: 'Status', st: 'Task status', type: 'Type', owner: 'Owner', rel: 'Release', pi: 'PI', sprint: 'Sprint', label: 'Label', under: 'Objective / Feature', flags: 'Flags' };

/** Default's status section: the toolbar's status filter (the same state the map, Gantt and Releases use). */
function StatusFilter() {
  const { C } = usePlan(), flt = useView().flt, ooOn = useStore(s => !!s.ownerOut?.on && s.plan.S.ownerOut !== false), c: Record<string, number> = {};
  C.order.forEach(t => { c[C.eff[t.id]!] = (c[C.eff[t.id]!] || 0) + 1 });
  const hide = (k: string, show: boolean) => { const h = new Set(flt.hide); if (show) h.delete(k); else h.add(k); setFlt({ ...flt, hide: FST.map(x => x[0]).filter(x => h.has(x)) }) };
  return <>
    <p className="fh">Show tasks that are</p>
    {FST.map(([k, l]) => <CheckRow key={k} cls="fo" data-fs={k} checked={!flt.hide.includes(k)} onChange={on => hide(k, on)} inner={<><span className={'dot ' + k}></span><span className="fl1">{l}</span><span className="fc">{c[k] || 0}</span></>} />)}
    {ooOn ? <CheckRow cls="fo" data-fs="owner" checked={!!flt.owner} onChange={on => setFlt({ ...flt, owner: on })} inner={<span className="fl1">Owner out</span>} /> : null}
    <WhoFilter C={C} flt={flt} />
    <p className="fn">Except the text box at the top, everything above also filters the map, Gantt and Releases.</p>
  </>;
}

function Filter({ V }: { V: GridView }) {
  const { S, C } = usePlan(), flt = useView().flt, ooOn = useStore(s => !!s.ownerOut?.on && s.plan.S.ownerOut !== false), who = useStore(s => s.who), def = V.id === DEFAULT_ID;
  const f = V.filt, n = filtCount(f) + (def ? fltN(liveFlt(S, flt), ooOn, who) : 0), opts = filterOpts(S, C);
  const has = (k: ArrK, x: string) => { const on: readonly string[] = f[k] ?? []; return on.includes(x) };
  const list = (k: ArrK) => <><p className="fh">{F_NAMES[k]}</p>{opts[k].map(([x, l]) => <CheckRow key={x || '-'} cls="fo" data-gvf={`${k}:${x}`} checked={has(k, x)} onChange={on => tog(f, k, x, on)} inner={<span className="fl1">{l}</span>} />)}</>;
  return <Pop id="gvf" className="menu fl gvf" label="Filter this view" trigger={<Tip tip="Filter the rows of this view"><button className="btn quiet" id="gvf-btn" aria-haspopup="true" aria-pressed={n > 0}><Ico n="filter" /><span className="tbl">Filter</span>{n ? <Count n={n} /> : null}<Ico n="chev-down" c="cv" /></button></Tip>}>
    <label className="field gvf-q">Name, ticket or notes contain<input id="gvf-text" type="search" value={f.text || ''} maxLength={200} onChange={e => setF('text', e.target.value)} /></label>
    {/* In Default the toolbar's filter is the one Status and Owner list (decision 107). */}
    {def ? null : <QueryFilter id="gvf-q" value={f.q ?? ''} onChange={q => setF('q', q.trim() ? q : undefined)} />}
    {def ? <StatusFilter /> : list('status')}{def || !S.statuses ? null : list('st')}{list('type')}
    <p className="fh">Target end</p>
    {DUES.map(([k, l]) => <CheckRow key={k} cls="fo" data-gvf={'due:' + k} checked={f.due === k} onChange={on => setF('due', on ? k : undefined)} inner={<span className="fl1">{l}</span>} />)}
    {f.due === 'range' ? <div className="gvf-dates"><DateField id="gvf-from" label="From" value={f.from || ''} max={f.to || undefined} onChange={d => setF('from', d || undefined)} /><DateField id="gvf-to" label="To" value={f.to || ''} min={f.from || undefined} onChange={d => setF('to', d || undefined)} /></div> : null}
    {list('flags')}{def ? null : list('owner')}{list('rel')}{list('pi')}{list('sprint')}{def ? null : list('label')}{list('under')}
    <p className="fn">Filters combine: a row shows only when it matches every one. {def ? 'Type and everything below it change the Grid only.' : 'They change this Grid view only, not the map, Gantt or Releases.'}</p>
    <div className="fq"><button className="btn sm" id="gvf-clear" disabled={!n} onClick={clearGridFilters}>Clear filters</button></div>
  </Pop>;
}

function Group({ V }: { V: GridView }) {
  return <Menu id="gvg" label="Group and rows" trigger={<Tip tip="Group rows by a column, or show the plan's tree"><button className="btn quiet" id="gvg-btn" aria-haspopup="true"><Ico n="tree" /><span className="tbl">{`Group: ${GROUPS.find(x => x[0] === V.group)![1]}`}</span><Ico n="chev-down" c="cv" /></button></Tip>}>
    <p className="fh" aria-hidden="true">Group by</p>
    {GROUPS.map(([k, l]) => <Check key={k} id={'gvg-' + k} checked={V.group === k} onSelect={() => editGridView(v => { v.group = k })}>{l}</Check>)}
    <p className="fh" aria-hidden="true">Rows</p>
    <Check id="gvg-dense" checked={!!V.dense} onSelect={() => editGridView(v => { if (v.dense) delete v.dense; else v.dense = true })}>Compact rows</Check>
  </Menu>;
}

function NameDialog({ ask, close }: { ask: Ask; close: () => void }) {
  const [name, setName] = useState(ask.mode === 'rename' ? ask.name : ''), [share, setShare] = useState(false);
  const ok = () => { if (!name.trim()) return; if (ask.mode === 'rename') renameGridView(ask.id, name); else saveGridViewAs(name, share); close() };
  return <DialogShell open onClose={close} id="gv-dlg" labelledBy="gv-h" dismiss="form" dirty={!!name.trim() && (ask.mode === 'new' || name !== ask.name)}>
    <h2 id="gv-h">{ask.mode === 'rename' ? 'Rename view' : 'Save as new view'}</h2>
    <form onSubmit={e => { e.preventDefault(); ok() }}>
      <label className="field">Name<input id="gv-name" maxLength={80} value={name} placeholder="My open tasks" onChange={e => setName(e.target.value)} /></label>
      {ask.mode === 'new' ? <CheckRow cls="ckf" id="gv-shared" checked={share} onChange={setShare} inner={<span>Share with everyone who opens this plan</span>} /> : null}
      <div className="btns"><span className="grow"></span><button type="button" className="btn" id="gv-cancel" onClick={close}>Cancel</button><button type="submit" className="btn pri" id="gv-ok" disabled={!name.trim()}>{ask.mode === 'rename' ? 'Rename' : 'Save'}</button></div>
    </form>
  </DialogShell>;
}

/** The Grid's view bar under the toolbar, shown only while the Grid shows. Default can't be saved over, so it offers
 *  only Save as new and Discard once edited. */
export function GridViewBar() {
  const g = useGridView(), [ask, setAsk] = useState<Ask | null>(null);
  return <div className="gvbar" role="toolbar" aria-label="Grid view">
    <ViewMenu g={g} ask={setAsk} />
    {g.edited ? <span className="gve" role="group" aria-label="Unsaved view changes">
      {g.own === 'default' ? null : <Tip tip={`Save the changes to ${g.base.name}`}><button className="btn sm pri" id="gv-save" onClick={saveGridView}>Save</button></Tip>}
      <button className={'btn sm' + (g.own === 'default' ? ' pri' : '')} id="gv-saveas" onClick={() => setAsk({ mode: 'new' })}>Save as new view…</button>
      <button className="btn sm quiet" id="gv-discard" onClick={discardGridView}>Discard</button>
    </span> : null}
    <span className="tsep"></span>
    <Columns V={g.V} />
    <Filter V={g.V} />
    <Group V={g.V} />
    <GridViewChips V={g.V} />
    {ask ? <NameDialog ask={ask} close={() => setAsk(null)} /> : null}
  </div>;
}

/** The view's active filters as chips, each removable. */
function GridViewChips({ V }: { V: GridView }) {
  const { S, C } = usePlan(), f = V.filt;
  if (!filtCount(f)) return null;
  const opts = filterOpts(S, C), name = (k: ArrK, x: string) => opts[k].find(o => o[0] === x)?.[1] ?? x;
  const chip = (id: string, label: ReactNode, rm: () => void) => <button key={id} className="chip gvchip" data-gvchip={id} aria-label={`Remove filter ${id}`} onClick={rm}>{label}<Ico n="x" /></button>;
  const chips: ReactNode[] = [];
  for (const k of ['status', 'st', 'type', 'owner', 'rel', 'pi', 'sprint', 'label', 'under', 'flags'] as ArrK[]) if (f[k]) chips.push(chip(k, `${F_NAMES[k]}: ${f[k].map(x => name(k, x)).join(', ')}`, () => setF(k, undefined)));
  if (f.due) chips.push(chip('due', `Target end: ${f.due === 'range' ? `${f.from || '…'} to ${f.to || '…'}` : DUES.find(d => d[0] === f.due)![1]}`, () => editGridView(v => { delete v.filt.due; delete v.filt.from; delete v.filt.to })));
  if (f.text) chips.push(chip('text', `Contains “${f.text}”`, () => setF('text', undefined)));
  if (f.q) chips.push(chip('q', `Query: ${f.q}`, () => setF('q', undefined)));
  return <div className="gvchips" id="gvchips" role="group" aria-label="Filters on this Grid view">{chips}<button className="lnk bare accent" id="gvchips-clear" onClick={() => editGridView(v => { v.filt = {} })}>Clear all</button></div>;
}
