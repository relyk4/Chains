// The main column: app bar, plan summary, sample note, toolbar (the tabs, Rows, Filter, View, Add, Undo, zoom,
// Legend, full screen), filter summary and the view panels, or in their place one of the plan's own pages (Decision
// log, Risks & issues, Status report, High-level roadmap; #1066). Ported from index.html's <main>, map.js renderStats,
// views.js renderView, wiring.js renderFlt and the toolbar handlers in handlers.js.
import { setWatch, watching } from '../state/inbox';
import { showPlanPage, usePlanPages, type PlanPage } from '../state/page';
import { kl } from '../state/platform';
import { KEY, withKey, type KeyId } from '../state/shortcuts';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Gantt } from './Gantt';
import { startTour } from './newsGo';
import { useNews } from './newsMine';
import { Grid } from './Grid';
import { GridViewBar } from './GridViews';
import { useGridView } from '../state/gridViews';
import { FieldsHost } from './CustomFields';
import { openFind } from './Find';
import { TypeHost } from './TypeDialog';
import { StatusesHost } from './Statuses';
import { Releases } from './Releases';
import { Backlog } from './Backlog';
import { Story } from './Story';
import { Board } from './Board';
import { Metrics } from './Metrics';
import { Decisions } from './Decisions';
import { Raid } from './Raid';
import { Report } from './Report';
import { Roadmap } from './Roadmap';
import { tl } from './Timeline';
import { openTab, placeOf } from '../ui/hold';
import { hsGet, hsPut } from '../state/hscroll';
import { SaveDot } from './History';
import { fd, live, pl } from '../model/core';
import { fltN, liveFlt } from '../model/compute';
import { planSummary } from '../model/summary';
import { StatusFilter } from './FilterPicks';
import { SprintFilter, WhoFilter } from './WhoFilter';
import { csv, exportText, jiraCsv } from '../model/export';
import type { Computed, Flt, Plan, View, Who } from '../model/types';
import { people, type Team } from '../state/team';
import { mayDelete } from '../model/mayDelete';
import { addHome, addItem, addRel, collapseFeatures, expandAll, setFull, toggleFocus, unnudge, zoomBy, zoomTo } from '../state/actions';
import { download } from '../state/api';
import { fileSafe } from '../model/fileName';
import { exportPdf, exportPng } from '../state/mapExport';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { AccessDialog, ViewOnlyBadge } from './Access';
import { planDelAsk } from './DeletePlan';
import { ScenarioBar, ScenariosDialog } from './Scenarios';
import { archivePlan, beginEdit, canManage, clearFlt, store, canUndo, dismissNote, duplicatePlan, setFlt, restorePlan, setLines, setPrioRows, setTags, setView, soft, toast, undo, ZMAX, ZMIN } from '../state/store';
import { PLAN_NAME_MAX } from '../../../shared/plan';
import { CheckRow, Count, IconButton, Segmented, ZoomButtons } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { KindMark } from './ContextMenus';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
import { MapView } from './Map';
import legendHtml from './legend.html' with { type: 'text' };
import { Tip } from '../ui/Tip';
import { Avatar } from '../ui/Avatar';
import { SearchBox } from './Search';
import { BaselineBar } from './Baseline';

// ------------------------------------------------------------------ app bar
/** The app bar's start, shared with the Calendar's: the demo sign-in warning and, on phones, the sidebar button. */
export function AppBarStart() {
  const demo = useStore(s => s.demo) !== null, open = useStore(s => s.v.railOpen);
  // The sticky app bar's height (--ab), on every page: what sticks under it, and how far from the top the page keeps
  // what gets the focus (scroll-padding). It is 0 in full screen, and the demo warning in it can wrap.
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLElement>('.appbar'), set = () => document.documentElement.style.setProperty('--ab', (bar?.offsetHeight ?? 0) + 'px');
    set(); if (!bar) return;
    const ro = new ResizeObserver(set); ro.observe(bar); return () => ro.disconnect();
  }, []);
  return <>
    {/* In the sticky header so it stays in view; it counts in --ab. */}
    {demo ? <p className="demo-bar" id="demo-bar" role="note"><Ico n="alert" />Demo sign-in: anyone can act as anyone. Don't use with real data.</p> : null}
    <IconButton icon="menu" id="rail-tg" label="Show plans" aria-expanded={open} aria-controls="rail" onClick={() => setView({ railOpen: !store.get().v.railOpen })} />
  </>;
}
/** Who else has the plan open (#418): their initials, the first few, then how many more; names in the tip. */
const EMPTY: { id: number; name: string }[] = [];
const SHOW = 4;
function Presence() {
  const vs = useStore(s => s.plans.find(p => p.id === s.cur?.id)?.viewers ?? EMPTY);
  if (!vs.length) return null;
  const names = vs.map(v => v.name).join(', '), tip = `Also here now: ${names}`;
  return <Tip tip={tip}><span className="pres" id="pres" role="img" aria-label={tip}>
    {vs.slice(0, SHOW).map(v => <Avatar key={v.id} name={v.name} className="pres-a" />)}
    {vs.length > SHOW ? <span className="av pres-a pres-n">{`+${vs.length - SHOW}`}</span> : null}
  </span></Tip>;
}
/** Watch the whole plan (#384), behind a sign-in. */
function WatchPlan() {
  const w = watching.use();
  return w ? <Check id="watch-plan" checked={w.whole} onSelect={() => void setWatch(!w.whole)}>Watch this plan</Check> : null;
}
/** noMap: over an item's page (#754) or one of the plan's own pages, which have no map to export. */
export function AppBar({ noMap }: { noMap?: boolean }) {
  const { S, C } = usePlan(), histOpen = useStore(s => s.v.histOpen), cur = useStore(s => s.cur), view = useStore(s => s.v.view);
  const manage = useStore(canManage), ppl = people.use(), del = mayDelete(cur, ppl?.me), [acc, setAcc] = useState(false), [scn, setScn] = useState(false), [long, setLong] = useState(false);
  const asTx = `As of ${fd(C.T)}${S.cal.asof ? ' (fixed)' : ''}`, asTip = (S.cal.asof ? 'Status date, set in Plan settings' : 'Status date: today') + '. Late, overdue and at-risk work is worked out as of this date. Click to change it';
  const dl = (ext: string, text: string, type?: string) => download('relyk-chains-' + fileSafe(S.title) + ext, text, type);
  return <header className="appbar">
    <AppBarStart />
    {/* A name longer than the plan list keeps is refused, not cut (#641): the typing that would pass it is left out and
        said; an old longer name can still be shortened. Leaving the field trims its spaces. */}
    <input id="ttl" className="ttl" aria-label="Plan name" value={S.title} readOnly={!manage} onFocus={beginEdit} aria-invalid={long || undefined}
      onChange={e => {
        const v = e.target.value;
        if (v.length > PLAN_NAME_MAX && v.length > S.title.length) { setLong(true); toast(`A plan name is at most ${PLAN_NAME_MAX} characters.`); return }
        setLong(false); soft(S => { S.title = v });
      }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={e => { setLong(false); const t = e.target.value.trim() || 'Untitled plan'; if (t !== e.target.value) soft(S => { S.title = t }) }} />
    <ViewOnlyBadge />
    {cur?.archived ? <Tip tip={'Out of the plan list and search.' + (manage ? (del ? ' More has Restore and Delete.' : ' More has Restore.') : '')}><span className="chip ro-badge" id="arch-badge" role="status" tabIndex={0}><Ico n="archive" />Archived</span></Tip> : null}
    <Tip tip={asTip}><button className="btn quiet asof" id="asof-btn" data-cal="0" onClick={openPlanSettings}><Ico n="calendar" />{asTx}</button></Tip>
    <span className="grow"></span>
    <Presence />
    <SearchBox />
    <SaveDot />
    <Tip tip="Change log and saved versions"><button className="btn quiet" id="hist-btn" aria-label="History" aria-pressed={histOpen} disabled={!cur} onClick={() => setView({ histOpen: !histOpen, ...(histOpen ? {} : { sel: null, selRel: null, calOpen: false }) })}><Ico n="history" /><span className="bl">History</span></button></Tip>
    <Menu id="more" label="More" trigger={<Tip tip="More: plan settings, duplicate, download and archive"><button className="btn quiet icon" id="more-btn" aria-label="More"><Ico n="more" /></button></Tip>}>
      <Item data-m="plan" onSelect={() => { openPlanSettings(); requestAnimationFrame(() => setTimeout(() => document.getElementById('c-ids')?.focus())) }}><Ico n="settings" />Plan settings</Item>
      {cur?.manage && !cur.scenario ? <Item data-m="access" onSelect={() => setAcc(true)}><Ico n="lock" />Access…</Item> : null}
      <WatchPlan />
      <Item data-m="dup" onSelect={duplicatePlan}><Ico n="copy" />Duplicate plan</Item>
      {cur?.scenario ? null : <Item data-m="scn" onSelect={() => setScn(true)}><Ico n="copy" />Scenarios…</Item>}
      <p className="fh" aria-hidden="true">Download</p>
      <Item data-m="json" aria-label="Download plan file (JSON)" onSelect={() => dl('.json', exportText(S))}><Ico n="download" />Plan file (JSON)</Item>
      <Item data-m="csv" aria-label="Download CSV" onSelect={() => dl('.csv', csv(S, C), 'text/csv')}><Ico n="download" />CSV</Item>
      <Item data-m="jira" aria-label="Download for Jira (CSV)" onSelect={() => dl('-jira.csv', jiraCsv(S, C), 'text/csv')}><Ico n="download" />For Jira (CSV)</Item>
      {view === 'map' && !noMap ? <>
        <p className="fh" aria-hidden="true">Export map</p>
        <Item data-m="png" aria-label="Export map as image (PNG)" onSelect={() => void exportPng(false)}><Ico n="download" />Image (PNG)</Item>
        <Item data-m="pngl" aria-label="Export map as image in the light theme (PNG)" onSelect={() => void exportPng(true)}><Ico n="sun" />Image, light theme (PNG)</Item>
        <Item data-m="pdf" aria-label="Export map as PDF (print)" onSelect={() => void exportPdf()}><Ico n="download" />PDF</Item>
      </> : null}
      {!manage || !cur || cur.scenario ? null : cur.archived ? <><Sep />
        <Item data-m="unarch" onSelect={() => void restorePlan(cur.id)}><Ico n="undo" />Restore plan</Item>
        {del ? <Item data-m="del" onSelect={() => planDelAsk.set({ id: cur.id, name: S.title || 'Untitled plan' })}><Ico n="trash" />Delete for good…</Item> : null}</>
        : <><Sep /><Item data-m="arch" onSelect={archivePlan}><Ico n="archive" />Archive plan</Item></>}
    </Menu>
    {acc ? <AccessDialog onClose={() => setAcc(false)} /> : null}
    {scn ? <ScenariosDialog onClose={() => setScn(false)} /> : null}
  </header>;
}
/** Plan settings open in the editor drawer (the drawer surface renders them). */
const openPlanSettings = () => setView({ calOpen: true, sel: null, selRel: null, histOpen: false });

// ------------------------------------------------------------------ summary (map.js renderStats)
function Summary({ S, C, tab }: { S: Plan; C: Computed; tab: Tab }) {
  // Only the map shows a highlight; from another view or page the click goes there (decision 248).
  const onMap = tab === 'map', focus = useStore(s => s.v.focus), see = onMap ? 'Click to highlight them' : 'Click to see them on the map';
  const { c, n, nd, pct, mr, xd, probs } = planSummary(C);
  const pr = (k: string) => ({ 'data-focus': k, 'aria-pressed': onMap && focus === k, onClick: () => toggleFocus(k) });
  const segs = ([['done', 'done'], ['doing', 'in progress'], ['ready', 'ready to start'], ['waiting', 'waiting on a link'], ['blocked', 'blocked']] as const).filter(([k]) => c[k]);
  // Three problems show as compact chips (blocked, late, at risk); every problem, with its full counts, and the
  // milestones and externals progress sit behind Details. All of them toggle the same highlight.
  const chip = (k: string, cls: string, n: number, word: string, tip: string) => <Tip key={k} tip={`${tip}. ${see}`}><button className={'chip alert ' + cls} {...pr(k)}><span><b>{n}</b>{' ' + word}</span></button></Tip>;
  const more = probs.filter(p => p[6]), top = more.filter(p => p[3]).map(p => chip(p[0], p[1], p[2], p[3] + (p[2] ? '' : p[4].slice(p[3].length)), p[5]));
  const ms = C.mss.length ? `${mr} of ${pl(C.mss.length, 'milestone')}` : '', xb = C.exts.length ? <Tip tip="Highlight the external items not yet delivered and the work that waits on them"><button className="pmx" {...pr('ext')}>{`${xd} of ${pl(C.exts.length, 'external item')} delivered`}</button></Tip> : null;
  // A highlight picked in Details has no chip on this line: it gets one while it is on, to say so and to end it (#642).
  const lit = onMap && (focus === 'warn' || focus === 'bklink' || focus === 'ext') ? probs.find(p => p[0] === focus) : undefined;
  // The status date sits in the header; phones hide that, so the summary carries its own copy.
  const asTx = `As of ${fd(C.T)}${S.cal.asof ? ' (fixed)' : ''}`, asTip = (S.cal.asof ? 'Status date, set in Plan settings' : 'Status date: today') + '. Late, overdue and at-risk work is worked out as of this date. Click to change it';
  return <div id="tal" className="smry" role="region" aria-label="Plan summary">
    {n ? <div className="pb" role="group" aria-label={`Tasks by status. ${onMap ? 'Click a part to highlight those tasks' : 'Click a part to see those tasks on the map'}`}>{segs.map(([k, l]) => <Tip key={k} tip={`${c[k]} ${l}`}><button className={'pbs ' + k} style={{ flexGrow: c[k] }} {...pr(k)} aria-label={`${c[k]} ${l}`}></button></Tip>)}</div> : null}
    <span className="ptx">{n ? <><b>{`${nd} of ${n}`}</b>{` done · ${pct}%`}</> : 'No tasks yet'}</span>
    <div className="att" role="group" aria-label="Needs attention">{top.length ? top : <span className="aok"><Ico n="check" />Nothing blocked or late</span>}
      {lit ? <Tip tip="Stop highlighting them (Esc)"><button id="lit" className={'chip alert ' + lit[1]} {...pr(lit[0])}><span>{lit[0] === 'ext' ? 'External items not delivered' : <><b>{lit[2]}</b>{' ' + lit[4]}</>}</span><Ico n="x" /></button></Tip> : null}</div>
    <Pop id="smd" className="menu smd" label="Plan details"
      trigger={<Tip tip="See every problem, milestone and external item"><button className="btn quiet sm" id="smd-btn" aria-haspopup="dialog">Details<Ico n="chev-down" c="cv" /></button></Tip>}>
      {more.length ? <><p className="fh">Needs attention</p>{more.map(p => chip(p[0], p[1], p[2], p[4], p[5]))}</> : <p className="aok"><Ico n="check" />Nothing needs attention</p>}
      {ms || xb ? <><p className="fh">Progress</p>{ms ? <p className="smd-p">{ms}</p> : null}{xb ? <p className="smd-p">{xb}</p> : null}</> : null}
    </Pop>
    <Tip tip={asTip}><button className="pmx asof" data-cal="0" onClick={openPlanSettings}>{asTx}</button></Tip>
  </div>;
}

// ------------------------------------------------------------------ toolbar
/** A tab of the plan: one of its eight stored views, then its own pages (state/page.ts), each while its module is on. */
export type Tab = View | PlanPage;
const TABS: [Tab, string, string][] = [['map', 'map', 'Dependency map'], ['grid', 'grid', 'Grid'], ['gantt', 'gantt', 'Gantt'], ['rel', 'flag', 'Releases'], ['board', 'board', 'Board'], ['backlog', 'rank', 'Backlog'], ['story', 'storymap', 'Story map'], ['metrics', 'chart', 'Metrics'],
  ['decisions', 'scale', 'Decision log'], ['raid', 'alert', 'Risks & issues'], ['report', 'list-checks', 'Status report'], ['roadmap', 'signpost', 'High-level roadmap']];
export const VNAME = Object.fromEntries(TABS.map(([v, , l]) => [v, l])) as Record<Tab, string>;
const TAB_KEY: Record<Tab, KeyId> = { map: 'map', grid: 'grid', gantt: 'gantt', rel: 'rel', board: 'board', backlog: 'backlog', metrics: 'metrics', story: 'story', decisions: 'decisions', raid: 'raid', report: 'report', roadmap: 'roadmap' };
const PANEL: Record<Tab, string> = { map: 'board', grid: 'gridv', gantt: 'ganttv', rel: 'relv', board: 'kanv', backlog: 'bkv', metrics: 'metv', story: 'smv', decisions: 'decs', raid: 'raids', report: 'rpt', roadmap: 'rm' };
const isPage = (t: Tab): t is PlanPage => t === 'decisions' || t === 'raid' || t === 'report' || t === 'roadmap';
/** The tabs that fit the tab row (and the row's least width, set on it): every tab is measured in a hidden copy of the row (`.tabs-m`), then the ones past
 *  the room left (keeping the chosen tab, in order) move into More. */
function fitTabs(box: HTMLElement, tabs: Tab[], tab: Tab): Tab[] {
  const m = box.querySelector<HTMLElement>('.tabs-m');
  if (!m) return [];
  const gap = parseFloat(getComputedStyle(m).columnGap) || 0, ws = [...m.children].map(c => (c as HTMLElement).offsetWidth + gap), more = ws.pop() ?? 0, bs = getComputedStyle(box), room = box.clientWidth - (parseFloat(bs.paddingLeft) || 0) - (parseFloat(bs.paddingRight) || 0);
  const pad = box.offsetWidth - box.clientWidth + (parseFloat(bs.paddingLeft) || 0) + (parseFloat(bs.paddingRight) || 0), cur = ws[tabs.indexOf(tab)] ?? 0;
  // The chosen tab and More never shrink away: the tab row keeps their width, and the tools take a row of their own
  // instead (a phone's map toolbar, #514).
  box.style.minWidth = `${Math.ceil(cur + more + pad)}px`;
  if (ws.reduce((a, w) => a + w, 0) <= room) return [];
  let used = more + cur;
  const out: Tab[] = [];
  tabs.forEach((v, i) => { if (v === tab) return; if (out.length === 0 && used + ws[i]! <= room) used += ws[i]!; else out.push(v) });
  return out;
}

function Tabs({ tab }: { tab: Tab }) {
  const ref = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), [out, setOut] = useState<Tab[]>([]);
  const pages = usePlanPages(), have = TABS.filter(([t]) => !isPage(t) || pages.includes(t)), ids = have.map(t => t[0]).join();
  // What the sidebar's rows said (#638): the decisions there are, the risks and issues still open.
  const nd = useStore(s => live(s.plan.S.decisions).length), nr = useStore(s => live(s.plan.S.raid).filter(r => r.status === 'open').length);
  const count = (t: Tab) => t === 'decisions' && nd ? <Count n={nd} label={nd === 1 ? '1 decision' : `${nd} decisions`} /> : t === 'raid' && nr ? <Count n={nr} label={`${nr} open`} /> : null;
  useLayoutEffect(() => {
    const el = box.current!, tabs = ids.split(',') as Tab[];
    const fit = () => setOut(o => { const n = fitTabs(el, tabs, tab); return n.join() === o.join() ? o : n });
    fit();
    // The hidden copy too: a count that gains a digit widens its tab.
    const ro = new ResizeObserver(fit), m = el.querySelector('.tabs-m'); ro.observe(el); if (m) ro.observe(m);
    return () => ro.disconnect();
  }, [tab, ids]);
  // A click on the Grid tab hands focus to the grid; arrow keys keep it on the tabs.
  const go = (v: Tab, kb?: boolean) => {
    if (isPage(v)) { showPlanPage(v); return }
    tl.reset = true; setView({ view: v, relPage: v === 'rel' ? null : store.get().v.relPage, decisions: false, raid: false, report: false, roadmap: false });
    if (v === 'grid' && !kb) setTimeout(() => document.querySelector<HTMLElement>('#gridv .gt')?.focus({ preventScroll: true }));
  };
  // APG tabs, automatic activation: Left and Right, Home and End move to a tab and show its view.
  const key = (e: KeyboardEvent) => {
    const ts = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role=tab]')], i = ts.indexOf(e.target as HTMLButtonElement), k = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ts.length - 1 } as Record<string, number>)[e.key];
    if (i < 0 || k === undefined) return; e.preventDefault(); const t = ts[(k + ts.length) % ts.length]!; go(t.dataset.view as Tab, true); t.focus();
  };
  const shown = have.filter(t => !out.includes(t[0])), hid = have.filter(t => out.includes(t[0]));
  return <div className="tabw" ref={box}>
    <div className="seg tabs" role="tablist" aria-label="View" ref={ref} onKeyDown={key}>
      {shown.map(([v, icon, l]) => <Tip key={v} tip={withKey(l, TAB_KEY[v])}><button role="tab" id={'tab-' + v} aria-controls={PANEL[v]} data-view={v} aria-selected={tab === v} tabIndex={tab === v ? 0 : -1} onClick={() => go(v)}><Ico n={icon} /><span className="tbl">{l}</span>{count(v)}</button></Tip>)}
    </div>
    {hid.length ? <Menu id="tab-more" label="More views" trigger={<Tip tip="More views"><button className="btn quiet" id="tab-more-btn"><Ico n="more" /><span className="tbl">More</span><Ico n="chev-down" c="cv" /></button></Tip>}>
      {hid.map(([v, icon, l]) => <Item key={v} data-view={v} onSelect={() => go(v)}><Ico n={icon} />{l}{count(v)}<kbd className="vkb">{KEY[TAB_KEY[v]]}</kbd></Item>)}
    </Menu> : null}
    <div className="seg tabs tabs-m" aria-hidden="true">
      {have.map(([v, icon, l]) => <button key={v} type="button" tabIndex={-1} aria-selected={tab === v}><Ico n={icon} /><span className="tbl">{l}</span>{count(v)}</button>)}
      <button type="button" className="btn quiet" tabIndex={-1}><Ico n="more" /><span className="tbl">More</span><Ico n="chev-down" c="cv" /></button>
    </div>
  </div>;
}

function Filter({ C, tab }: { C: Computed; tab: Tab }) {
  const { S } = usePlan();
  const flt = liveFlt(S, useStore(s => s.v.flt));
  const ooOn = useStore(s => !!s.ownerOut?.on && s.plan.S.ownerOut !== false), who = useStore(s => s.who), n = fltN(flt, ooOn, who), on = n > 0;
  const pick = (p: string) => { if (p === 'all') { clearFlt(); return } const f = { ...flt }; delete f.stuck; setFlt(p === 'done' ? { ...f, hide: ['done'] } : { ...f, hide: ['ready', 'doing', 'done'], stuck: true }) };
  // On the Grid the view's Filter menu holds the status filter too (decision 101), so this one steps aside there.
  // The Grid has its own Filter menu (decision 101), so this one is left out there rather than shown off beside it
  // (decision 173's one exception, #535); on Releases and Metrics it stays, off, saying why.
  const own = tab === 'grid', rv = tab === 'rel' || tab === 'metrics' || isPage(tab);
  const tip = rv ? `Filter doesn't apply to ${VNAME[tab]}` : 'Show or hide tasks by status, owner or sprint';
  return <Pop id="flt" className="menu fl" label="Filter"
    trigger={<Tip tip={tip} wrap={rv}><button className="btn quiet" id="flt-btn" aria-haspopup="true" aria-pressed={on} hidden={own} disabled={rv || own}><Ico n="filter" /><span className="tbl">Filter</span>{on ? <Count n={n} /> : null}<Ico n="chev-down" c="cv" /></button></Tip>}>
    <StatusFilter C={C} flt={flt} />
    <WhoFilter C={C} flt={flt} />
    <div className="fq" role="group" aria-label="Quick picks"><button className="btn sm" data-fp="done" onClick={() => pick('done')}>Hide done</button><button className="btn sm" data-fp="stuck" onClick={() => pick('stuck')}>Blocked and waiting</button><button className="btn sm" data-fp="all" disabled={!on} onClick={() => pick('all')}>Show all</button></div>
    <p className="fn">Hiding done work also hides reached milestones and delivered external items. The item you have open always shows.</p>
    <SprintFilter C={C} flt={flt} />
    <p className="fh">On the map</p>
    <CheckRow cls="fo" data-fc="" checked={flt.compact} onChange={on => setFlt({ ...flt, compact: on })} inner={<span className="fl1">Close up empty steps</span>} />
  </Pop>;
}

/** off: one of the plan's own pages, which draws none of what the legend explains. */
function Legend({ view, off }: { view: Tab; off: boolean }) {
  const [open, setOpen] = useState(false);
  // Swatches use the classes the views draw with, so they can't drift. data-v lists the views an entry applies to.
  return <Pop id="lgd" className="lgd" labelledBy="lgd-h" data={{ 'data-view': view === 'map' || view === 'gantt' ? view : 'list' }} open={open && !off} onOpenChange={setOpen}
    trigger={<Tip tip={off ? `The legend doesn't apply to ${VNAME[view]}` : 'Legend: what each colour, shape and tag means'} wrap={off}><button className="btn icon quiet" id="lgd-btn" aria-haspopup="dialog" aria-label="Legend" disabled={off}><Ico n="info" /></button></Tip>}>
        <div className="lgd-hd"><h2 id="lgd-h">Legend</h2><span id="lgd-on">{VNAME[view]}</span><IconButton icon="x" id="lgd-x" label="Close legend" tip="Close" onClick={() => setOpen(false)} /></div>
        {/* Static markup, no plan data, so React needn't build it node by node. */}
        {/* eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- legend.html is static, no plan data (hard rule 6) */}
        <div className="lgd-bd" dangerouslySetInnerHTML={{ __html: legendHtml }} />
  </Pop>;
}

const ROWS = [
  { v: 'tree', label: <><Ico n="tree" /><span className="tbl">Breakdown</span></>, tip: 'Show tasks grouped under their objectives and features' },
  { v: 'prio', label: <><Ico n="rank" /><span className="tbl">Priority</span></>, tip: 'Show one row per task, in priority order. Steps and links stay the same' },
] as const;

function Toolbar({ C, tab }: { C: Computed; tab: Tab }) {
  const view = tab, pg = isPage(tab), prioRows = useStore(s => s.v.prioRows), sel = useStore(s => s.v.sel), critOn = useStore(s => s.v.critOn);
  const linesOn = useStore(s => s.v.linesOn), tagsOn = useStore(s => s.v.tagsOn), mapZ = useStore(s => s.v.mapZ), full = useStore(s => s.v.full);
  const v = { view, prioRows, sel, critOn, linesOn, tagsOn, mapZ, full };
  const edit = useCanEdit();
  // Sticky stack: the app bar at the top (--ab, AppBarStart), the toolbar under it, and what sticks on the page under both
  // (--stk). Measured, so they stack without gaps at any zoom and in full screen (the app bar measures 0 there).
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tb = bar.current!, ab = document.querySelector<HTMLElement>('.appbar'), set = () => document.documentElement.style.setProperty('--stk', (ab?.offsetHeight || 0) + tb.offsetHeight + 'px');
    const ro = new ResizeObserver(set); ro.observe(tb); if (ab) ro.observe(ab); set();
    return () => ro.disconnect();
  }, []);
  const rv = pg || v.view === 'rel' || v.view === 'board' || v.view === 'backlog' || v.view === 'metrics' || v.view === 'story', map = v.view === 'map', pr = map && v.prioRows, prT = pr ? 'Priority rows have no objectives or features to expand or collapse' : undefined;
  const home = (t: 'feat' | 'task') => addHome(C, v.sel, t);
  const addSub = (t: 'feat' | 'task', need: string) => { const h = home(t); return h ? `In ${C.lbl[h.id]} ${h.name || 'Untitled'}` : `Add ${need} first` };
  // The tools keep one order on every view, pinned right: Rows (map), Filter, View, zoom (map), then Add, Undo, Legend
  // and Full screen at fixed places from the right end. One that doesn't apply to a view is off and says why: on the
  // plan's own pages that is every one but Undo (what such a page adds is on its own line, under the toolbar). A phone has no
  // room for a row of them, so there only Undo shows (styles/logs.css).
  return <div className="toolbar" role="toolbar" aria-label="Plan tools" ref={bar}>
    <Tabs tab={tab} />
    <div className="tools">
      <Segmented id="rows-sw" aria-label="Rows" hidden={!map} attr="data-rows" value={v.prioRows ? 'prio' : 'tree'} onPick={r => { if ((r === 'prio') !== v.prioRows) setPrioRows(r === 'prio') }} choices={ROWS} />
      <span className="tsep" id="rows-sep" hidden={!map}></span>
      <Filter C={C} tab={tab} />
      <Menu id="vwl" label="View options" trigger={<Tip tip={rv ? `View options don't apply to ${VNAME[v.view]}` : 'View options: lines, tags, rows and what to show'} wrap={rv}><button className="btn quiet" id="vw-btn" disabled={rv}><Ico n="view" /><span className="tbl">View</span><Ico n="chev-down" c="cv" /></button></Tip>}>
        <p className="fh" aria-hidden="true">Rows</p>
        <Item id="exp" disabled={rv || pr} tip={prT} onSelect={expandAll}><Ico n="unfold" />Expand all</Item>
        <Item id="col" disabled={rv || pr} tip={prT} onSelect={collapseFeatures}><Ico n="fold" />Collapse features</Item>
        <p className="fh" aria-hidden="true">Lines</p>
        <Check id="crit" checked={v.critOn} disabled={rv} onSelect={() => setView({ critOn: !v.critOn })}>Critical path</Check>
        <Check id="lines" checked={v.linesOn} disabled={!map} tip={withKey('Dependency lines', 'lines')} onSelect={() => setLines(!v.linesOn)}>Dependency lines<kbd className="vkb">L</kbd></Check>
        <Check id="tags" checked={v.tagsOn} disabled={rv || !v.linesOn} tip={v.linesOn ? '' : 'Turn on Dependency lines to see link tags'} onSelect={() => setTags(!v.tagsOn)}>Link tags<kbd className="vkb">T</kbd></Check>
        <Item id="unnudge" disabled={rv} onSelect={unnudge}><Ico n="reset" />Reset line positions</Item>
        {/* On phones the map's zoom buttons give their toolbar room to these items (styles/responsive.css). */}
        {map ? <><p className="fh vw-zm" aria-hidden="true">Zoom</p>
          <Item id="vw-zm-in" className="vw-zm" disabled={v.mapZ >= ZMAX - 1e-3} onSelect={() => zoomBy(1)}><Ico n="zoom-in" />Zoom in</Item>
          <Item id="vw-zm-out" className="vw-zm" disabled={v.mapZ <= ZMIN + 1e-3} onSelect={() => zoomBy(-1)}><Ico n="zoom-out" />Zoom out</Item>
          <Item id="vw-zm-0" className="vw-zm" onSelect={() => zoomTo(1)}><Ico n="reset" />{`Reset zoom (${Math.round(v.mapZ * 100)}%)`}</Item></> : null}
        <Sep />
        <Item id="vw-find" onSelect={openFind}><Ico n="search" />Find an item<kbd className="vkb">{KEY.find}</kbd></Item>
      </Menu>
      <ZoomButtons className="zmg" id="zm-grp" aria-label="Map zoom" hidden={!map} ids={['zm-out', 'zm-0', 'zm-in']} z={v.mapZ} min={ZMIN} max={ZMAX} onStep={zoomBy} onReset={() => zoomTo(1)}
        tips={[`Zoom out. Or hold ${kl('Mod')} and scroll over the map, or pinch.`, 'Map zoom. Click to reset to 100%', `Zoom in. Or hold ${kl('Mod')} and scroll over the map, or pinch.`]} />
      {edit ? <><span className="tsep"></span>
      <Menu id="add" label="Add to plan" trigger={<Tip tip={pg ? `Add doesn't apply to ${VNAME[tab]}` : 'Add an objective, feature, task, milestone or release'} wrap={pg}><button className="btn quiet" id="add-btn" disabled={pg}><Ico n="plus" /><span className="tbl">Add</span><Ico n="chev-down" c="cv" /></button></Tip>}>
        <p className="fh" aria-hidden="true">Work</p>
        <Item data-add="obj" onSelect={() => addItem('obj')}><KindMark k="obj" />Objective</Item>
        <Item data-add="feat" disabled={!home('feat')} onSelect={() => addItem('feat', home('feat')!.id)}><KindMark k="feat" />Feature<span className="msub">{addSub('feat', 'an objective')}</span></Item>
        <Item data-add="task" disabled={!home('task')} onSelect={() => addItem('task', home('task')!.id)}><KindMark k="task" />Task<kbd className="vkb">{KEY.newTask}</kbd><span className="msub">{addSub('task', 'a feature')}</span></Item>
        <p className="fh" aria-hidden="true">Checkpoints</p>
        <Item data-add="ms" onSelect={() => addItem('ms')}><KindMark k="ms" />Milestone</Item>
        <Item data-add="ext" onSelect={() => addItem('ext')}><KindMark k="ext" />External item</Item>
        <Item data-add="rel" onSelect={addRel}><KindMark k="rel" />Release</Item>
      </Menu>
      <IconButton icon="undo" className="quiet" id="undo" label="Undo" tip={withKey('Undo', 'undo')} disabled={!canUndo()} onClick={undo} /></> : null}
      <span className="tsep"></span>
      <div className="zm">
        <Legend view={tab} off={pg} />
        <FullScreen on={v.full} off={pg ? VNAME[tab] : undefined} />
      </div>
    </div>
  </div>;
}

/** off: the name of the page it doesn't apply to (one of the plan's own; the roadmap has Present). */
function FullScreen({ on, off }: { on: boolean; off?: string }) {
  const l = on ? 'Exit full screen' : 'Full screen';
  return <Tip tip={off ? `Full screen doesn't apply to ${off}` : l + (on ? '. Esc also exits.' : ': hide the sidebar and header. Esc exits.')} wrap={!!off}><button className="btn quiet icon" id="fs-btn" aria-pressed={on} aria-label={l} disabled={!!off} onClick={() => setFull(!on)}><Ico n="maximize" c="fs-on" /><Ico n="minimize" c="fs-off" /></button></Tip>;
}

// ------------------------------------------------------------------ main
/** The box a tab scrolls sideways in; the Map, Grid and Gantt slide instead (state/hscroll.ts). */
const SIDE: Partial<Record<Tab, string>> = { board: '#kanv .kn-scroll', story: '#smv .sm-scroll' };
/** Opens a tab where it was left, or at its top (ui/hold.ts). Drawn before the views, so that a long list in one, or an entry in a
 * log, then has the last word. */
function TabPlace({ plan, tab }: { plan: string; tab: Tab }) {
  const relPage = useStore(s => s.v.relPage), place = placeOf(plan, tab === 'rel' && relPage ? 'rel/' + relPage : tab);
  useLayoutEffect(() => {
    if (tab === 'map' || tab === 'grid' || tab === 'gantt') return openTab(place, { get: () => hsGet(tab), set: x => hsPut(tab, x) });
    const box = SIDE[tab], el = box ? document.querySelector(box) : null;
    let x = 0;
    // Kept as it scrolls: the box is gone by the time the tab is.
    const keep = (e: Event) => { const t = e.target; if (box && t instanceof Element && t.matches(box)) x = t.scrollLeft };
    document.addEventListener('scroll', keep, { capture: true, passive: true });
    const off = openTab(place, { get: () => x, set: to => { x = to; if (el) el.scrollLeft = to } });
    return () => { document.removeEventListener('scroll', keep, true); off() };
  }, [place, tab]);
  return null;
}
/** The people part of "Showing X of Y tasks" (#333): whose work, which owners, which teams. */
function whoSum(S: Plan, C: Computed, flt: Flt, who: Who | null, teams: readonly Team[] | undefined) {
  const p: string[] = [];
  if (flt.mine === true && who) p.push(`${who.me.name}'s work`); else if (typeof flt.mine === 'string') p.push(`${flt.mine}'s work`);
  if (flt.owners?.length) p.push('owned by ' + flt.owners.map(o => o || 'no one').join(', '));
  const tn = who && flt.teams?.length ? flt.teams.map(id => teams?.find(t => t.id === id)?.name).filter(Boolean) : [];
  if (tn.length) p.push('in ' + tn.join(', '));
  if (flt.q?.trim()) p.push(`matching ${flt.q.trim()}`);
  if (flt.labels?.length) p.push('labelled ' + flt.labels.map(l => l || 'nothing').join(', '));
  if (flt.sprints?.length) p.push('in ' + flt.sprints.map(s => s || 'no sprint').join(', '));
  if (flt.rels?.length) p.push('in ' + flt.rels.map(id => id ? S.releases.find(r => r.id === id)?.name : 'no release').filter(Boolean).join(', '));
  if (flt.feats?.length) p.push('in ' + flt.feats.map(id => C.map[id]?.name).filter(Boolean).join(', '));
  return p.length ? ': ' + p.join(', ') : '';
}
/** The note over a starter plan offers the first tour itself, so the corner card needn't (News.tsx). */
function StarterTour() {
  const { mine } = useNews(), m = mine.find(x => x.entry.kind === 'welcome');
  return m ? <button type="button" className="btn sm" id="note-tour" onClick={() => startTour(m, 'plan')}>Show me round</button> : null;
}
/** page: the plan's views ('plan'), or the one of its own pages that takes their place under the same top bar,
 * summary and tab row (#1066). Such a page is one screen tall (.main.pgm, styles/logs.css). */
export function Main({ page }: { page: 'plan' | PlanPage }) {
  const { S, C } = usePlan(), view = useStore(s => s.v.view), flt = liveFlt(S, useStore(s => s.v.flt)), noteX = useStore(s => s.noteX), who = useStore(s => s.who), teams = people.use()?.teams, edit = useCanEdit();
  const gvOwn = useGridView().own, on = !!C.fs, rv = view === 'rel' || view === 'metrics', shown = on ? C.order.filter(t => C.fs!.has(t.id)).length : C.order.length;
  const pg = page !== 'plan', tab: Tab = pg ? page : view, plan = useStore(s => s.cur?.id ?? '');
  return <main className={'main' + (pg ? ' pgm' : '')}>
    <AppBar noMap={pg} />
    <div className="content">
      <Summary S={S} C={C} tab={tab} />
      <div className="note" id="note" hidden={!(S.sample || S.starter) || noteX}><Ico n="info" c="nti" /><p>{S.starter ? 'This is your starter plan: each task is a short lesson. Click a task, then the panel button at the top of the box that opens: its Notes say what to try.'
        : 'This is a sample plan to show how everything works. Create your own with New plan, or import a CSV or Excel export.'}</p>{S.starter ? <StarterTour /> : null}<Tip tip="Dismiss for this plan"><button className="btn icon sm" id="note-x" aria-label="Dismiss this note" onClick={dismissNote}><Ico n="x" /></button></Tip></div>
      <Toolbar C={C} tab={tab} />
      {pg ? null : <>
        <p className="fltsum" id="fltsum" role="status" hidden={rv || !on || view === 'grid' && gvOwn !== 'default'}>{on ? <>Showing <b>{shown}</b>{` of ${C.order.length} tasks${whoSum(S, C, flt, who, teams)}`}<button data-fp="all" onClick={clearFlt}>Clear</button></> : null}</p>
        <ScenarioBar />
        <BaselineBar />
        {view === 'grid' ? <GridViewBar /> : null}
      </>}
      {/* data-ro: a plan you can only view, so nothing looks draggable (map.css, #631). The view panels, or the one page.
          Each view's surface renders into its panel (web/ARCHITECTURE.md, Port checklist). */}
      <TabPlace plan={plan} tab={tab} />
      <div id="views" tabIndex={-1} data-ro={edit ? undefined : ''}>
        {page === 'decisions' ? <Decisions /> : page === 'raid' ? <Raid /> : page === 'report' ? <Report key={plan} plan={plan} /> : page === 'roadmap' ? <Roadmap /> : <>
          <MapView hidden={view !== 'map'} />
          <Grid />
          <Gantt />
          <Releases />
          <Board />
          <Backlog />
          <Story />
          <Metrics />
        </>}
      </div>
    </div>
    <FieldsHost S={S} /><TypeHost S={S} />
    <StatusesHost S={S} />
  </main>;
}
