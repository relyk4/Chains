// The main column: app bar, plan summary, sample note, toolbar (view tabs, Rows, Filter, View, Add, Undo, zoom,
// Legend, full screen), filter summary and the four view panels. Ported from index.html's <main>, map.js renderStats,
// views.js renderView, wiring.js renderFlt and the toolbar handlers in handlers.js.
import { setWatch, watching } from '../state/inbox';
import { kl } from '../state/platform';
import { KEY, withKey } from '../state/shortcuts';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Gantt } from './Gantt';
import { Grid } from './Grid';
import { GridViewBar } from './GridViews';
import { useGridView } from '../state/gridViews';
import { FieldsHost } from './CustomFields';
import { StatusesHost } from './Statuses';
import { Releases } from './Releases';
import { Backlog } from './Backlog';
import { Story } from './Story';
import { Board } from './Board';
import { Metrics } from './Metrics';
import { tl } from './Timeline';
import { SaveDot } from './History';
import { fd } from '../model/core';
import { FST, fltN, held, initials, lateHeld } from '../model/compute';
import { SprintFilter, WhoFilter } from './WhoFilter';
import { csv, exportText, jiraCsv } from '../model/export';
import type { Computed, Flt, Plan, View, Who } from '../model/types';
import { people, type Team } from '../state/team';
import { addHome, addItem, addRel, collapseFeatures, expandAll, setFull, toggleFocus, unnudge, zoomBy, zoomTo } from '../state/actions';
import { download, fileSafe } from '../state/api';
import { exportPdf, exportPng } from '../state/mapExport';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { AccessDialog, ViewOnlyBadge } from './Access';
import { ScenarioBar, ScenariosDialog } from './Scenarios';
import { archivePlan, beginEdit, canManage, clearFlt, store, canUndo, dismissNote, duplicatePlan, setFlt, setLines, setPrioRows, setTags, setView, soft, toast, undo, ZMAX, ZMIN } from '../state/store';
import { PLAN_NAME_MAX } from '../../../shared/plan';
import { CheckRow, Count, IconButton, Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { KindMark } from './ContextMenus';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
import { MapView } from './Map';
import legendHtml from './legend.html' with { type: 'text' };
import { Tip } from '../ui/Tip';
import { SearchBox } from './Search';
import { BaselineBar } from './Baseline';

// ------------------------------------------------------------------ app bar
/** The app bar's start, shared with the Calendar's: the demo sign-in warning and, on phones, the sidebar button. */
export function AppBarStart() {
  const demo = useStore(s => s.demo) !== null;
  return <>
    {/* In the sticky header so it stays in view; stickTops counts it in --ab. */}
    {demo ? <p className="demo-bar" id="demo-bar" role="note"><Ico n="alert" />Demo sign-in: anyone can act as anyone. Don't use with real data.</p> : null}
    <IconButton icon="menu" id="rail-tg" label="Show plans" onClick={() => setView({ railOpen: !store.get().v.railOpen })} />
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
    {vs.slice(0, SHOW).map(v => <span key={v.id} className="avi pres-a">{initials(v.name)}</span>)}
    {vs.length > SHOW ? <span className="avi pres-a pres-n">{`+${vs.length - SHOW}`}</span> : null}
  </span></Tip>;
}
/** Watch the whole plan (#384), behind a sign-in. */
function WatchPlan() {
  const w = watching.use();
  return w ? <Check id="watch-plan" checked={w.whole} onSelect={() => void setWatch(!w.whole)}>Watch this plan</Check> : null;
}
function AppBar() {
  const { S, C } = usePlan(), histOpen = useStore(s => s.v.histOpen), cur = useStore(s => s.cur), view = useStore(s => s.v.view);
  const manage = useStore(canManage), [acc, setAcc] = useState(false), [scn, setScn] = useState(false), [long, setLong] = useState(false);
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
      {view === 'map' ? <>
        <p className="fh" aria-hidden="true">Export map</p>
        <Item data-m="png" aria-label="Export map as image (PNG)" onSelect={() => void exportPng(false)}><Ico n="download" />Image (PNG)</Item>
        <Item data-m="pngl" aria-label="Export map as image in the light theme (PNG)" onSelect={() => void exportPng(true)}><Ico n="sun" />Image, light theme (PNG)</Item>
        <Item data-m="pdf" aria-label="Export map as PDF (print)" onSelect={() => void exportPdf()}><Ico n="download" />PDF</Item>
      </> : null}
      {manage ? <><Sep /><Item data-m="arch" onSelect={archivePlan}><Ico n="archive" />Archive plan</Item></> : null}
    </Menu>
    {acc ? <AccessDialog onClose={() => setAcc(false)} /> : null}
    {scn ? <ScenariosDialog onClose={() => setScn(false)} /> : null}
  </header>;
}
/** Plan settings open in the editor drawer (the drawer surface renders them). */
const openPlanSettings = () => setView({ calOpen: true, sel: null, selRel: null, histOpen: false });

// ------------------------------------------------------------------ summary (map.js renderStats)
function Summary({ S, C }: { S: Plan; C: Computed }) {
  const focus = useStore(s => s.v.focus);
  const c: Record<string, number> = {}; C.order.forEach(t => { c[C.eff[t.id]!] = (c[C.eff[t.id]!] || 0) + 1 });
  const nodes = [...C.mss, ...C.exts, ...C.order];
  const down = C.order.filter(t => held(C, t.id) && C.eff[t.id] !== 'blocked').length, mr = C.mss.filter(m => C.done(m.id)).length;
  const all = [...nodes, ...C.feats].flatMap(n => C.own(n)), bl = all.filter(l => l.st === 'blocked').length, nw = Object.keys(C.warn).length;
  const dfl = nodes.map(n => C.df[n.id] || {}), nl = dfl.filter(f => f.ls || f.od).length, no = dfl.filter(f => f.od).length, nr = dfl.filter(f => f.rk).length;
  const lh = nodes.filter(n => lateHeld(C, n.id) && !C.df[n.id]?.od && !C.df[n.id]?.ls).length;
  const xd = C.exts.filter(x => C.done(x.id)).length, xo = C.exts.filter(x => !C.done(x.id)), xbad = xo.some(x => C.df[x.id]?.od || C.df[x.id]?.rk);
  const n = C.order.length, nd = c.done || 0, pct = n ? Math.min(nd < n ? 99 : 100, Math.round(nd / n * 100)) : 0;
  const pr = (k: string) => ({ 'data-focus': k, 'aria-pressed': focus === k, onClick: () => toggleFocus(k) });
  const s = (x: number, one: string, many: string) => x === 1 ? one : many;
  const segs = ([['done', 'done'], ['doing', 'in progress'], ['ready', 'ready now'], ['waiting', 'waiting'], ['blocked', 'blocked']] as const).filter(([k]) => c[k]);
  // Three problems show as compact chips (blocked, late, at risk); every problem, with its full counts, and the
  // milestones and externals progress sit behind Details. All of them toggle the same highlight.
  const chip = (k: string, cls: string, n: number, word: string, tip: string) => <Tip key={k} tip={tip + '. Click to highlight them'}><button className={'chip alert ' + cls} {...pr(k)}><span><b>{n}</b>{' ' + word}</span></button></Tip>;
  // [key, class, count, chip word (blocked, late, at risk only), full words, tooltip, shown]. Blocked shows when only
  // held-up work is left, late when only work held up by overdue items is.
  const probs: [string, string, number, string, string, string, number][] = [
    ['blocked', 'a-red', c.blocked || 0, 'blocked', `blocked${down ? ` · ${down} held up` : ''}`, 'Blocked tasks and the tasks held up behind them', (c.blocked || 0) + down],
    ['late', 'a-late', nl, 'late', `late${no ? ` · ${no} overdue` : ''}${lh ? ` · ${lh} held up` : ''}`, 'Late or overdue items and the ones held up by overdue work', nl + lh],
    ['risk', 'a-risk', nr, 'at risk', 'at risk', 'Items at risk of missing their date', nr],
    ['warn', 'a-red', nw, '', s(nw, 'link conflict', 'link conflicts'), 'Tasks whose status breaks a link: started or finished before what they wait on', nw],
    ['bklink', 'a-red', bl, '', 'blocked ' + s(bl, 'link', 'links'), `${bl} of ${all.length} links are marked blocked`, bl],
    ['ext', 'a-late', xbad ? xo.length : 0, '', `${s(xo.length, 'external item', 'external items')} not delivered`, 'External items not yet delivered, some overdue or at risk, and the work that waits on them', xbad ? xo.length : 0],
  ];
  const more = probs.filter(p => p[6]), top = more.filter(p => p[3]).map(p => chip(p[0], p[1], p[2], p[3] + (p[2] ? '' : p[4].slice(p[3].length)), p[5]));
  const ms = C.mss.length ? `${mr} of ${C.mss.length} milestones` : '', xb = C.exts.length ? <Tip tip="Highlight the external items not yet delivered and the work that waits on them"><button className="pmx" {...pr('ext')}>{`${xd} of ${C.exts.length} external items delivered`}</button></Tip> : null;
  // The status date sits in the header; phones hide that, so the summary carries its own copy.
  const asTx = `As of ${fd(C.T)}${S.cal.asof ? ' (fixed)' : ''}`, asTip = (S.cal.asof ? 'Status date, set in Plan settings' : 'Status date: today') + '. Late, overdue and at-risk work is worked out as of this date. Click to change it';
  return <div id="tal" className="smry" role="region" aria-label="Plan summary">
    {n ? <div className="pb" role="group" aria-label="Tasks by status. Click a part to highlight those tasks">{segs.map(([k, l]) => <Tip key={k} tip={`${c[k]} ${l}`}><button className={'pbs ' + k} style={{ flexGrow: c[k] }} {...pr(k)} aria-label={`${c[k]} ${l}`}></button></Tip>)}</div> : null}
    <span className="ptx">{n ? <><b>{`${nd} of ${n}`}</b>{` done · ${pct}%`}</> : 'No tasks yet'}</span>
    <div className="att" role="group" aria-label="Needs attention">{top.length ? top : <span className="aok"><Ico n="check" />Nothing blocked or late</span>}</div>
    <Pop id="smd" className="menu smd" label="Plan details"
      trigger={<Tip tip="See every problem, milestone and external item"><button className="btn quiet sm" id="smd-btn" aria-haspopup="dialog">Details<Ico n="chev-down" c="cv" /></button></Tip>}>
      {more.length ? <><p className="fh">Needs attention</p>{more.map(p => chip(p[0], p[1], p[2], p[4], p[5]))}</> : <p className="aok"><Ico n="check" />Nothing needs attention</p>}
      {ms || xb ? <><p className="fh">Progress</p>{ms ? <p className="smd-p">{ms}</p> : null}{xb ? <p className="smd-p">{xb}</p> : null}</> : null}
    </Pop>
    <Tip tip={asTip}><button className="pmx asof" data-cal="0" onClick={openPlanSettings}>{asTx}</button></Tip>
  </div>;
}

// ------------------------------------------------------------------ toolbar
const TABS: [View, string, string][] = [['map', 'map', 'Dependency map'], ['grid', 'grid', 'Grid'], ['gantt', 'gantt', 'Gantt'], ['rel', 'flag', 'Releases'], ['board', 'board', 'Board'], ['backlog', 'rank', 'Backlog'], ['story', 'storymap', 'Story map'], ['metrics', 'chart', 'Metrics']];
const VNAME = Object.fromEntries(TABS.map(([v, , l]) => [v, l])) as Record<View, string>;
const TAB_KEY = { map: 'map', grid: 'grid', gantt: 'gantt', rel: 'rel', board: 'board', backlog: 'backlog', metrics: 'metrics', story: 'story' } as const;
const PANEL: Record<View, string> = { map: 'board', grid: 'gridv', gantt: 'ganttv', rel: 'relv', board: 'kanv', backlog: 'bkv', metrics: 'metv', story: 'smv' };
/** The views that fit the tab row (and the row's least width, set on it): every tab is measured in a hidden copy of the row (`.tabs-m`), then the ones past
 *  the room left (keeping the chosen view, in order) move into More. */
function fitTabs(box: HTMLElement, view: View): View[] {
  const m = box.querySelector<HTMLElement>('.tabs-m');
  if (!m) return [];
  const gap = parseFloat(getComputedStyle(m).columnGap) || 0, ws = [...m.children].map(c => (c as HTMLElement).offsetWidth + gap), more = ws.pop() ?? 0, bs = getComputedStyle(box), room = box.clientWidth - (parseFloat(bs.paddingLeft) || 0) - (parseFloat(bs.paddingRight) || 0);
  const pad = box.offsetWidth - box.clientWidth + (parseFloat(bs.paddingLeft) || 0) + (parseFloat(bs.paddingRight) || 0), cur = ws[TABS.findIndex(t => t[0] === view)] ?? 0;
  // The chosen tab and More never shrink away: the tab row keeps their width, and the tools take a row of their own
  // instead (a phone's map toolbar, #514).
  box.style.minWidth = `${Math.ceil(cur + more + pad)}px`;
  if (ws.reduce((a, w) => a + w, 0) <= room) return [];
  let used = more + cur;
  const out: View[] = [];
  TABS.forEach(([v], i) => { if (v === view) return; if (out.length === 0 && used + ws[i]! <= room) used += ws[i]!; else out.push(v) });
  return out;
}

function Tabs({ view }: { view: View }) {
  const ref = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), [out, setOut] = useState<View[]>([]);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => setOut(o => { const n = fitTabs(el, view); return n.join() === o.join() ? o : n });
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [view]);
  // A click on the Grid tab hands focus to the grid; arrow keys keep it on the tabs.
  const go = (v: View, kb?: boolean) => { tl.reset = true; setView({ view: v, relPage: v === 'rel' ? null : store.get().v.relPage }); if (v === 'grid' && !kb) setTimeout(() => document.getElementById('gridv')?.focus({ preventScroll: true })) };
  // APG tabs, automatic activation: Left and Right, Home and End move to a tab and show its view.
  const key = (e: KeyboardEvent) => {
    const ts = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role=tab]')], i = ts.indexOf(e.target as HTMLButtonElement), k = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ts.length - 1 } as Record<string, number>)[e.key];
    if (i < 0 || k === undefined) return; e.preventDefault(); const t = ts[(k + ts.length) % ts.length]!; go(t.dataset.view as View, true); t.focus();
  };
  const shown = TABS.filter(t => !out.includes(t[0])), hid = TABS.filter(t => out.includes(t[0]));
  return <div className="tabw" ref={box}>
    <div className="seg tabs" role="tablist" aria-label="View" ref={ref} onKeyDown={key}>
      {shown.map(([v, icon, l]) => <Tip key={v} tip={withKey(l, TAB_KEY[v])}><button role="tab" id={'tab-' + v} aria-controls={PANEL[v]} data-view={v} aria-selected={view === v} tabIndex={view === v ? 0 : -1} onClick={() => go(v)}><Ico n={icon} /><span className="tbl">{l}</span></button></Tip>)}
    </div>
    {hid.length ? <Menu id="tab-more" label="More views" trigger={<Tip tip="More views"><button className="btn quiet" id="tab-more-btn"><Ico n="more" /><span className="tbl">More</span><Ico n="chev-down" c="cv" /></button></Tip>}>
      {hid.map(([v, icon, l]) => <Item key={v} data-view={v} onSelect={() => go(v)}><Ico n={icon} />{l}<kbd className="vkb">{KEY[TAB_KEY[v]]}</kbd></Item>)}
    </Menu> : null}
    <div className="seg tabs tabs-m" aria-hidden="true">
      {TABS.map(([v, icon, l]) => <button key={v} type="button" tabIndex={-1} aria-selected={view === v}><Ico n={icon} /><span className="tbl">{l}</span></button>)}
      <button type="button" className="btn quiet" tabIndex={-1}><Ico n="more" /><span className="tbl">More</span><Ico n="chev-down" c="cv" /></button>
    </div>
  </div>;
}

function Filter({ C }: { C: Computed }) {
  const flt = useStore(s => s.v.flt), view = useStore(s => s.v.view);
  const ooOn = useStore(s => !!s.ownerOut?.on && s.plan.S.ownerOut !== false), who = useStore(s => s.who), n = fltN(flt, ooOn, who), on = n > 0, c: Record<string, number> = {}; C.order.forEach(t => { c[C.eff[t.id]!] = (c[C.eff[t.id]!] || 0) + 1 });
  const hideSet = (k: string, show: boolean) => { const h = new Set(flt.hide); if (show) h.delete(k); else h.add(k); setFlt({ ...flt, hide: FST.map(f => f[0]).filter(x => h.has(x)) }) };
  const pick = (p: string) => { if (p === 'all') clearFlt(); else setFlt({ ...flt, hide: p === 'done' ? ['done'] : ['ready', 'doing', 'done'] }) };
  const oo = useStore(s => s.plan.oo);
  // On the Grid the view's Filter menu holds the status filter too (decision 101), so this one steps aside there.
  // The Grid has its own Filter menu (decision 101), so this one is left out there rather than shown off beside it
  // (decision 173's one exception, #535); on Releases and Metrics it stays, off, saying why.
  const own = view === 'grid', rv = view === 'rel' || view === 'metrics';
  const tip = rv ? `Filter doesn't apply to ${VNAME[view]}` : 'Show or hide tasks by status, owner or sprint';
  return <Pop id="flt" className="menu fl" label="Filter"
    trigger={<Tip tip={tip} wrap={rv}><button className="btn quiet" id="flt-btn" aria-haspopup="true" aria-pressed={on} hidden={own} disabled={rv || own}><Ico n="filter" /><span className="tbl">Filter</span>{on ? <Count n={n} /> : null}<Ico n="chev-down" c="cv" /></button></Tip>}>
    <p className="fh">Show tasks that are</p>
    {FST.map(([k, l]) => <CheckRow key={k} cls="fo" data-fs={k} checked={!flt.hide.includes(k)} onChange={on => hideSet(k, on)} inner={<><span className={'dot ' + k}></span><span className="fl1">{l}</span><span className="fc">{c[k] || 0}</span></>} />)}
    {ooOn ? <CheckRow cls="fo" data-fs="owner" checked={!!flt.owner} onChange={on => setFlt({ ...flt, owner: on })} inner={<><span className="fl1">Owner out</span><span className="fc">{oo.size}</span></>} /> : null}
    <WhoFilter C={C} flt={flt} />
    <div className="fq" role="group" aria-label="Quick picks"><button className="btn sm" data-fp="done" onClick={() => pick('done')}>Hide done</button><button className="btn sm" data-fp="stuck" onClick={() => pick('stuck')}>Blocked and waiting</button><button className="btn sm" data-fp="all" disabled={!on} onClick={() => pick('all')}>Show all</button></div>
    <p className="fn">Hiding done work also hides reached milestones and delivered external items. The item you have open always shows.</p>
    <SprintFilter C={C} flt={flt} />
    <p className="fh">On the map</p>
    <CheckRow cls="fo" data-fc="" checked={flt.compact} onChange={on => setFlt({ ...flt, compact: on })} inner={<span className="fl1">Close up empty steps</span>} />
  </Pop>;
}

function Legend({ view }: { view: View }) {
  const [open, setOpen] = useState(false);
  // Swatches use the classes the views draw with, so they can't drift. data-v lists the views an entry applies to.
  return <Pop id="lgd" className="lgd" labelledBy="lgd-h" data={{ 'data-view': view === 'map' || view === 'gantt' ? view : 'list' }} open={open} onOpenChange={setOpen}
    trigger={<IconButton icon="info" className="quiet" id="lgd-btn" aria-haspopup="dialog" label="Legend" tip="Legend: what each colour, shape and tag means" />}>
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

function Toolbar({ C }: { C: Computed }) {
  const view = useStore(s => s.v.view), prioRows = useStore(s => s.v.prioRows), sel = useStore(s => s.v.sel), critOn = useStore(s => s.v.critOn);
  const linesOn = useStore(s => s.v.linesOn), tagsOn = useStore(s => s.v.tagsOn), mapZ = useStore(s => s.v.mapZ), full = useStore(s => s.v.full);
  const v = { view, prioRows, sel, critOn, linesOn, tagsOn, mapZ, full };
  const edit = useCanEdit();
  const rv = v.view === 'rel' || v.view === 'board' || v.view === 'backlog' || v.view === 'metrics' || v.view === 'story', map = v.view === 'map', pr = map && v.prioRows, prT = pr ? 'Priority rows have no objectives or features to expand or collapse' : undefined;
  const home = (t: 'feat' | 'task') => addHome(C, v.sel, t);
  const addSub = (t: 'feat' | 'task', need: string) => { const h = home(t); return h ? `In ${C.lbl[h.id]} ${h.name || 'Untitled'}` : `Add ${need} first` };
  // The tools keep one order on every view, pinned right: Rows (map), Filter, View, zoom (map), then Add, Undo, Legend
  // and Full screen at fixed places from the right end. One that doesn't apply to a view is off and says why.
  return <div className="toolbar" role="toolbar" aria-label="Plan tools">
    <Tabs view={v.view} />
    <div className="tools">
      <Segmented id="rows-sw" aria-label="Rows" hidden={!map} attr="data-rows" value={v.prioRows ? 'prio' : 'tree'} onPick={r => { if ((r === 'prio') !== v.prioRows) setPrioRows(r === 'prio') }} choices={ROWS} />
      <span className="tsep" id="rows-sep" hidden={!map}></span>
      <Filter C={C} />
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
        <Item id="vw-find" onSelect={() => setView({ findOpen: true })}><Ico n="search" />Find an item<kbd className="vkb">{KEY.find}</kbd></Item>
      </Menu>
      <div className="seg zmg" id="zm-grp" role="group" aria-label="Map zoom" hidden={!map}>
        <Tip tip={`Zoom out. Or hold ${kl('Mod')} and scroll over the map, or pinch.`}><button id="zm-out" aria-label="Zoom out" disabled={v.mapZ <= ZMIN + 1e-3} onClick={() => zoomBy(-1)}><Ico n="zoom-out" /></button></Tip>
        <Tip tip="Map zoom. Click to reset to 100%"><button id="zm-0" onClick={() => zoomTo(1)}>{Math.round(v.mapZ * 100) + '%'}</button></Tip>
        <Tip tip={`Zoom in. Or hold ${kl('Mod')} and scroll over the map, or pinch.`}><button id="zm-in" aria-label="Zoom in" disabled={v.mapZ >= ZMAX - 1e-3} onClick={() => zoomBy(1)}><Ico n="zoom-in" /></button></Tip>
      </div>
      {edit ? <><span className="tsep"></span>
      <Menu id="add" label="Add to plan" trigger={<Tip tip="Add an objective, feature, task, milestone or release"><button className="btn quiet" id="add-btn"><Ico n="plus" /><span className="tbl">Add</span><Ico n="chev-down" c="cv" /></button></Tip>}>
        <p className="fh" aria-hidden="true">Work</p>
        <Item data-add="obj" onSelect={() => addItem('obj')}><KindMark k="obj" />Objective</Item>
        <Item data-add="feat" disabled={!home('feat')} onSelect={() => addItem('feat', home('feat')!.id)}><KindMark k="feat" />Feature<span className="msub">{addSub('feat', 'an objective')}</span></Item>
        <Item data-add="task" disabled={!home('task')} onSelect={() => addItem('task', home('task')!.id)}><KindMark k="task" />Task<span className="msub">{addSub('task', 'a feature')}</span><kbd className="vkb">{KEY.newTask}</kbd></Item>
        <p className="fh" aria-hidden="true">Checkpoints</p>
        <Item data-add="ms" onSelect={() => addItem('ms')}><KindMark k="ms" />Milestone</Item>
        <Item data-add="ext" onSelect={() => addItem('ext')}><KindMark k="ext" />External dependency</Item>
        <Item data-add="rel" onSelect={addRel}><KindMark k="rel" />Release</Item>
      </Menu>
      <IconButton icon="undo" className="quiet" id="undo" label="Undo" tip={withKey('Undo', 'undo')} disabled={!canUndo()} onClick={undo} /></> : null}
      <span className="tsep"></span>
      <div className="zm">
        <Legend view={v.view} />
        <FullScreen on={v.full} />
      </div>
    </div>
  </div>;
}

function FullScreen({ on }: { on: boolean }) {
  const l = on ? 'Exit full screen' : 'Full screen';
  return <Tip tip={l + (on ? '. Esc also exits.' : ': hide the sidebar and header. Esc exits.')}><button className="btn quiet icon" id="fs-btn" aria-pressed={on} aria-label={l} onClick={() => setFull(!on)}><Ico n="maximize" c="fs-on" /><Ico n="minimize" c="fs-off" /></button></Tip>;
}

// ------------------------------------------------------------------ main
/** The people part of "Showing X of Y tasks" (#333): whose work, which owners, which teams. */
function whoSum(flt: Flt, who: Who | null, teams: readonly Team[] | undefined) {
  const p: string[] = [];
  if (flt.mine === true && who) p.push(`${who.me.name}'s work`); else if (typeof flt.mine === 'string') p.push(`${flt.mine}'s work`);
  if (flt.owners?.length) p.push('owned by ' + flt.owners.map(o => o || 'no one').join(', '));
  const tn = who && flt.teams?.length ? flt.teams.map(id => teams?.find(t => t.id === id)?.name).filter(Boolean) : [];
  if (tn.length) p.push('in ' + tn.join(', '));
  if (flt.q?.trim()) p.push(`matching ${flt.q.trim()}`);
  if (flt.labels?.length) p.push('labelled ' + flt.labels.map(l => l || 'nothing').join(', '));
  if (flt.sprints?.length) p.push('in ' + flt.sprints.map(s => s || 'no sprint').join(', '));
  return p.length ? ': ' + p.join(', ') : '';
}
export function Main() {
  const { S, C } = usePlan(), view = useStore(s => s.v.view), flt = useStore(s => s.v.flt), noteX = useStore(s => s.noteX), who = useStore(s => s.who), teams = people.use()?.teams;
  const gvOwn = useGridView().own, on = !!C.fs, rv = view === 'rel' || view === 'metrics', shown = on ? C.order.filter(t => C.fs!.has(t.id)).length : C.order.length;
  return <main className="main">
    <AppBar />
    <div className="content">
      <Summary S={S} C={C} />
      <div className="note" id="note" hidden={!S.sample || noteX}><Ico n="info" c="nti" /><p>This is a sample plan to show how everything works. Create your own with New plan, or import a CSV or Excel export.</p><Tip tip="Dismiss for this plan"><button className="btn icon sm" id="note-x" aria-label="Dismiss this note" onClick={dismissNote}><Ico n="x" /></button></Tip></div>
      <Toolbar C={C} />
      <p className="fltsum" id="fltsum" role="status" hidden={rv || !on || view === 'grid' && gvOwn !== 'default'}>{on ? <>Showing <b>{shown}</b>{` of ${C.order.length} tasks${whoSum(flt, who, teams)}`}<button data-fp="all" onClick={clearFlt}>Clear</button></> : null}</p>
      <ScenarioBar />
      <BaselineBar />
      {view === 'grid' ? <GridViewBar /> : null}
      {/* The view panels. Each view's surface renders into its panel (web/ARCHITECTURE.md, Port checklist). */}
      <div id="views" tabIndex={-1}>
        <MapView hidden={view !== 'map'} />
        <Grid />
        <Gantt />
        <Releases />
        <Board />
        <Backlog />
        <Story />
        <Metrics />
      </div>
    </div>
    <FieldsHost S={S} />
    <StatusesHost S={S} />
  </main>;
}
