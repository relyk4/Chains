// Team dashboards (#410, #486): a grid of chart widgets per team, the charts the page already draws (velocity,
// a plan's sprint burndown, cumulative flow or progress; DashWidgets.tsx). The team's pins (server/dashboard.ts) are
// its default; each person rearranges, resizes, adds, removes and configures widgets for themselves, kept on the
// server per person (state/dashboard.ts). The team's PM or an admin can make their layout the team's default. Behind a sign-in.
import { arrayMove } from '@dnd-kit/sortable';
import { useEffect, useState } from 'react';
import { pl } from '../model/core';
import { api } from '../state/api';
import { cachedLayout, fetchLayout, flushLayouts, fromPins, MAX_WIDGETS, reconcile, saveLayout, type Kind, type Pin, type Widget, type Width } from '../state/dashboard';
import { useStore } from '../state/hooks';
import { setView, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { DragHandle, SortableList, useSortableItem } from '../ui/dnd';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Sep } from '../ui/menus';
import { Empty, ErrorRetry, RowMenu, Skeleton, Toolbar } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { AddWidget, WidgetSettings } from './DashDialogs';
import { KIND, SPRINTY, titleOf, WidgetBody } from './DashWidgets';
import { ToolPage } from './ToolPage';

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
function useBoard(tid: number | null, me: number) {
  const [got, setGot] = useState<{ team: number; b: Board | null; err: string } | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    if (tid === null) return;
    let live = true;
    api<Board>('GET', '/api/dashboard?team=' + tid).then(b => { if (live) setGot({ team: tid, b, err: '' }) }, (e: Error) => {
      if (!live) return;
      setGot({ team: tid, b: null, err: e.message });
      // Your own layout still shows, so the page doesn't say it.
      if (cachedLayout(me, tid).w) toast('Couldn\'t load the dashboard: ' + e.message);
    });
    return () => { live = false };
  }, [tid, me, tries]);
  const mine = got?.team === tid ? got : null;
  // A reply for a team no longer shown is dropped: the one shown wouldn't be asked for again.
  return { b: mine?.b ?? null, err: mine?.err ?? '', setB: (b: Board) => setGot(g => g && g.team !== b.team_id ? g : { team: b.team_id, b, err: '' }), retry: () => { setGot(null); setTries(n => n + 1) } };
}

interface Mine { key: string; w: Widget[] | null; ready: boolean; err: string }
/** The same widgets with the same settings, both as the server or this browser's copy gave them. */
const same = (a: readonly Widget[] | null, b: readonly Widget[] | null) => JSON.stringify(a) === JSON.stringify(b);
type Dlg = { add: true } | { set: string } | null;

export function Dashboard() {
  const p = people.use(), [team, setTeam] = useState<number | null>(null), tid = team ?? p?.me.team_id ?? (p?.me.role === 'admin' ? p.teams[0]?.id : null) ?? null, me = p?.me.id ?? 0;
  const { b, err, setB, retry } = useBoard(tid, me), key = `${me}.${tid ?? ''}`;
  // This person's own layout, null while they use the team's: this browser's copy first, then the server's. Nothing can
  // be changed until the server's is here (ready): a change saves the whole layout, over one this page never saw.
  const [mine, setMine] = useState<Mine | null>(null), [tries, setTries] = useState(0);
  if (tid !== null && mine?.key !== key) setMine({ key, w: cachedLayout(me, tid).w, ready: false, err: '' });
  useEffect(() => {
    if (tid === null || !me) return;
    let live = true;
    fetchLayout(tid).then(w => { if (live) setMine({ key: `${me}.${tid}`, w: reconcile(me, tid, w), ready: true, err: '' }) },
      (e: Error) => { if (live) setMine({ key: `${me}.${tid}`, w: cachedLayout(me, tid).w, ready: false, err: e.message }) });
    return () => { live = false; void flushLayouts() };
  }, [me, tid, tries]);
  const lay = mine?.key === key ? mine : null, own = lay?.w ?? null, ready = !!lay?.ready, layErr = lay?.err ?? '';
  // The team's default stands in only once it's known that there is no layout of one's own.
  const widgets = own ?? (b && ready ? fromPins(b.pins) : null);
  const again = () => {
    if (err) retry();
    if (tid !== null && !ready) { setMine({ key, w: cachedLayout(me, tid).w, ready: false, err: '' }); setTries(n => n + 1) }
  };
  const [dlg, setDlg] = useState<Dlg>(null);
  const plans = useStore(s => s.plans), arch = useStore(s => s.archList), calOn = moduleOn(p, 'calendar');
  const planName = (id: string | null) => plans.find(x => x.id === id)?.name ?? arch.find(x => x.id === id)?.name ?? null;

  const put = (w: Widget[] | null) => { if (tid === null || !ready) return; saveLayout(me, tid, w); setMine({ key, w, ready, err: '' }) };
  const change = (f: (l: Widget[]) => Widget[]) => { if (widgets) put(f(widgets)) };
  const edit = (id: string, x: Partial<Widget>) => change(l => l.map(w => w.id === id ? { ...w, ...x } : w));
  const remove = (w: Widget) => {
    if (!widgets || tid === null) return;
    const was = own, after = widgets.slice(widgets.indexOf(w) + 1).map(x => x.id), rest = widgets.filter(x => x !== w), name = titleOf(w);
    put(rest);
    const left = cachedLayout(me, tid).w;
    toast(`Removed ${name}.`, { label: 'Undo', run: () => {
      // Only this widget goes back: what changed since stays, and so does a layout picked in place of this one.
      const now = cachedLayout(me, tid).w;
      if (now && same(now, left)) put(was === null ? null : widgets);
      else if (!now || now.length >= MAX_WIDGETS || now.some(x => x.id === w.id)) toast(`${name} can't go back: ${!now ? 'the dashboard shows the team\'s layout now' : now.length >= MAX_WIDGETS ? 'the dashboard is full' : 'it is there already'}.`);
      else {
        // Before whichever of those that followed it is still there.
        const at = now.findIndex(x => after.includes(x.id)), i = at < 0 ? now.length : at;
        put([...now.slice(0, i), w, ...now.slice(i)]);
      }
    } });
  };
  const reset = () => {
    const was = own;
    put(null);
    toast('Back to the team\'s layout.', { label: 'Undo', run: () => {
      if (tid !== null && cachedLayout(me, tid).w) toast('The dashboard has changed since, so your earlier layout can\'t come back.'); else put(was);
    } });
  };
  const share = () => {
    if (!b || !widgets) return;
    // A widget of a plan that's gone or hidden from this person would make the server refuse the whole list.
    const ok = widgets.filter(w => w.kind === 'velocity' || planName(w.plan) !== null), skip = widgets.length - ok.length;
    const was = b.pins, set = (pins: readonly Widget[], say: string, undo?: (made: Board) => void) => api<Board>('PUT', '/api/dashboard?team=' + b.team_id, { pins })
      .then(n => {
        if (store.get().v.tool !== 'dashboard') return;
        setB(n);
        toast(say, undo && { label: 'Undo', run: () => undo(n) });
      }, (e: Error) => toast('Couldn\'t change the team\'s default: ' + e.message));
    void set(ok, `The team's default is now this dashboard, with its sizes and settings${skip ? `, less ${pl(skip, 'widget')} whose plan you can't open` : ''}.`,
      made => void api<Board>('GET', '/api/dashboard?team=' + b.team_id).then(n => {
        if (same(n.pins, made.pins)) void set(was, 'The team\'s default is back as it was.');
        else toast('The team\'s default has changed since, so this can\'t be undone.');
      }, (e: Error) => toast('Couldn\'t change the team\'s default: ' + e.message)));
  };

  const full = (widgets?.length ?? 0) >= MAX_WIDGETS, off: Partial<Record<Kind, string>> = {};
  for (const k of SPRINTY) if (!calOn) off[k] = 'Needs the Calendar, which is turned off.';
  if (widgets?.some(w => w.kind === 'velocity')) off.velocity = 'Already on your dashboard.';
  const teams = (p?.teams ?? []).filter(t => p?.me.role === 'admin' || t.id === p?.me.team_id);
  const editing = dlg && 'set' in dlg ? widgets?.find(w => w.id === dlg.set) ?? null : null;
  const addBtn = <Tip tip={full && `A dashboard holds ${MAX_WIDGETS} widgets`} wrap={full}><button type="button" className="btn pri" id="db-add" disabled={!widgets || !ready || full} onClick={() => setDlg({ add: true })}><Ico n="plus" /><span className="bl">Add widget</span></button></Tip>;

  return <ToolPage id="dash" className="dash" icon="chart" title="Dashboard" bodyClass="dash-page">
      <Toolbar label="Dashboard">
        {teams.length > 1 ? <label className="kn-f"><span>Team</span><Select id="db-team" aria-label="Team" value={String(tid ?? '')} onChange={v => setTeam(+v)}
          options={teams.map(t => ({ v: String(t.id), l: t.name }))} /></label> : <span className="dash-team">{b?.team}</span>}
        {own ? <span className="hint" id="db-own">Your layout</span> : null}
        <span className="grow"></span>
        {addBtn}
        <RowMenu id="db-menu" triggerId="db-more" size="md" label="Dashboard options" disabled={!widgets || !ready}>
          <Item id="db-reset" disabled={!own} onSelect={reset}><Ico n="reset" />Reset to the team's layout</Item>
          {b?.can_edit ? <Item id="db-share" onSelect={share}><Ico n="users" />Make this the team's default</Item> : null}
        </RowMenu>
      </Toolbar>
      {tid === null ? <Empty id="db-noteam" icon="chart">You are not on a team yet, so there is no dashboard to show.</Empty>
        : !widgets && (err || layErr) ? <ErrorRetry id="db-err" retryId="db-retry" onRetry={again}>{`Couldn't load the dashboard: ${err || layErr}`}</ErrorRetry>
        : !widgets ? <ul className="dash-grid" aria-busy="true">{[1, 2, 3].map(i => <li key={i} className="dw"><div className="dw-card"><Skeleton size="fill" label="Loading the dashboard" /></div></li>)}</ul>
        : !widgets.length ? <Empty id="db-none" icon="chart" title="Your dashboard is empty" framed action={addBtn}>Add a widget to follow a plan's progress, flow or burndown, or the team's velocity.</Empty>
        : <>{layErr ? <ErrorRetry id="db-err" retryId="db-retry" onRetry={again}>{`Couldn't load your dashboard layout, so this browser's copy shows. It can be changed once yours has loaded: ${layErr}`}</ErrorRetry> : null}
        <SortableList axis="grid" ids={widgets.map(w => w.id)} onMove={(id, to) => change(l => arrayMove(l, l.findIndex(w => w.id === id), to))}
          name={id => { const w = widgets.find(x => x.id === id); return w ? titleOf(w) : '' }}
          overlay={id => { const w = widgets.find(x => x.id === id); return w ? <div className="drag-card"><Ico n={KIND[w.kind].icon} />{titleOf(w)}</div> : null }}>
          <ul className="dash-grid" id="db-pins">{widgets.map((w, i) => <WidgetCard key={w.id} w={w} at={i} same={widgets.some(x => x !== w && titleOf(x) === titleOf(w))} last={widgets.length - 1} move={to => change(l => arrayMove(l, i, to))} team={tid} planName={planName(w.plan)} ready={ready}
            size={x => edit(w.id, x)} settings={() => setDlg({ set: w.id })} remove={() => remove(w)} />)}</ul>
        </SortableList></>}
    {dlg && 'add' in dlg ? <AddWidget off={off} onClose={() => setDlg(null)} onAdd={w => { change(l => [...l, w]); setDlg(null) }} /> : null}
    {editing ? <WidgetSettings key={editing.id} w={editing} onClose={() => setDlg(null)} onSave={w => { change(l => l.map(x => x.id === w.id ? w : x)); setDlg(null) }} /> : null}
  </ToolPage>;
}

const SIZES: readonly [Width, string][] = [[1, 'Narrow: one column'], [2, 'Wide: two columns'], [3, 'Full width']];

/** One widget: its header (grip, title, menu) and its chart. The grip and menu stay quiet until hover or focus. */
function WidgetCard({ w, at, same, last, move, team, planName, ready, size, settings, remove }: {
  w: Widget; at: number; same: boolean; last: number; move: (to: number) => void; team: number; planName: string | null; ready: boolean; size: (x: Partial<Widget>) => void; settings: () => void; remove: () => void;
}) {
  const title = titleOf(w), { setNode, style, dragging, handle } = useSortableItem(w.id, `Move ${title}`), h = `dw-${w.id}-h`;
  return <li ref={setNode} style={style} className={`dw w${w.w}${w.tall ? ' tall' : ''}${dragging ? ' drag-gap' : ''}`} data-kind={w.kind} data-id={w.id}>
    {/* Each widget is its own landmark: two of one title are told apart by their plan's name. */}
    <section className="dw-card" aria-labelledby={same && w.plan && planName ? `${h} ${h}p` : h}>
      <header className="dw-hd">
        <h3 className="dw-h" id={h}>{title}</h3>
        {w.plan && planName ? <span className="hint dw-plan" id={`${h}p`}>{planName}</span> : null}
        <span className="grow"></span>
        {ready ? <><DragHandle {...handle} />
        <RowMenu id={`dw-${w.id}-menu`} className="dw-more" label={`${title} options`}>
          <p className="fh">Size</p>
          {SIZES.map(([n, l]) => <Check key={n} id={`dw-${w.id}-w${n}`} checked={w.w === n} onSelect={() => size({ w: n })}>{l}</Check>)}
          <Check id={`dw-${w.id}-tall`} checked={w.tall} onSelect={() => size({ tall: !w.tall })}>Tall</Check>
          <Sep />
          <Item data-act="earlier" disabled={at === 0} onSelect={() => move(at - 1)}><Ico n="arrow-up" />Move earlier</Item>
          <Item data-act="later" disabled={at === last} onSelect={() => move(at + 1)}><Ico n="arrow-down" />Move later</Item>
          <Item data-act="settings" onSelect={settings}><Ico n="pencil" />Settings…</Item>
          <Item data-act="remove" onSelect={remove}><Ico n="x" />Remove</Item>
        </RowMenu></> : null}
      </header>
      <div className="dw-body"><WidgetBody w={w} team={team} planName={planName} fix={ready ? settings : undefined} /></div>
    </section>
  </li>;
}
