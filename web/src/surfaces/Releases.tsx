// The Releases view (views.js renderRelv): the list of releases, or one release's page (v.relPage).
import type { MouseEvent } from 'react';
import { dn, fd, RST } from '../model/core';
import type { Computed, RelStat } from '../model/types';
import { addRel, openRel } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { go } from '../state/items';
import { relShow } from '../state/releases';
import { setView, store } from '../state/store';
import { LateFlag } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Flags, StatusCell } from './Grid';
import { FeatDot, ItemChip, RelSay } from './edparts';
import { MdText } from './LinkText';
import { tl } from './Timeline';
import { ReleaseForecast } from './ReleaseForecast';

const RelFlag = ({ x }: { x: RelStat }) => <LateFlag od={x.od} rk={x.rk} tips={{ rk: 'Work due after the release date' }} />;
const when = (x: RelStat) => `${x.r.target || 'No target set'}${x.due != null ? ` · due ${fd(x.due)}` : ''}`;
const pctOf = (x: RelStat) => x.ts.length ? Math.round(x.done / x.ts.length * 100) : 0;

function List({ C }: { C: Computed }) {
  const un = C.order.filter(t => !C.relOf[t.id]).length, edit = useCanEdit();
  return <>
    <div className="rh"><h2>Releases <span className="muted">{C.rel.length}</span></h2>{edit ? <button className="btn" data-act="add-rel"><Ico n="plus" />Add release</button> : null}</div>
    {C.rel.length ? <>
      <div className="rl">{C.rel.map(x => {
        const pct = pctOf(x);
        return <button key={x.r.id} className="rr" data-rel={x.r.id}>
          <span className="rn"><b>{x.r.name || 'Untitled release'}</b><span>{when(x)}</span><RelFlag x={x} /></span>
          <span data-tip={`${pct}% of tasks done`} className="pg" role="img" aria-label={`${pct}% of tasks done`}><i style={{ width: pct + '%' }}></i></span>
          <span className="rf"><b>{x.done}</b>{` of ${x.ts.length} done`}</span>
          <span className="rf">{x.land ? <>Lands after step <b>{x.land}</b></> : 'No tasks yet'}</span>
          <span className={'rf' + (x.blk ? ' red' : '')}><b>{x.blk}</b> blocked</span>
          <span className="rf"><b>{x.up.length}</b> needed from outside{x.xt.length ? <>, <b>{x.xt.length}</b> external</> : null}</span>
          <span className={'chip st ' + x.r.status}>{RST[x.r.status]}</span>
        </button>;
      })}</div>
      <p className="muted">{`${un ? `${un} ${un === 1 ? 'task is' : 'tasks are'} not in any release.` : 'Every task is in a release.'} Click a release to open its page.`}</p>
    </> : <p className="muted">No releases yet. Add one, then assign features or tasks to it from their editor.</p>}
  </>;
}

function Page({ C, x }: { C: Computed; x: RelStat }) {
  const r = x.r, pct = pctOf(x);
  const k = (v: string | number, l: string, c?: string) => <div className={'kpi' + (c ? ' ' + c : '')}><b>{v}</b><span>{l}</span></div>;
  const chips = (ids: string[], none: string) => <div className="ilist">{ids.length ? ids.map(d => <ItemChip key={d} C={C} d={d} all />) : <p className="muted">{none}</p>}</div>;
  return <div className="relp"><button className="btn quiet" data-act="rel-back"><Ico n="chev-left" />All releases</button>
    <div className="relp-h"><h2>{r.name || 'Untitled release'}</h2><span className={'chip st ' + r.status}>{RST[r.status]}</span><RelFlag x={x} /><span className="grow"></span><span className="relp-a"><button className="btn" data-act="rel-map" disabled={!x.ts.length}><Ico n="map" />Show on map</button><button className="btn pri" data-act="rel-edit"><Ico n="pencil" />Edit release</button></span></div>
    <p className="muted">{when(x)}</p>
    <div className="kpis relp-k">{k(`${x.done}/${x.ts.length}`, 'tasks done')}{k(pct + '%', 'complete')}{x.land ? k('Step ' + x.land, 'last task lands') : null}{k(x.blk, 'blocked or held up', x.blk ? 'bad' : '')}{k(x.up.length, 'needed from outside')}{x.xt.length ? k(x.xt.length, 'external, not delivered') : null}</div>
    <div data-tip={`${pct}% of tasks done`} className="pg" role="img" aria-label={`${pct}% of tasks done`}><i style={{ width: pct + '%' }}></i></div><RelSay C={C} x={x} />
    <ReleaseForecast C={C} x={x} />
    <h3>Tasks <span>{x.ts.length}</span></h3>
    {x.ts.length ? <div className="relp-tw"><table className="relp-t"><thead><tr><th>Code</th><th>Task</th><th>Owner</th><th>Status</th><th>Step</th><th>Due</th><th>Flags</th></tr></thead><tbody>
      {x.ts.map(t => <tr key={t.id}><td className="gcd">{C.lbl[t.id]}</td><td><button data-tip={t.name} className="lnk" data-go={t.id}>{t.name}</button></td><td>{t.owner}</td><td><StatusCell C={C} it={t} /></td><td>{C.step[t.id]}</td><td>{t.due ? fd(dn(t.due)!) : ''}</td><td><Flags C={C} it={t} /></td></tr>)}
    </tbody></table></div> : <p className="muted">No tasks yet. Assign a feature or task to this release from its editor.</p>}
    <div className="relp-g"><section><h3>Features <span>{x.feats.length}</span></h3><div className="ilist">{x.feats.length ? x.feats.map(d => <ItemChip key={d} C={C} d={d} pre={<FeatDot C={C} f={C.map[d]!} />} />) : <p className="muted">Assign a feature from its editor.</p>}</div></section>
      <section><h3>Needed from outside <span>{x.up.length}</span></h3>{chips(x.up, 'This release depends only on its own work.')}{x.xt.length ? <><h3>Waiting on external teams <span>{x.xt.length}</span></h3>{chips(x.xt, '')}</> : null}</section>
      <section><h3>Notes</h3>{r.notes.trim() ? <div className="relp-nt"><MdText text={r.notes} /></div> : <p className="muted">No notes. Add scope or release criteria with Edit release.</p>}</section></div>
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
