// The High-level roadmap (#397): the open plan's stakeholder roadmap in the main area instead of the plan (view state
// `roadmap`), while its module is on: a ToolPage whose header has the overall RAG, zoom (days to years), the time frame,
// Add, Lanes, Present, Export and Tips; then the chart (RoadmapChart.tsx) with its legend and key dates. Entries open in
// a dialog (RoadmapEntry.tsx), lanes in the Lanes dialog (RoadmapLanes.tsx). Every change goes through
// state/roadmap.ts. An empty roadmap offers Build from the plan (#571), which Add repeats for what the plan gained
// since. Present (#571) hides the sidebar, the header and everything for editing. Print shows only the sheet, on white
// (roadmap.css).
import { useEffect, useMemo, useRef, useState } from 'react';
import { isoDay } from '../../../shared/dates';
import { dn, dObj, fd, fr, uNext, uStart } from '../model/core';
import { ragChip, RAGS, type Rag } from '../model/report';
import type { RmBars } from '../model/roadmapPlan';
import { okRange, RM_KINDS, RM_ZOOMS } from '../model/roadmap';
import { showRoadmap, type RmLaneShown } from '../model/roadmapView';
import type { RmKind, RmZoom } from '../model/types';
import { setFull } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { usePlanModCan } from '../state/planModules';
import { addEntry, addLane, barDates, buildFromPlan, confirmBarDates, deleteLane, exportRoadmap, printRoadmap, foldLane, laneEdit, moveLane, rmDates, rmEdit, setRag, setRange, setZoom, sizeLane } from '../state/roadmap';
import { setView, store } from '../state/store';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { IconButton, Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Item, Menu, Pop, Sep } from '../ui/menus';
import { Empty, RowMenu, Toolbar } from '../ui/parts';
import { useDecOn } from '../state/decisions';
import { ToolPage } from './ToolPage';
import { RoadmapChart } from './RoadmapChart';
import { EntryDialog } from './RoadmapEntry';
import { LanesDialog } from './RoadmapLanes';

const ADDS: [RmKind, string][] = [['bar', 'gantt'], ['rel', 'flag'], ['ms', 'status'], ['ext', 'external'], ['dec', 'star'], ['sym', 'bookmark'], ['text', 'note'], ['line', 'minus']];
const ZOOMS = (Object.keys(RM_ZOOMS) as RmZoom[]).map(v => ({ v, label: RM_ZOOMS[v] }));

/** The Add menu's entries; lane: where they go (the lane's own menu), else the first lane. Symbols, notes and lines
 * (#554) are drawn on the roadmap only. */
function AddItems({ lane }: { lane?: string }) {
  return <>{ADDS.map(([k, i]) => <Item key={k} data-rm-add={k} onSelect={() => addEntry(k, lane)}><Ico n={i} />{k === 'dec' ? 'Decision (★)' : RM_KINDS[k]}</Item>)}</>;
}

/** Build from the plan (#571): what it can draw, each adding only what the roadmap doesn't link to yet. The bars come
 * with the key dates. dec: whether you may see the Decision log, for its open decisions. */
const BUILDS: [string, RmBars | null, string, string][] = [['feat', 'feat', 'gantt', 'A lane per objective, a bar per feature'], ['obj', 'obj', 'minus', 'One lane, a bar per objective'],
  ['keys', null, 'flag', 'Key dates only: releases, milestones, decisions, dependencies']];
function BuildItems({ dec, pre = '' }: { dec: boolean; pre?: string }) {
  return <>{BUILDS.map(([k, bars, i, l]) => <Item key={k} data-rm-build={k} onSelect={() => buildFromPlan({ keys: true, bars, dec })}><Ico n={i} />{pre + l}</Item>)}</>;
}

/** How to change the roadmap, a click away instead of a paragraph under the chart. */
const TIPS: [string, string][] = [
  ['Add', 'Double-click an empty spot in a lane for a bar from that day; the + on a lane for anything else; Add > From the plan for what the plan already has.'],
  ['Move', 'Drag across to change dates: a roadmap-only entry, an open decision\'s Needed by, or (after you confirm) a bar linked to objectives or features, whose target dates it changes. Other linked entries follow the plan. Drag up or down to place anything anywhere, in another lane too.'],
  ['Resize', 'Drag a bar\'s ends for its dates and its bottom edge for its height; a lane\'s bottom edge for the lane.'],
  ['Connect', 'Drag the dot at an entry\'s right onto another entry for an arrow.'],
  ['Keyboard', 'Arrow keys move a focused entry (Shift: by a day or a pixel; Alt: a bar\'s end or its size). Enter opens it, Delete removes it.']];

/** Time frames a click away, from the status day T: [key, name, first day, last day]. */
function quick(T: number): [string, string, number, number][] {
  const m = uStart(T, 'month'), q = uStart(T, 'quarter'), y = uStart(T, 'year');
  return [['month', 'This month', m, uNext(m, 'month') - 1], ['quarter', 'This quarter', q, uNext(q, 'quarter') - 1], ['year', 'This year', y, uNext(y, 'year') - 1],
    ['n3', 'Next 3 months', T, T + 91], ['n6', 'Next 6 months', T, T + 182], ['n12', 'Next 12 months', T, T + 365]];
}

/** A lane's own controls: fold (view state, for anyone), and its menu when you may change the roadmap. */
function LaneTools({ l, i, n, edit }: { l: RmLaneShown; i: number; n: number; edit: boolean }) {
  const name = l.name || 'Untitled lane';
  return <span className="rm-tools rm-act">
    <IconButton icon={l.folded ? 'chev-right' : 'chev-down'} className="sm" data-rm-fold={l.id} label={(l.folded ? 'Unfold ' : 'Fold ') + name} aria-expanded={!l.folded} onClick={() => foldLane(l.id, !l.folded)} />
    {edit ? <Menu id={'rm-la-' + l.id} label={'Add to ' + name} trigger={<IconButton icon="plus" className="sm quiet" data-rm-la={l.id} label={'Add to ' + name} />}><AddItems lane={l.id} /></Menu> : null}
    {edit ? <RowMenu id={'rm-lm-' + l.id} label={'More for ' + name} data-rm-lm={l.id}>
      <Item data-rm-lane-edit={l.id} onSelect={() => laneEdit.set(l.id)}><Ico n="pencil" />Rename and colour…</Item>
      {l.h ? <Item data-rm-lauto={l.id} onSelect={() => sizeLane(l.id, null)}><Ico n="reset" />Automatic height</Item> : null}
      <Sep />
      <Item data-rm-up={l.id} disabled={i === 0} onSelect={() => moveLane(l.id, i - 1)}><Ico n="arrow-up" />Move up</Item>
      <Item data-rm-down={l.id} disabled={i === n - 1} onSelect={() => moveLane(l.id, i + 1)}><Ico n="arrow-down" />Move down</Item>
      <Sep /><Item className="danger" data-rm-del-lane={l.id} onSelect={() => deleteLane(l.id)}><Ico n="trash" />Delete lane</Item>
    </RowMenu> : null}
  </span>;
}

/** The time frame: a quick pick, two dates, or Fit to the entries. */
function RangePop({ range, T }: { range: { from: string; to: string } | null; T: number }) {
  const [from, setFrom] = useState(range?.from ?? ''), [to, setTo] = useState(range?.to ?? '');
  const ok = okRange(from, to), say = !from || !to || ok ? '' : from > to ? 'The end comes before the start.' : 'Show at most ten years at a time.';
  const show = (a: string, b: string) => { setFrom(a); setTo(b); setRange({ from: a, to: b }) };
  // Under 900px the toolbar's buttons show only their icons, so each carries its name and a tooltip.
  const face = range ? fr(dn(range.from)!, dn(range.to)!) : 'Fit to entries';
  return <Pop id="rm-range" label="Time frame" className="menu rm-rangep" trigger={<button className="btn sm" id="rm-range-btn" aria-label={`Time frame: ${face}`} data-tip={`Time frame: ${face}`}><Ico n="calendar" /><span className="bl">{face}</span></button>}>
    <div className="rm-rangef">
      <div className="rm-quick" role="group" aria-label="Quick picks">{quick(T).map(([k, l, a, b]) => {
        const on = range?.from === isoDay(a) && range.to === isoDay(b);
        return <button key={k} type="button" className="btn sm" data-rm-tf={k} aria-pressed={on} onClick={() => show(isoDay(a), isoDay(b))}>{l}</button> })}</div>
      <DateField label="From" id="rm-from" value={from} onChange={setFrom} />
      <DateField label="To" id="rm-to" value={to} onChange={setTo} />
      {say ? <p className="hint" role="alert" id="rm-range-say">{say}</p> : null}
      <div className="btns"><button className="btn sm" id="rm-fit" disabled={!range} onClick={() => { setRange(null); setFrom(''); setTo('') }}>Fit to entries</button>
        <span className="grow" /><button className="btn sm pri" id="rm-range-set" disabled={!ok} onClick={() => setRange({ from, to })}>Show these dates</button></div>
    </div>
  </Pop>;
}

export function Roadmap() {
  const plan = usePlan(), { S, C } = plan, rm = S.roadmap, view = S.rmView, canEdit = useCanEdit(), modCan = usePlanModCan('roadmap'), edit = canEdit && modCan, decOn = useDecOn();
  const v = useMemo(() => rm ? showRoadmap(plan.S, plan.C, rm, plan.C.T, { view, dec: decOn }) : null, [plan, rm, view, decOn]);
  const lanes = rm?.lanes.length ?? 0, range = view?.range ?? null, full = useStore(s => s.v.full);
  // Leaving the browser's full screen (its own Esc) leaves Present too.
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement && store.get().v.full) setView({ full: false }) };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  return <ToolPage id="rm" className="rm" bodyClass="rm-body" icon="gantt" title="High-level roadmap" titleId="rm-h" search={false}
    bar={<><span className="log-pn muted">{S.title}</span>{v ? <RagMenu rag={v.rag} auto={v.auto} edit={edit} /> : null}</>}
    end={v && lanes ? <Toolbar label="Roadmap" className="rm-tbar">
      {/* Scale and range are view state: anyone may change them, and they make no revision. */}
      <Segmented id="rm-zoom" aria-label="Time scale" attr="data-rm-z" value={view?.zoom ?? 'month'} onPick={setZoom} choices={ZOOMS} />
      <RangePop key={range ? range.from + range.to : 'fit'} range={range} T={C.T} />
      {edit ? <Menu id="rm-add" label="Add to the roadmap" trigger={<button className="btn sm pri" id="rm-add-btn" aria-label="Add" data-tip="Add to the roadmap"><Ico n="plus" /><span className="bl">Add</span><Ico n="chev-down" /></button>}>
        <Item data-rm-add="lane" onSelect={addLane}><Ico n="plus" />Lane</Item><Sep /><AddItems /><Sep /><BuildItems dec={decOn} pre="From the plan: " /></Menu> : null}
      {edit ? <button className="btn sm" id="rm-lanes-btn" aria-label="Lanes" data-tip="Name, colour and order the lanes" onClick={() => laneEdit.set('')}><Ico n="list-checks" /><span className="bl">Lanes</span></button> : null}
      <IconButton icon="maximize" className="sm" id="rm-present" label="Present" tip="Present: hide the sidebar, the header and everything for editing. Esc exits." onClick={() => setFull(true)} />
      <Menu id="rm-exp" label="Export" trigger={<IconButton icon="download" className="sm" id="rm-exp-btn" label="Export or print" />}>
        <Item id="rm-png" onSelect={() => void exportRoadmap('png')}><Ico n="download" />Download PNG</Item>
        <Item id="rm-svg" onSelect={() => void exportRoadmap('svg')}><Ico n="download" />Download SVG</Item>
        <Item id="rm-print" onSelect={printRoadmap}><Ico n="printer" />Print or save as PDF</Item>
      </Menu>
      {edit ? <Pop id="rm-tips" label="Tips" className="menu rm-tips" trigger={<IconButton icon="help" className="sm" id="rm-tips-btn" label="Tips: how to change the roadmap" />}>
        <dl className="rm-tipl">{TIPS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></Pop> : null}
    </Toolbar> : null}>
    {!v || !lanes ? <Empty id="rm-empty" icon="gantt" title="No roadmap yet" framed
      action={edit ? <div className="btns rm-start">
        <Menu id="rm-build" label="Build from the plan" trigger={<button className="btn pri" id="rm-build-btn"><Ico n="tree" />Build from the plan<Ico n="chev-down" /></button>}><BuildItems dec={decOn} /></Menu>
        <button className="btn" id="rm-add1" onClick={addLane}><Ico n="plus" />Start with an empty lane</button></div> : undefined}>
      A simple, time-based picture of the plan for stakeholders: what is under way, when each release is cut and by when decisions are needed. Build it from the plan, so it follows the plan from then on, or draw your own.</Empty>
      : <div id="rm-doc">
        {/* Presenting, nothing is for editing: no handles, no lane menus; an entry still opens, read only. */}
        <RoadmapChart v={v} edit={edit && !full} pick={id => rmEdit.set(id)} laneTools={full ? undefined : (l, i) => <LaneTools l={l} i={i} n={lanes} edit={edit} />}
          cap={<><b>{S.title}</b><span>{`High-level roadmap as of ${fd(C.T)}, ${dObj(C.T).getUTCFullYear()}`}</span><span className={ragChip(v.rag)}>{`Overall: ${RAGS[v.rag]}`}</span></>} />
        {full ? <button className="btn sm rm-exit rm-act" id="rm-exit" onClick={() => setFull(false)}><Ico n="minimize" />Exit</button>
          : <p className="hint rm-hint rm-act">{edit ? 'Double-click a lane to add a bar. Click an entry to edit it; drag it to move it. More under Tips in the header.' : 'Click an entry to see it.'}</p>}
      </div>}
    <EntryDialog edit={edit && !full} />
    {edit ? <BarDatesDialog /> : null}
    {edit ? <LanesDialog /> : null}
  </ToolPage>;
}

/** Start and Due in words, from YYYY-MM-DD or ''. */
const sayDates = (sb: string, due: string) => sb || due ? [sb ? 'Target start ' + fd(dn(sb)!) : '', due ? 'Target end ' + fd(dn(due)!) : ''].filter(Boolean).join(', ') : 'no dates';

/** Moving a bar linked to objectives and features (#557) asks first, saying what it does to their dates. Change makes
 * it one Undo step (confirmBarDates); Cancel leaves the bar where it was. */
function BarDatesDialog() {
  const ask = rmDates.use(), { S, C } = usePlan(), no = useRef<HTMLButtonElement>(null);
  const r = ask ? barDates(S, C, ask.id, ask.ch) : null, ns = (r?.edits ?? []).flatMap(x => { const n = C.map[x.id]; return n ? [{ x, n }] : [] });
  const kinds = new Set(ns.map(({ n }) => n.type)), word = kinds.size > 1 ? 'item' : kinds.has('obj') ? 'objective' : 'feature';
  const what = ns.length === 1 ? `the ${word}'s dates` : `the dates of ${ns.length} ${word}s`;
  return <DialogShell open={!!r} onClose={() => rmDates.set(null)} ovId="rm-gd-dlg" labelledBy="rm-gd-h" dismiss="backdrop"
    onOpenAutoFocus={e => { e.preventDefault(); no.current?.focus() }}>
    <h2 id="rm-gd-h">{`Change ${what}?`}</h2>
    <p>{`This changes ${what} in the plan, not just the roadmap. Undo puts them back.`}</p>
    <ul className="rm-gd-list">{ns.map(({ x, n }) => <li key={x.id} data-rm-gd={x.id}>
      <b>{`${C.lbl[x.id] ?? ''} ${n.name || 'Untitled'}`.trim()}</b>{`: ${sayDates(x.startBy, x.due)}`}<span className="muted">{` (was ${sayDates(n.startBy, n.due)})`}</span>
    </li>)}</ul>
    <div className="btns">
      <button className="btn pri" id="rm-gd-ok" onClick={confirmBarDates}><Ico n="calendar" />Change dates</button>
      <button className="btn" id="rm-gd-no" ref={no} onClick={() => rmDates.set(null)}>Cancel</button>
    </div>
  </DialogShell>;
}

/** The overall status in the header: the worst of the entries shown, or one set by hand. */
function RagMenu({ rag, auto, edit }: { rag: Rag; auto: boolean; edit: boolean }) {
  const say = `Overall: ${RAGS[rag]}${auto ? '' : ' (set)'}`, chip = <span className={ragChip(rag)} id="rm-rag">{say}</span>;
  if (!edit) return chip;
  return <Menu id="rm-ragm" label="Overall status" trigger={<button className="btn sm rm-ragb" id="rm-rag-btn" aria-label={`${say}. Change the overall status`}>{chip}<Ico n="chev-down" /></button>}>
    <Item data-rm-rag="auto" onSelect={() => setRag(null)}>{auto ? <Ico n="check" /> : <span className="ico" />}From the entries</Item>
    <Sep />{(Object.keys(RAGS) as Rag[]).map(r => <Item key={r} data-rm-rag={r} onSelect={() => setRag(r)}>{!auto && r === rag ? <Ico n="check" /> : <span className="ico" />}{RAGS[r]}</Item>)}
  </Menu>;
}
