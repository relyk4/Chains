// The Portfolio page (#379): the objectives, features and releases of the plans you pick, on one timeline, each with
// its rollup progress and late flags, and an objective's or feature's own Start and Due (#557) with its late flag. Read
// only: a row opens its item (or release) in its plan, where its dates are edited. The pick is a per-browser saved set;
// the server leaves out any plan you can't view (#375).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { MON, today } from '../../../shared/dates';
import { dn, fd, fdPair, norm, pl } from '../model/core';
import { pfMonths, portfolio, type PfOwn, type PfPlan, type PfRow, type Portfolio as PfData } from '../model/portfolio';
import { openRel } from '../state/actions';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { go } from '../state/items';
import { planDupNote } from '../state/planNames';
import { K, LS } from '../state/prefs';
import { leaveSettings } from '../state/route';
import { flush, openPlan, setView, store, toast } from '../state/store';
import { CheckRow, LateFlag } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { ErrorRetry, Meter, Skeleton, Empty } from '../ui/parts';
import { PageHeader } from './ToolPage';

function showPortfolio() {
  setView({ portfolio: true, tool: null, calendar: false, poker: false, retro: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}

/** The sidebar's Portfolio button. */
export function PortfolioButton({ on }: { on: boolean }) {
  return <Tip tip="Several plans on one timeline" side="right">
    <button className={'rli rail-cal' + (on ? ' on' : '')} id="pf-btn" aria-current={on ? 'page' : undefined} onClick={() => { if (leaveSettings()) showPortfolio() }}>
      <Ico n="gantt" /><span className="rln">Portfolio</span></button></Tip>;
}

function loadPick(): string[] | null {
  try { const v: unknown = JSON.parse(LS.get(K.portfolio) ?? 'null'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null } catch { return null }
}

/** Open a row in its plan, leaving the Portfolio. */
function openRow(plan: string, r: PfRow) {
  const show = () => { if (r.kind === 'rel') openRel(r.id); else go(r.id) };
  if (store.get().cur?.id === plan) { setView({ portfolio: false }); show(); return }
  void openPlan(plan).then(ok => { if (ok) show() });
}

interface Got { key: string; P: PfData | null; err: string }

export function Portfolio() {
  const plans = useStore(s => s.plans), [pick, setPick] = useState(loadPick), dup = useMemo(() => planDupNote(plans), [plans]);
  const ids = useMemo(() => (pick ?? plans.map(p => p.id)).filter(id => plans.some(p => p.id === id)), [pick, plans]), key = ids.join(',');
  // A pick with nothing left in it (every plan unticked, or the picked plans are gone) asks for nothing: an empty
  // ?plans= reads as no pick at all, which is every plan (#636).
  const none = pick !== null && !ids.length;
  const [got, setGot] = useState<Got>({ key: '', P: null, err: '' }), [tries, setTries] = useState(0);
  // The open plan's saved rev while it is in the portfolio: each save of it (or another tab's, loaded) reads again (#637).
  const rev = useStore(s => s.cur && ids.includes(s.cur.id) ? s.cur.rev : 0);
  useEffect(() => {
    if (none) return;
    let live = true;
    void (async () => {
      // The open plan's last edit is saved first, so the server's copy read here has it (#637).
      await flush(); if (!live) return;
      try {
        const r = await api<{ plans: { id: string; name: string; data: unknown }[] }>('GET', '/api/portfolio?plans=' + encodeURIComponent(key));
        if (live) setGot({ key, P: portfolio(r.plans.flatMap(p => { const S = norm(p.data); return S ? [{ id: p.id, name: p.name, S }] : [] })), err: '' });
      } catch (e) { if (live) { setGot({ key, P: null, err: (e as Error).message }); toast.err('Couldn\'t load the portfolio: ' + (e as Error).message) } }
    })();
    return () => { live = false };
  }, [key, tries, none, rev]);
  const mine = !none && got.key === key ? got : null, P = mine?.P ?? null;
  const toggle = (id: string, on: boolean) => {
    const next = on ? plans.filter(p => p.id === id || ids.includes(p.id)).map(p => p.id) : ids.filter(x => x !== id);
    setPick(next); LS.set(K.portfolio, JSON.stringify(next));
  };
  // The button goes off, or away, once every plan shows: focus moves to `next` in its place.
  const all = (next: string) => { document.querySelector<HTMLElement>(next)?.focus(); setPick(null); LS.del(K.portfolio) };
  // A pick that named plans but none came back: they were archived, deleted or are no longer shared with this person.
  const picked = <Empty className="pio-empty" id="pf-empty" icon="gantt" level={2} title="No plans picked" action={<button className="btn" onClick={() => all('#pf-pick-btn')}>Show every plan</button>}>
    {pick?.length ? 'The plans you picked are no longer available to you. Pick others with the Plans button above.' : 'Pick the plans to show with the Plans button above.'}</Empty>;
  return <main className="main pf-page" id="pf">
    <PageHeader icon="gantt" title="Portfolio" titleId="pf-h" search={false} bar={
      <Pop id="pf-pick" label="Plans in the portfolio" trigger={<button className="btn sm" id="pf-pick-btn"><Ico n="filter" />{`Plans: ${pick === null ? 'all' : ids.length}`}<Ico n="chev-down" c="cv" /></button>}>
        <div className="pf-picks">
          <button className="btn sm quiet" id="pf-all" disabled={pick === null} onClick={() => all('#pf-pick [data-pf]')}>Show every plan</button>
          {plans.map(p => <CheckRow key={p.id} cls="fo" data-pf={p.id} checked={ids.includes(p.id)} onChange={(v: boolean) => toggle(p.id, v)} inner={<span className="pf-pn">{p.name || 'Untitled plan'}{dup(p) ? <span className="muted">{dup(p)}</span> : null}</span>} />)}
        </div>
      </Pop>} />
    <div className="content pf-content">
      {none ? picked
        : mine?.err ? <ErrorRetry className="pio-empty" retryId="pf-retry" onRetry={() => setTries(tries + 1)}>{`Couldn't load the portfolio: ${mine.err}`}</ErrorRetry>
        : !P ? <Skeleton label="Loading the portfolio" />
        : !P.plans.length ? (pick === null
          ? <Empty className="pio-empty" id="pf-empty" icon="gantt" level={2} title="No plans yet">Make a plan and it shows here with its objectives, features and releases.</Empty>
          : picked)
        : <Chart plans={P.plans} lo={P.lo} hi={P.hi} />}
    </div>
  </main>;
}

function Chart({ plans, lo: lo0, hi: hi0 }: { plans: PfPlan[]; lo: number | null; hi: number | null }) {
  const t = dn(today())!, lo = Math.min(lo0 ?? t, t) - 7, hi = Math.max(hi0 ?? t, t) + 7, w = hi - lo + 1;
  const x = (n: number) => `${((n - lo) / w) * 100}%`;
  const mos = pfMonths(lo, hi), ref = useRef<HTMLDivElement>(null);
  // A long timeline is wider than the page and scrolls: when today is off its right edge, start with today in view.
  useLayoutEffect(() => {
    const box = ref.current!.parentElement!, name = ref.current!.querySelector('.pf-axis .pf-name')!, now = ref.current!.querySelector('.pf-now')!;
    const b = box.getBoundingClientRect(), n = now.getBoundingClientRect().left, l = name.getBoundingClientRect().right;
    if (n > b.right) box.scrollLeft += n - l - (b.right - l) / 4;
  }, []);
  return <div className="pf-chart" id="pf-chart" ref={ref} style={{ '--pf-n': mos.length } as CSSProperties} role="table" aria-label="Portfolio timeline">
    <div className="pf-row pf-axis" role="row"><span className="pf-name" role="columnheader">Plan and item</span>
      <span className="pf-num" role="columnheader">Done</span><span className="pf-flag" role="columnheader"><span className="vh">Status</span></span>
      <span className="pf-track" role="columnheader" aria-label="Timeline">
        {mos.map(m => <span key={m.at} className="pf-mo" style={{ left: x(m.at) }}>{m.year !== null ? <b>{m.year}</b> : null}{MON[m.month]}</span>)}
      </span></div>
    {plans.map(p => <div key={p.id} className="pf-plan" role="rowgroup" data-pf-plan={p.id}>
      <div className="pf-row pf-ph" role="row">
        <span className="pf-name" role="rowheader"><b data-tip={p.name} data-tipcut="">{p.name}</b></span>
        <span className="pf-num" role="cell"><Tip tip={`${p.done} of ${pl(p.total, 'task')} done`}><span className="pf-pct" tabIndex={0}>
          <Meter className="pf-meter" value={p.done} max={p.total} label={`${p.name}: ${p.done} of ${p.total} done`} />{`${p.pct}%`}</span></Tip></span>
        <span className="pf-flag" role="cell"><LateFlag od={p.od} ls={p.ls} rk={p.rk} /></span>
        <span className="pf-track" role="cell"><span className="pf-now" style={{ left: x(t) }} /></span>
      </div>
      {p.rows.length ? p.rows.map(r => <PfLine key={r.id} plan={p.id} r={r} x={x} now={x(t)} />)
        : <div className="pf-row" role="row"><span className="pf-name muted" role="cell">No objectives or releases yet</span></div>}
    </div>)}
  </div>;
}

/** An objective's or feature's own dates in words (#557): "Start Mar 1, Due Mar 31". */
const ownSay = (o: PfOwn) => [o.sb !== null ? 'Start ' + fd(o.sb) : '', o.due !== null ? 'Due ' + fd(o.due) : ''].filter(Boolean).join(', ');

function PfLine({ plan, r, x, now }: { plan: string; r: PfRow; x: (n: number) => string; now: string }) {
  const what = r.kind === 'rel' ? 'Release' : r.kind === 'obj' ? 'Objective' : 'Feature', o = r.own;
  const when = r.a === null || r.b === null ? '' : r.a === r.b ? fd(r.a) : fdPair(r.a, r.b).join(' – ');
  const say = `${what} ${r.name}: ${o ? ownSay(o) + ', tasks ' : ''}${when}, ${r.done} of ${pl(r.total, 'task')} done`;
  const ownTip = o ? [ownSay(o), o.flag].filter(Boolean).join('. ') : '';
  return <div className={'pf-row pf-k-' + r.kind} role="row" data-pf-row={r.id}>
    <span className="pf-name" role="rowheader">
      <button className="lnk pf-open" data-tip={`Open ${r.name} in its plan`} onClick={() => openRow(plan, r)}>{r.kind === 'rel' ? <Ico n="flag" /> : null}{r.name}</button>
      {/* Its own Due (else Start), late or at risk by them; edited in its plan, which the name opens. */}
      {o ? <Tip tip={ownTip}><span className={'chip pf-due' + (o.late ? ' late' : o.risk ? ' late rk' : '')} tabIndex={0} data-pf-due={r.id}>
        {o.due !== null ? `Due ${fd(o.due)}` : `Start ${fd(o.sb!)}`}</span></Tip> : null}
    </span>
    <span className="pf-num" role="cell"><span className="pf-prog">{`${r.done}/${r.total}`}</span></span>
    <span className="pf-flag" role="cell"><LateFlag od={r.od} ls={r.ls} rk={r.rk} /></span>
    <span className="pf-track" role="cell">
      <span className="pf-now" style={{ left: now }} />
      {o?.due != null ? <span className={'pf-dl' + (o.late ? ' bad' : '')} style={{ left: x(o.due) }} aria-hidden="true" /> : null}
      {r.a !== null && r.b !== null ? <Tip tip={say}>
        {r.kind === 'rel' ? <span className={'pf-mark' + (r.od || r.rk ? ' bad' : '')} role="img" aria-label={say} tabIndex={0} style={{ left: x(r.a) }} />
          : <span className={'pf-bar' + (r.od || r.ls ? ' bad' : r.rk ? ' rk' : '')} role="img" aria-label={say} tabIndex={0} style={{ left: x(r.a), width: `calc(${x(r.b + 1)} - ${x(r.a)})` }}>
            <i style={{ width: `${r.total ? (r.done / r.total) * 100 : 0}%` }} /></span>}
      </Tip> : <span className="vh">No dates</span>}
    </span>
  </div>;
}
