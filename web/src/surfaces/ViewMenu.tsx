// The toolbar's View menu (#1085, decision 293): the one place for the options of the tab that is showing, so no tab
// keeps a gear, a ⋯ or a line of buttons of its own for them. What a tab offers is defined beside the tab (BoardOpts,
// BacklogOpts, StoryOpts, MetricsOpts); the map's, the Grid's and the Gantt's are here, as they always were.
import { ZO } from '../model/core';
import type { View } from '../model/types';
import { collapseFeatures, expandAll, unnudge, zoomBy, zoomTo } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { KEY, withKey } from '../state/shortcuts';
import { editView, setLines, setTags, setView, ZMAX, ZMIN } from '../state/store';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Pop, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { BacklogOpts } from './Backlog';
import { BoardOpts } from './BoardCols';
import { openFind } from './Find';
import { MetricsOpts } from './Metrics';
import { openSchedule } from './Schedule';
import { StoryOpts } from './Story';
import { tl } from './Timeline';

const TIP: Record<View, string> = {
  map: 'View options: lines, tags, rows and what to show',
  grid: 'View options: rows and the critical path',
  gantt: 'View options: the scale, swimlanes, rows and lines',
  rel: 'View options',
  board: 'View options: swimlanes and columns',
  backlog: 'View options: sections and the selection',
  story: 'View options: slices and compact cards',
  metrics: 'View options: the range and the team',
};
// Gantt swimlanes (#399): the plan's breakdown, or a lane of tasks per owner or team.
const LANES = [['none', 'Breakdown', 'Rows under their objectives and features'], ['owner', 'By owner', 'A swimlane of tasks per owner'], ['team', 'By team', 'A swimlane of tasks per team (the Team field)']] as const;

/** The map's, the Grid's and the Gantt's: rows, lines and, on the map, zoom. */
function PlanOpts({ view }: { view: 'map' | 'grid' | 'gantt' }) {
  const prioRows = useStore(s => s.v.prioRows), critOn = useStore(s => s.v.critOn), linesOn = useStore(s => s.v.linesOn), tagsOn = useStore(s => s.v.tagsOn), mapZ = useStore(s => s.v.mapZ);
  const map = view === 'map', pr = map && prioRows, prT = pr ? 'Priority rows have no objectives or features to expand or collapse' : undefined;
  return <>
    <p className="fh" aria-hidden="true">Rows</p>
    <Item id="exp" disabled={pr} tip={prT} onSelect={expandAll}><Ico n="unfold" />Expand all</Item>
    <Item id="col" disabled={pr} tip={prT} onSelect={collapseFeatures}><Ico n="fold" />Collapse features</Item>
    <p className="fh" aria-hidden="true">Lines</p>
    <Check id="crit" checked={critOn} onSelect={() => setView({ critOn: !critOn })}>Critical path</Check>
    <Check id="lines" checked={linesOn} disabled={!map} tip={withKey('Dependency lines', 'lines')} onSelect={() => setLines(!linesOn)}>Dependency lines<kbd className="vkb">L</kbd></Check>
    <Check id="tags" checked={tagsOn} disabled={!linesOn} tip={linesOn ? '' : 'Turn on Dependency lines to see link tags'} onSelect={() => setTags(!tagsOn)}>Link tags<kbd className="vkb">T</kbd></Check>
    <Item id="unnudge" onSelect={unnudge}><Ico n="reset" />Reset line positions</Item>
    {/* On phones the map's zoom buttons give their toolbar room to these items (styles/responsive.css). */}
    {map ? <><p className="fh vw-zm" aria-hidden="true">Zoom</p>
      <Item id="vw-zm-in" className="vw-zm" disabled={mapZ >= ZMAX - 1e-3} onSelect={() => zoomBy(1)}><Ico n="zoom-in" />Zoom in</Item>
      <Item id="vw-zm-out" className="vw-zm" disabled={mapZ <= ZMIN + 1e-3} onSelect={() => zoomBy(-1)}><Ico n="zoom-out" />Zoom out</Item>
      <Item id="vw-zm-0" className="vw-zm" onSelect={() => zoomTo(1)}><Ico n="reset" />{`Reset zoom (${Math.round(mapZ * 100)}%)`}</Item></> : null}
  </>;
}

/** The Gantt's own: the scale of its dates, dated items only, and swimlanes (#399). Kept in the plan, like the map's
 * timeline, whose strip has its own buttons for the first two. */
function GanttOpts() {
  const t = usePlan().S.tl, lanes = t.lanes ?? 'none';
  return <>
    <p className="fh" aria-hidden="true">Scale</p>
    {Object.entries(ZO).map(([k, o]) => <Check key={k} id={'tl-z-' + k} checked={t.zoom === k} onSelect={() => { tl.reset = true; editView(S => { S.tl.zoom = k }) }}>{o.label}</Check>)}
    <p className="fh" aria-hidden="true">Swimlanes</p>
    {LANES.map(([k, l, tip]) => <Check key={k} id={'tl-l-' + k} checked={lanes === k} tip={tip} onSelect={() => editView(S => { if (k === 'none') delete S.tl.lanes; else S.tl.lanes = k })}>{l}</Check>)}
    <p className="fh" aria-hidden="true">Show</p>
    <Check id="tl-only" checked={!!t.only} onSelect={() => editView(S => { S.tl.only = !S.tl.only })}>Dated items only</Check>
  </>;
}

/** view: the tab's view. off: the name of one of the plan's own pages, which has its options on its own line. */
export function ViewMenu({ view, off }: { view: View; off?: string }) {
  const edit = useCanEdit();
  const trigger = <Tip tip={off ? `View options don't apply to ${off}` : TIP[view]} wrap={!!off}><button className="btn quiet" id="vw-btn" disabled={!!off}><Ico n="view" /><span className="tbl">View</span><Ico n="chev-down" c="cv" /></button></Tip>;
  // Metrics picks from lists, which a menu can't hold: the same button opens a small panel instead.
  if (view === 'metrics' && !off) return <Pop id="vwl" className="menu vw-form" label="View options" trigger={trigger}><MetricsOpts /></Pop>;
  return <Menu id="vwl" label="View options" trigger={trigger}>
    {view === 'gantt' ? <GanttOpts /> : null}
    {view === 'map' || view === 'grid' || view === 'gantt' ? <PlanOpts view={view} /> : view === 'board' ? <BoardOpts /> : view === 'backlog' ? <BacklogOpts /> : view === 'story' ? <StoryOpts /> : null}
    {view === 'rel' ? null : <Sep />}
    {view === 'gantt' && edit ? <Item id="sched-open" onSelect={openSchedule}><Ico n="calendar" />Suggest dates…</Item> : null}
    <Item id="vw-find" onSelect={openFind}><Ico n="search" />Find an item<kbd className="vkb">{KEY.find}</kbd></Item>
  </Menu>;
}
