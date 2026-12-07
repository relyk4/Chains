// Risks & issues (#328): the open plan's RAID log in the main area instead of the plan (view state `raid`), while its
// module is on. A table with filters on the left, the entry picked (v.selRaid) in a details panel beside it; under 900px
// wide the panel replaces the table, with Back. Every change goes through state/raid.ts.
import { useMemo, useState } from 'react';
import { today } from '../../../shared/dates';
import { dn, fd, LEVEL, RAIDS, RAIDT, ROAM, raidLate } from '../model/core';
import type { Computed, Level, Raid as Entry, RaidStatus, RaidType, Roam } from '../model/types';
import { usePlan, useStore } from '../state/hooks';
import { addRaid, deleteRaid, linkRaid, setRaid, typeRaid, type RaidText } from '../state/raid';
import { beginEdit, setView } from '../state/store';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Arm, DateIn, LinkedItems } from './edparts';
import { AppBarStart } from './Main';
import { RaidChip, raidName } from './raidparts';
import { SearchBox } from './Search';

const TYPES = Object.keys(RAIDT) as RaidType[], STS = Object.keys(RAIDS) as RaidStatus[], LVS = Object.keys(LEVEL) as Level[];
const LV_OPTS = [{ v: '', l: 'Not set' }, ...LVS.map(v => ({ v, l: LEVEL[v] }))];
interface Filt { type: RaidType | ''; status: RaidStatus | ''; owner: string; late: boolean }

export function Raid() {
  const { S, C } = usePlan(), sel = useStore(s => s.v.selRaid), [f, setF] = useState<Filt>({ type: '', status: 'open', owner: '', late: false });
  const all = useMemo(() => S.raid ?? [], [S.raid]), r = all.find(x => x.id === sel), day = today();
  const owners = useMemo(() => [...new Set(all.map(x => x.owner.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all]);
  const list = all.filter(x => (!f.type || x.type === f.type) && (!f.status || x.status === f.status) && (!f.owner || x.owner.trim() === f.owner) && (!f.late || raidLate(x, day)));
  const put = (p: Partial<Filt>) => setF({ ...f, ...p });
  return <main className={'main raids' + (r ? ' has-sel' : '')} id="raids">
    <header className="appbar">
      <AppBarStart />
      <h2 className="dec-h" id="raid-h">Risks &amp; issues</h2><span className="dec-pn muted">{S.title}</span>
      <span className="grow"></span>
      <SearchBox />
      <button className="btn pri" id="raid-add" onClick={() => addRaid()}><Ico n="plus" /><span className="bl">New entry</span></button>
    </header>
    <div className="raid-body">
      <section className="raid-list" aria-labelledby="raid-h">
        <div className="raid-filt" id="raid-filt">
          <Select id="raid-ft" aria-label="Type" value={f.type} onChange={v => put({ type: v as Filt['type'] })} options={[{ v: '', l: 'All types' }, ...TYPES.map(t => ({ v: t, l: RAIDT[t] }))]} />
          <Select id="raid-fs" aria-label="Status" value={f.status} onChange={v => put({ status: v as Filt['status'] })} options={[{ v: '', l: 'Any status' }, ...STS.map(s => ({ v: s, l: RAIDS[s] }))]} />
          <Select id="raid-fo" aria-label="Owner" value={f.owner} onChange={v => put({ owner: v })} options={[{ v: '', l: 'Anyone' }, ...owners.map(o => ({ v: o, l: o }))]} />
          <CheckRow cls="ckf" id="raid-fod" checked={f.late} onChange={v => put({ late: v })} inner="Overdue only" />
        </div>
        {list.length ? <Table list={list} sel={sel} day={day} /> : <p className="dec-none" id="raid-none">{all.length ? 'No entries match these filters.' : 'No risks or issues yet. Log the risks, assumptions, issues and dependencies that could hold the plan up, and link them to the items they concern.'}</p>}
      </section>
      {r ? <Details key={r.id} C={C} r={r} /> : <section className="raid-pane dec-empty"><p className="dec-none">{all.length ? 'Pick an entry to see it here.' : 'New entry starts one.'}</p></section>}
    </div>
  </main>;
}

function Table({ list, sel, day }: { list: Entry[]; sel: string | null; day: string }) {
  const T = dn(day)!;
  return <div className="raid-scroll"><table className="raid-t" id="raid-t">
    <thead><tr><th scope="col" className="raid-opt">Type</th><th scope="col">Title</th><th scope="col" className="raid-opt">Owner</th><th scope="col">Due</th><th scope="col" className="raid-opt">Impact</th><th scope="col">Status</th></tr></thead>
    <tbody>{list.map(x => {
      const late = raidLate(x, day), d = dn(x.due);
      return <tr key={x.id} className={x.id === sel ? 'on' : undefined} data-raid={x.id} onClick={() => setView({ selRaid: x.id })}>
        <td className="raid-ty raid-opt">{RAIDT[x.type]}</td>
        <td className="raid-tt"><button className="lnk" aria-current={x.id === sel ? 'true' : undefined} onClick={e => { e.stopPropagation(); setView({ selRaid: x.id }) }}>{raidName(x)}</button></td>
        <td className="raid-opt">{x.owner}</td>
        <td>{d === null ? null : late ? <i className="chip late bad" data-od="">{`${fd(d)}, ${T - d}d over`}</i> : fd(d)}</td>
        <td className="raid-opt">{x.impact ? LEVEL[x.impact] : ''}</td>
        <td><RaidChip r={x} /></td>
      </tr>;
    })}</tbody>
  </table></div>;
}

function Text({ r, f, label, area, ...rest }: { r: Entry; f: RaidText; label: string; area?: boolean; id: string; placeholder?: string }) {
  const p = { value: r[f], onFocus: beginEdit, 'data-rf': f, ...rest };
  return <label className="field">{label}{area
    ? <textarea {...p} onChange={e => typeRaid(r.id, f, e.target.value)} />
    : <input {...p} autoComplete="off" onChange={e => typeRaid(r.id, f, e.target.value)} />}</label>;
}

function Details({ C, r }: { C: Computed; r: Entry }) {
  const risk = r.type === 'risk';
  return <section className="raid-pane dec-pane" id="raid-pane" aria-label={raidName(r)}>
    <div className="dec-ph">
      <IconButton icon="chev-left" className="sm dec-back" id="raid-back" label="Back to the list" onClick={() => setView({ selRaid: null })} />
      <span className="grow"></span>
      <Arm key={r.id} className="btn sm danger" id="raid-del" icon="trash" tip="Delete this entry" label="Delete" armed="Click again to delete" onFire={() => deleteRaid(r.id)} />
    </div>
    <Text r={r} f="title" label="Title" id="raid-title" placeholder="What could hold the plan up, in a few words" />
    <div className="field" id="raid-type-l">Type
      <Segmented aria-labelledby="raid-type-l" id="raid-type" attr="data-rt" value={r.type} onPick={t => setRaid(r.id, x => { x.type = t })} choices={TYPES.map(t => ({ v: t, label: RAIDT[t] }))} /></div>
    <div className="two">
      <Text r={r} f="owner" label="Owner" id="raid-owner" placeholder="Who looks after it" />
      <DateIn label="Due" id="raid-due" data-rf="due" value={r.due} set={(S, v) => { const x = S.raid?.find(y => y.id === r.id); if (x) x.due = v }} />
    </div>
    <div className="two">
      <label className="field">Impact<Select id="raid-impact" value={r.impact} onChange={v => setRaid(r.id, x => { x.impact = v as Level | '' })} options={LV_OPTS} /></label>
      {risk ? <label className="field">Likelihood<Select id="raid-like" value={r.likelihood} onChange={v => setRaid(r.id, x => { x.likelihood = v as Level | '' })} options={LV_OPTS} /></label> : null}
    </div>
    <div className="field" id="raid-st-l">Status
      <Segmented aria-labelledby="raid-st-l" id="raid-st" attr="data-st" value={r.status} onPick={st => setRaid(r.id, x => { x.status = st })} choices={STS.map(s => ({ v: s, label: RAIDS[s] }))} /></div>
    {risk ? <label className="field">ROAM<Select id="raid-roam" value={r.roam ?? ''} onChange={v => setRaid(r.id, x => { if (v) x.roam = v as Roam; else delete x.roam })}
      options={[{ v: '', l: 'Open: not yet answered' }, ...(Object.keys(ROAM) as Roam[]).map(v => ({ v, l: ROAM[v] }))]} /></label> : null}
    <Text r={r} f="notes" label="Notes" area id="raid-notes" placeholder="What it is, what's being done about it, what would close it" />
    <LinkedItems C={C} ids={r.items} pre="raid" link={(x, on) => linkRaid(r.id, x, on)} />
  </section>;
}
