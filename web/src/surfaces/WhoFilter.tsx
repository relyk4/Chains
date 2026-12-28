// The filter's people part (#333): My work, owners and teams. In the toolbar's Filter menu and in the Grid's Default
// view, which share the status filter (decision 101). And its Sprint part (#552), in the toolbar's menu only.
import { sprintNames } from '../model/board';
import { ownKey, planOwners } from '../model/compute';
import { labKey, planLabels } from '../model/labels';
import { stOf } from '../model/statuses';
import { QueryFilter } from './QueryFilter';
import type { Computed, Flt, Plan } from '../model/types';
import { useStore } from '../state/hooks';
import { calNames } from '../state/planCal';
import { setFlt } from '../state/store';
import { people } from '../state/team';
import { CheckRow } from '../ui/controls';
import { Select } from '../ui/fields';

const tog = (a: readonly number[] | undefined, x: number, on: boolean) => { const s = new Set(a); if (on) s.add(x); else s.delete(x); return [...s] };
/** The filter without the parts that are off, so a saved filter stays small. */
const put = (f: Flt) => setFlt({ hide: f.hide, compact: f.compact, ...f.stuck ? { stuck: true } : {}, ...f.owner ? { owner: true } : {}, ...f.owners?.length ? { owners: f.owners } : {}, ...f.teams?.length ? { teams: f.teams } : {}, ...f.mine !== undefined ? { mine: f.mine } : {}, ...f.labels?.length ? { labels: f.labels } : {}, ...f.sts?.length ? { sts: f.sts } : {}, ...f.q?.trim() ? { q: f.q } : {}, ...f.sprints?.length ? { sprints: f.sprints } : {} });
/** The plan's status ids still in it (#389): a status removed since drops out of the filter. */
const liveSts = (S: Plan, ids: readonly string[] | undefined) => (ids ?? []).filter(id => S.statuses?.some(s => s.id === id));

export function WhoFilter({ C, flt }: { C: Computed; flt: Flt }) {
  const S = useStore(s => s.plan.S), who = useStore(s => s.who), teams = people.use()?.teams;
  // Owners as the filter matches them (ownKey), each shown as first written; saved ones gone from the plan stay, at 0,
  // so they can be unticked.
  const oc = new Map<string, number>();
  C.order.forEach(t => { const k = ownKey(t.owner); oc.set(k, (oc.get(k) || 0) + 1) });
  const owners = planOwners(C, flt.owners);
  const picked = new Set((flt.owners ?? []).map(ownKey)), has = (o: string) => picked.has(ownKey(o));
  const untick = (o: string) => (flt.owners ?? []).filter(x => ownKey(x) !== ownKey(o));
  const mine = typeof flt.mine === 'string' ? flt.mine : '', mineOpts = mine && !owners.some(o => ownKey(o) === ownKey(mine)) ? [...owners, mine] : owners;
  const tc = new Map<number, number>(); if (who) for (const p of who.people) if (p.team_id !== null) tc.set(p.team_id, (tc.get(p.team_id) || 0) + 1);
  const ts = (teams ?? []).filter(t => tc.has(t.id));
  // Labels on tasks, as the filter matches them; saved ones gone from the plan stay, at 0, as owners do.
  const lc = new Map(planLabels(C.order).map(x => [labKey(x.l), x])), lp = new Set((flt.labels ?? []).map(labKey));
  for (const l of flt.labels ?? []) if (l && !lc.has(labKey(l))) lc.set(labKey(l), { l, n: 0 });
  const labs = [...lc.values()].sort((a, b) => a.l.localeCompare(b.l)), noLab = C.order.filter(t => !t.labels?.length).length;
  const unLab = (l: string) => (flt.labels ?? []).filter(x => labKey(x) !== labKey(l));
  return <>
    <QueryFilter id="flt-q" value={flt.q ?? ''} onChange={q => put({ ...flt, q })} />
    <p className="fh">My work</p>
    {who
      ? <CheckRow cls="fo" data-fw="mine" checked={flt.mine === true} onChange={on => put({ ...flt, mine: on ? true : undefined })} inner={<span className="fl1">{`Only ${who.me.name}'s work`}</span>} />
      : <label className="field fw-pick">Only the work of<Select id="flt-mine" value={mineOpts.find(o => ownKey(o) === ownKey(mine)) ?? ''} onChange={v => put({ ...flt, mine: v || undefined })}
        options={[{ v: '', l: 'Everyone' }, ...mineOpts.map(o => ({ v: o, l: o }))]} /></label>}
    <p className="fn">My work also shows what that work waits on: the items linked before it.</p>
    {owners.length ? <><p className="fh">Owner</p>
      {[...owners, ''].map(o => <CheckRow key={o || '-'} cls="fo" data-fo={o} checked={has(o)} onChange={on => put({ ...flt, owners: on ? [...untick(o), o] : untick(o) })}
        inner={<><span className="fl1">{o || 'No owner'}</span><span className="fc">{oc.get(ownKey(o)) || 0}</span></>} />)}</> : null}
    {ts.length ? <><p className="fh">Team</p>
      {ts.map(t => <CheckRow key={t.id} cls="fo" data-ft={t.id} checked={!!flt.teams?.includes(t.id)} onChange={on => put({ ...flt, teams: tog(flt.teams, t.id, on) })} inner={<span className="fl1">{t.name}</span>} />)}</> : null}
    {/* A plan's own statuses (#389), only when it has them: the state list above covers the four defaults. */}
    {S.statuses ? <><p className="fh">Status</p>
      {S.statuses.map(s => <CheckRow key={s.id} cls="fo" data-fst={s.id} checked={!!flt.sts?.includes(s.id)} onChange={on => put({ ...flt, sts: on ? [...liveSts(S, flt.sts), s.id] : liveSts(S, flt.sts).filter(x => x !== s.id) })}
        inner={<><span className={'dot ' + s.cat}></span><span className="fl1">{s.name}</span><span className="fc">{C.order.filter(t => stOf(S.statuses!, t).id === s.id).length}</span></>} />)}</> : null}
    {labs.length ? <><p className="fh">Label</p>
      {[...labs, { l: '', n: noLab }].map(x => <CheckRow key={x.l || '-'} cls="fo" data-flb={x.l} checked={lp.has(labKey(x.l))} onChange={on => put({ ...flt, labels: on ? [...unLab(x.l), x.l] : unLab(x.l) })}
        inner={<><span className="fl1">{x.l || 'No label'}</span><span className="fc">{x.n}</span></>} />)}</> : null}
  </>;
}

/** The Sprint part (#552), only while the plan has sprints: the plan team's Calendar sprints in date order, then names
 * only tasks carry, then No sprint; saved ones gone from the plan stay, at 0, as labels do. The Grid has its own
 * Sprint filter, so it isn't in the Grid's Default view. */
export function SprintFilter({ C, flt }: { C: Computed; flt: Flt }) {
  const cal = calNames.use(), on = flt.sprints ?? [], names = sprintNames(C, cal?.sprints ?? null);
  for (const s of on) if (s && !names.includes(s)) names.push(s);
  if (!names.length) return null;
  const n = new Map<string, number>(); C.order.forEach(t => { const s = t.sprint || ''; n.set(s, (n.get(s) || 0) + 1) });
  const set = (sprints: string[]) => put({ ...flt, sprints });
  // Quick picks from the Calendar: the sprint running today, and the one after it.
  const now = cal?.now, next = now ? cal.upcoming[cal.upcoming.indexOf(now) + 1] : undefined;
  return <>
    <p className="fh">Sprint</p>
    {[...names, ''].map(s => <CheckRow key={s || '-'} cls="fo" data-fsp={s} checked={on.includes(s)} onChange={v => set(v ? [...on.filter(x => x !== s), s] : on.filter(x => x !== s))}
      inner={<><span className="fl1">{s ? cal?.titles[s] ?? s : 'No sprint'}</span><span className="fc">{n.get(s) || 0}</span></>} />)}
    <div className="fq" role="group" aria-label="Sprint quick picks">
      {now ? <><button className="btn sm" data-fsq="now" onClick={() => set([now])}>Current sprint</button>
        <button className="btn sm" data-fsq="next" onClick={() => set(next ? [now, next] : [now])}>Current + next</button></> : null}
      <button className="btn sm" data-fsq="clear" disabled={!on.length} onClick={() => set([])}>Clear</button>
    </div>
    <p className="fn">A task counts in a sprint by its own Sprint, not its feature&apos;s. On the map, links to hidden work end in a ghost of it, and work linked through hidden tasks gets a dashed via line.</p>
  </>;
}
