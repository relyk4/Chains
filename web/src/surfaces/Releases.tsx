// The Releases view (views.js renderRelv): the list of releases, or one release's page (v.relPage).
import type { MouseEvent } from 'react';
import { dn, fd, pl, RST } from '../model/core';
import type { Computed, RelStat } from '../model/types';
import { addRel, openRel } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { go } from '../state/items';
import { relShow } from '../state/releases';
import { setView, store } from '../state/store';
import { LateFlag } from '../ui/controls';
import { Meter } from '../ui/parts';
import { Ico } from '../ui/Icon';
import { Flags, StatusCell } from './Grid';
import { FeatDot, ItemChip, RelSay } from './edparts';
import { MdText } from './LinkText';
import { tl } from './Timeline';
import { FeatDue, ReleaseForecast } from './ReleaseForecast';

const RelFlag = ({ x }: { x: RelStat }) => <LateFlag od={x.od} rk={x.rk} tips={{ rk: 'Work due after the release date' }} />;
const when = (x: RelStat) => `${x.r.target || 'No target text'}${x.due != null ? ` · due ${fd(x.due)}` : ''}`;
const pctOf = (x: RelStat) => x.ts.length ? Math.round(x.done / x.ts.length * 100) : 0;
/** A release's status as a chip on the shared tones: planned neutral, in progress, released done. */
const TONE: Record<string, string> = { planned: '', active: ' doing', released: ' ok' };
const RelStatus = ({ s }: { s: string }) => <span className={'chip st ' + s + TONE[s]}>{RST[s]}</span>;

function List({ C }: { C: Computed }) {
  const un = C.order.filter(t => !C.relOf[t.id]).length, edit = useCanEdit();
  return <>
    <div className="rh"><h2>Releases <span className="muted">{C.rel.length}</span></h2>{edit ? <button className="btn" data-act="add-rel"><Ico n="plus" />Add release</button> : null}</div>
    {C.rel.length ? <>
      <div className="rl">
        <div className="rl-hd" aria-hidden="true"><span>Release</span><span>Progress</span><span className="num">Done</span><span className="num">Lands after step</span><span className="num">Blocked</span><span className="num">From outside</span><span className="num">Due</span></div>
        {C.rel.map(x => <button key={x.r.id} className="rr" data-rel={x.r.id}>
          <span className="rn"><span className="rn-t"><b data-tip={x.r.name || 'Untitled release'} data-tipcut="">{x.r.name || 'Untitled release'}</b><RelStatus s={x.r.status} /><RelFlag x={x} /></span><span>{x.r.target || 'No target text'}</span></span>
          <Meter className="rr-m" tone="ok" value={x.done} max={x.ts.length} label={`${pctOf(x)}% of tasks done`} data-tip={`${pctOf(x)}% of tasks done`} />
          <span className="rf num"><b>{x.done}</b>{` of ${x.ts.length}`}<span className="vh"> done</span></span>
          <span className="rf num">{x.land ? <><span className="vh">Lands after step </span><b>{x.land}</b></> : 'No tasks'}</span>
          <span className={'rf num' + (x.blk ? ' red' : '')}><b>{x.blk}</b><span className="vh"> blocked</span></span>
          <span className="rf num"><b>{x.up.length}</b><span className="vh"> needed from outside</span>{x.xt.length ? <span className="rf-s">{pl(x.xt.length, 'external item')}</span> : null}</span>
          <span className="rf num">{x.due != null ? <><span className="vh">Due </span>{fd(x.due)}</> : <span className="vh">No due date</span>}</span>
        </button>)}
      </div>
      <p className="muted">{`${un ? `${un} ${un === 1 ? 'task is' : 'tasks are'} not in any release.` : 'Every task is in a release.'} Click a release to open its page.`}</p>
    </> : <p className="muted">No releases yet. Add one, then assign features or tasks to it from their editor.</p>}
  </>;
}

function Page({ C, x }: { C: Computed; x: RelStat }) {
  const edit = useCanEdit();
  const r = x.r, pct = pctOf(x);
  const k = (v: string | number, l: string, c?: string) => <div className={'kpi' + (c ? ' ' + c : '')}><b>{v}</b><span>{l}</span></div>;
  const chips = (ids: string[], none: string) => <div className="ilist">{ids.length ? ids.map(d => <ItemChip key={d} C={C} d={d} all />) : <p className="muted">{none}</p>}</div>;
  return <div className="relp"><button className="btn quiet" data-act="rel-back"><Ico n="chev-left" />All releases</button>
    <div className="relp-h"><h2>{r.name || 'Untitled release'}</h2><RelStatus s={r.status} /><RelFlag x={x} /><span className="grow"></span><span className="relp-a"><button className="btn" data-act="rel-map" disabled={!x.ts.length}><Ico n="map" />Show on map</button>{edit ? <button className="btn pri" data-act="rel-edit"><Ico n="pencil" />Edit release</button> : null}</span></div>
    <p className="muted">{when(x)}</p>
    <div className="kpis relp-k">{k(`${x.done}/${x.ts.length}`, 'tasks done')}{k(pct + '%', 'complete')}{x.land ? k('Step ' + x.land, 'last task lands') : null}{k(x.blk, 'blocked or held up', x.blk ? 'bad' : '')}{k(x.up.length, 'needed from outside')}{x.xt.length ? k(x.xt.length, x.xt.length === 1 ? 'external item not delivered' : 'external items not delivered') : null}</div>
    <Meter className="relp-m" tone="ok" value={x.done} max={x.ts.length} label={`${pct}% of tasks done`} data-tip={`${pct}% of tasks done`} /><RelSay C={C} x={x} />
    <ReleaseForecast C={C} x={x} />
    <h3>Tasks <span>{x.ts.length}</span></h3>
    {x.ts.length ? <div className="relp-tw"><table className="relp-t"><thead><tr><th>Code</th><th>Task</th><th>Owner</th><th>Status</th><th>Step</th><th>Due</th><th>Flags</th></tr></thead><tbody>
      {x.ts.map(t => <tr key={t.id}><td className="gcd">{C.lbl[t.id]}</td><td><button data-tip={t.name} className="lnk" data-go={t.id}>{t.name}</button></td><td>{t.owner}</td><td><StatusCell C={C} it={t} /></td><td>{C.step[t.id]}</td><td>{t.due ? fd(dn(t.due)!) : ''}</td><td><Flags C={C} it={t} /></td></tr>)}
    </tbody></table></div> : <p className="muted">No tasks yet. Assign a feature or task to this release from its editor.</p>}
    <div className="relp-g"><section><h3>Features <span>{x.feats.length}</span></h3><div className="ilist">{x.feats.length ? x.feats.map(d => <ItemChip key={d} C={C} d={d} pre={<FeatDot C={C} f={C.map[d]!} />} meta={<FeatDue C={C} x={x} d={d} />} />) : <p className="muted">Assign a feature from its editor.</p>}</div></section>
      <section><h3>Needed from outside <span>{x.up.length}</span></h3>{chips(x.up, 'This release depends only on its own work.')}{x.xt.length ? <><h3>External items <span>{x.xt.length}</span></h3>{chips(x.xt, '')}</> : null}</section>
      <section><h3>Notes</h3>{r.notes.trim() ? <div className="relp-nt"><MdText text={r.notes} /></div> : <p className="muted">No notes.{edit ? ' Add scope or release criteria with Edit release.' : null}</p>}</section></div>
  </div>;
}

function onClick(e: MouseEvent) {
  const b = (e.target as HTMLElement).closest('button'), a = b?.dataset.act, v = store.get().v;
  if (e.defaultPrevented) return;
  if (b?.dataset.go) { go(b.dataset.go); return }
  if (b?.dataset.rel) { openRel(b.dataset.rel); return }
  if (a === 'add-rel') { addRel(); return }
  if (a === 'rel-back') { openRel(null); return }
  if (a === 'rel-edit') { setView({ selRel: v.relPage, sel: null }); setTimeout(() => (document.getElementById('f-name'))?.focus()); return }
  if (a === 'rel-map') { const id = v.relPage!; tl.reset = true; relShow(id); setView({ view: 'map', selRel: id, sel: null }); return }
  if (v.sel || v.selRel || v.calOpen) setView({ sel: null, selRel: null, calOpen: false });
}

export function Releases() {
  const { C } = usePlan(), on = useStore(s => s.v.view) === 'rel', relPage = useStore(s => s.v.relPage), x = relPage ? C.rel.find(x => x.r.id === relPage) : undefined;
  return <div id="relv" className="relv" hidden={!on} role="tabpanel" aria-labelledby="tab-rel" onClick={onClick}>
    {on ? x ? <Page C={C} x={x} /> : <List C={C} /> : null}
  </div>;
}
