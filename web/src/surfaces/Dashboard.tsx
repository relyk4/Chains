// Team dashboards (#410, #486): a grid of chart widgets per team, the charts the page already draws (velocity,
// a plan's sprint burndown, cumulative flow or progress; DashWidgets.tsx). The team's pins (server/dashboard.ts) are
// its default; each person rearranges, resizes, adds, removes and configures widgets for themselves, kept in this
// browser (state/dashboard.ts). The team's PM or an admin can make their layout the team's default. Behind a sign-in.
import { arrayMove } from '@dnd-kit/sortable';
import { useEffect, useState } from 'react';
import { pl } from '../model/core';
import { api } from '../state/api';
import { fromPins, loadLayout, MAX_WIDGETS, saveLayout, type Kind, type Pin, type Widget, type Width } from '../state/dashboard';
import { useStore } from '../state/hooks';
import { setView, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { IconButton } from '../ui/controls';
import { DragHandle, SortableList, useSortableItem } from '../ui/dnd';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { AddWidget, WidgetSettings } from './DashDialogs';
import { KIND, Note, Skeleton, SPRINTY, titleOf, WidgetBody } from './DashWidgets';
import { AppBarStart } from './Main';
import { SearchBox } from './Search';

interface Board { team_id: number; team: string; can_edit: boolean; max: number; pins: Pin[] }

export function showDashboard() {
  setView({ tool: 'dashboard', portfolio: false, retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}

/** The sidebar's Dashboard button, behind a sign-in. */
export function DashboardButton({ on }: { on: boolean }) {
  return <Tip tip="Your team's charts" side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="db-btn" aria-current={on ? 'page' : undefined} onClick={showDashboard}>
    <Ico n="chart" /><span className="rln">Dashboard</span><span className="rlt"></span>
  </button></Tip>;
}

/** The team's dashboard as the server has it: its name, who may change it and its default pins. */
function useBoard(tid: number | null) {
  const [got, setGot] = useState<{ team: number; b: Board } | null>(null);
  useEffect(() => {
    if (tid === null) return;
    let live = true;
    api<Board>('GET', '/api/dashboard?team=' + tid).then(b => { if (live) setGot({ team: tid, b }) }, (e: Error) => { if (live) toast('Couldn\'t load the dashboard: ' + e.message) });
    return () => { live = false };
  }, [tid]);
  return [got?.team === tid ? got.b : null, (b: Board) => setGot({ team: b.team_id, b })] as const;
}

type Dlg = { add: true } | { set: string } | null;

export function Dashboard() {
  const p = people.use(), [team, setTeam] = useState<number | null>(null), tid = team ?? p?.me.team_id ?? (p?.me.role === 'admin' ? p.teams[0]?.id : null) ?? null;
  const [b, setB] = useBoard(tid), me = p?.me.id ?? 0, key = `${me}.${tid ?? ''}`;
  // This person's own layout, read again when the team changes; null while they use the team's.
  const [mine, setMine] = useState<{ key: string; w: Widget[] | null } | null>(null);
  if (tid !== null && mine?.key !== key) setMine({ key, w: loadLayout(me, tid) });
  const own = mine?.key === key ? mine.w : null, widgets = own ?? (b ? fromPins(b.pins) : null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const plans = useStore(s => s.plans), arch = useStore(s => s.archList), calOn = moduleOn(p, 'calendar');
  const planName = (id: string | null) => plans.find(x => x.id === id)?.name ?? arch.find(x => x.id === id)?.name ?? null;

  const put = (w: Widget[] | null) => { if (tid === null) return; saveLayout(me, tid, w); setMine({ key, w }) };
  const change = (f: (l: Widget[]) => Widget[]) => { if (widgets) put(f(widgets)) };
  const edit = (id: string, x: Partial<Widget>) => change(l => l.map(w => w.id === id ? { ...w, ...x } : w));
  const remove = (w: Widget) => {
    const before = widgets, was = own;
    change(l => l.filter(x => x.id !== w.id));
    toast(`Removed ${titleOf(w)}.`, { label: 'Undo', run: () => { if (before) put(was === null ? null : before) } });
  };
  const reset = () => {
    const was = own;
    put(null);
    toast('Back to the team\'s layout.', { label: 'Undo', run: () => put(was) });
  };
  const share = () => {
    if (!b || !widgets) return;
    // A widget of a plan that's gone or hidden from this person would make the server refuse the whole list.
    const ok = widgets.filter(w => w.kind === 'velocity' || planName(w.plan) !== null), skip = widgets.length - ok.length;
    api<Board>('PUT', '/api/dashboard?team=' + b.team_id, { pins: ok.map(w => ({ id: w.id, kind: w.kind, plan: w.plan })) })
      .then(n => {
        if (store.get().v.tool !== 'dashboard') return;
        setB(n);
        toast(skip ? `The team's default layout now has these widgets, less ${pl(skip, 'widget')} whose plan you can't open.` : 'The team\'s default layout now has these widgets.');
      }, (e: Error) => toast('Couldn\'t change the team\'s default: ' + e.message));
  };

  const full = (widgets?.length ?? 0) >= MAX_WIDGETS, off: Partial<Record<Kind, string>> = {};
  for (const k of SPRINTY) if (!calOn) off[k] = 'Needs the Calendar, which is turned off.';
  if (widgets?.some(w => w.kind === 'velocity')) off.velocity = 'Already on your dashboard.';
  const teams = (p?.teams ?? []).filter(t => p?.me.role === 'admin' || t.id === p?.me.team_id);
  const editing = dlg && 'set' in dlg ? widgets?.find(w => w.id === dlg.set) ?? null : null;
  const addBtn = <button type="button" className="btn pri" id="db-add" disabled={!widgets || full} title={full ? `A dashboard holds ${MAX_WIDGETS} widgets` : undefined} onClick={() => setDlg({ add: true })}><Ico n="plus" /><span className="bl">Add widget</span></button>;

  return <main className="main dash" id="dash">
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="chart" />Dashboard</h2><span className="grow"></span><SearchBox /></header>
    <div className="content dash-page">
      <div className="kn-bar" role="toolbar" aria-label="Dashboard">
        {teams.length > 1 ? <label className="kn-f"><span>Team</span><Select id="db-team" aria-label="Team" value={String(tid ?? '')} onChange={v => setTeam(+v)}
          options={teams.map(t => ({ v: String(t.id), l: t.name }))} /></label> : <span className="dash-team">{b?.team}</span>}
        {own ? <span className="hint" id="db-own">Your layout</span> : null}
        <span className="grow"></span>
        {addBtn}
        <Menu id="db-menu" label="Dashboard options" trigger={<IconButton icon="more" id="db-more" label="Dashboard options" disabled={!widgets} />}>
          <Item id="db-reset" disabled={!own} onSelect={reset}><Ico n="reset" />Reset to the team's layout</Item>
          {b?.can_edit ? <Item id="db-share" onSelect={share}><Ico n="users" />Make this the team's default</Item> : null}
        </Menu>
      </div>
      {tid === null ? <p className="pk-none" id="db-noteam"><Ico n="chart" />You are not on a team yet, so there is no dashboard to show.</p>
        : !widgets ? <ul className="dash-grid" aria-busy="true">{[1, 2, 3].map(i => <li key={i} className="dw"><div className="dw-card"><Skeleton label="Loading the dashboard" /></div></li>)}</ul>
        : !widgets.length ? <div className="dw-empty" id="db-none"><Note icon="chart">Your dashboard is empty. Add a widget to follow a plan's progress, flow or burndown, or the team's velocity.</Note>{addBtn}</div>
        : <SortableList axis="grid" ids={widgets.map(w => w.id)} onMove={(id, to) => change(l => arrayMove(l, l.findIndex(w => w.id === id), to))}
          name={id => { const w = widgets.find(x => x.id === id); return w ? titleOf(w) : '' }}
          overlay={id => { const w = widgets.find(x => x.id === id); return w ? <div className="drag-card"><Ico n={KIND[w.kind].icon} />{titleOf(w)}</div> : null }}>
          <ul className="dash-grid" id="db-pins">{widgets.map((w, i) => <WidgetCard key={w.id} w={w} at={i} last={widgets.length - 1} move={to => change(l => arrayMove(l, i, to))} team={tid} planName={planName(w.plan)}
            size={x => edit(w.id, x)} settings={() => setDlg({ set: w.id })} remove={() => remove(w)} />)}</ul>
        </SortableList>}
    </div>
    {dlg && 'add' in dlg ? <AddWidget off={off} onClose={() => setDlg(null)} onAdd={w => { change(l => [...l, w]); setDlg(null) }} /> : null}
    {editing ? <WidgetSettings key={editing.id} w={editing} onClose={() => setDlg(null)} onSave={w => { edit(w.id, w); setDlg(null) }} /> : null}
  </main>;
}

const SIZES: readonly [Width, string][] = [[1, 'Narrow: one column'], [2, 'Wide: two columns'], [3, 'Full width']];

/** One widget: its header (grip, title, menu) and its chart. The grip and menu stay quiet until hover or focus. */
function WidgetCard({ w, at, last, move, team, planName, size, settings, remove }: {
  w: Widget; at: number; last: number; move: (to: number) => void; team: number; planName: string | null; size: (x: Partial<Widget>) => void; settings: () => void; remove: () => void;
}) {
  const title = titleOf(w), { setNode, style, dragging, handle } = useSortableItem(w.id, `Move ${title}`), h = `dw-${w.id}-h`;
  return <li ref={setNode} style={style} className={`dw w${w.w}${w.tall ? ' tall' : ''}${dragging ? ' drag-gap' : ''}`} data-kind={w.kind} data-id={w.id}>
    <section className="dw-card" aria-labelledby={h}>
      <header className="dw-hd">
        <h3 className="dw-h" id={h}>{title}</h3>
        {w.plan && planName ? <span className="hint dw-plan">{planName}</span> : null}
        <span className="grow"></span>
        <DragHandle {...handle} />
        <Menu id={`dw-${w.id}-menu`} label={`${title} options`} trigger={<IconButton icon="more" className="sm quiet dw-more" label={`${title} options`} />}>
          <p className="fh">Size</p>
          {SIZES.map(([n, l]) => <Check key={n} id={`dw-${w.id}-w${n}`} checked={w.w === n} onSelect={() => size({ w: n })}>{l}</Check>)}
          <Check id={`dw-${w.id}-tall`} checked={w.tall} onSelect={() => size({ tall: !w.tall })}>Tall</Check>
          <Sep />
          <Item data-act="earlier" disabled={at === 0} onSelect={() => move(at - 1)}><Ico n="arrow-up" />Move earlier</Item>
          <Item data-act="later" disabled={at === last} onSelect={() => move(at + 1)}><Ico n="arrow-down" />Move later</Item>
          <Item data-act="settings" onSelect={settings}><Ico n="pencil" />Settings…</Item>
          <Item data-act="remove" onSelect={remove}><Ico n="x" />Remove</Item>
        </Menu>
      </header>
      <div className="dw-body"><WidgetBody w={w} team={team} planName={planName} fix={settings} /></div>
    </section>
  </li>;
}
