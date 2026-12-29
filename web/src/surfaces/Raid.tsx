// Risks & issues (#328): the open plan's RAID log, a tab of the plan drawn in place of its views (view state `raid`, #1066), while its
// module is on, in the logs' shared layout (logparts.tsx, #355). Every change goes through state/raid.ts.
import { useMemo, useState } from 'react';
import { today } from '../../../shared/dates';
import { dn, fd, LEVEL, LOG_MAX, RAIDS, RAIDT, ROAM, raidLate } from '../model/core';
import type { Computed, Level, Raid as Entry, RaidStatus, RaidType, Roam } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { addRaid, archiveRaid, deleteRaid, editRaid, linkRaid, setRaid, typeRaid } from '../state/raid';
import { setView } from '../state/store';
import { CheckRow, Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { DateIn, LinkedItems } from './edparts';
import { LogDetails, LogEmpty, LogHint, LogList, LogOwner, LogPage, LogSection, LogText } from './logparts';
import { RaidChip, RaidTypeChip, raidName } from './raidparts';

const TYPES = Object.keys(RAIDT) as RaidType[], STS = Object.keys(RAIDS) as RaidStatus[], LVS = Object.keys(LEVEL) as Level[];
const LV_OPTS = [{ v: '', l: 'Not set' }, ...LVS.map(v => ({ v, l: LEVEL[v] }))];
const ADD = { label: 'New risk or issue', run: () => addRaid() };
interface Filt { type: RaidType | ''; status: RaidStatus | ''; owner: string; late: boolean }

export function Raid() {
  // A viewer (#375) adds nothing.
  const add = useCanEdit() ? ADD : null;
  const { S, C } = usePlan(), sel = useStore(s => s.v.selRaid), [f0, setF] = useState<Filt>({ type: '', status: 'open', owner: '', late: false }), [q, setQ] = useState(''), [arch, setArch] = useState(false);
  const all = useMemo(() => S.raid ?? [], [S.raid]), r = all.find(x => x.id === sel), day = today(), T = dn(day)!, nArch = all.filter(x => x.archived).length;
  const owners = useMemo(() => [...new Set(all.map(x => x.owner.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all]);
  // An owner who no longer has an entry isn't in the list: Anyone, not an empty box and an empty log (#831).
  const f = owners.includes(f0.owner) ? f0 : { ...f0, owner: '' };
  const ql = q.trim().toLowerCase();
  const list = all.filter(x => (arch || !x.archived) && (!f.type || x.type === f.type) && (!f.status || x.status === f.status) && (!f.owner || x.owner.trim() === f.owner)
    && (!f.late || raidLate(x, day)) && (!ql || [x.title, x.owner, x.notes, RAIDT[x.type]].join('\n').toLowerCase().includes(ql)));
  const put = (p: Partial<Filt>) => setF({ ...f, ...p });
  return <LogPage icon="alert" pre="raid" id="raids" tab="raid" title="Risks & issues" n={all.filter(x => !x.archived && x.status === 'open').length} word="open" noun="entries" add={add} sel={r?.id ?? null} q={q} setQ={setQ}
    empty={all.length ? null : <LogEmpty pre="raid" icon="alert" title="No risks or issues yet" say="Log the risks, assumptions, issues and dependencies that could hold the plan up, and link them to the items they concern." add={add} />}
    filters={<>
      <Select id="raid-ft" aria-label="Type" value={f.type} onChange={v => put({ type: v as Filt['type'] })} options={[{ v: '', l: 'All types' }, ...TYPES.map(t => ({ v: t, l: RAIDT[t] }))]} />
      <Select id="raid-fs" aria-label="Status" value={f.status} onChange={v => put({ status: v as Filt['status'] })} options={[{ v: '', l: 'Any status' }, ...STS.map(s => ({ v: s, l: RAIDS[s] }))]} />
      <Select id="raid-fo" aria-label="Owner" value={f.owner} onChange={v => put({ owner: v })} options={[{ v: '', l: 'Anyone' }, ...owners.map(o => ({ v: o, l: o }))]} />
      <CheckRow cls="ckf" id="raid-fod" checked={f.late} onChange={v => put({ late: v })} inner="Overdue only" />
    </>}
    archived={{ n: nArch, on: arch, set: setArch }}
    list={<LogList pre="raid" data="data-raid" sel={sel} pick={id => setView({ selRaid: id })} none={nArch === all.length ? 'Every entry is archived.' : 'No entries match these filters.'}
      rows={list.map(x => {
        const d = dn(x.due);
        return { id: x.id, name: raidName(x), tone: x.type, archived: !!x.archived, meta: <>
          <RaidTypeChip t={x.type} /><RaidChip r={x} />
          {d === null ? null : raidLate(x, day) ? <i className="chip late bad" data-od="">{`${fd(d)}, ${T - d}d over`}</i> : <span>{`Due ${fd(d)}`}</span>}
          {x.owner ? <span>{x.owner}</span> : null}{x.impact ? <span>{`${LEVEL[x.impact]} impact`}</span> : null}
        </> };
      })} />}
    pane={r ? <Details key={r.id} C={C} r={r} /> : <LogEmpty pre="raid" id="raid-nosel" icon="alert" title="No entry selected" say="Select an entry, or add a new one." add={add} />} />;
}

function Details({ C, r }: { C: Computed; r: Entry }) {
  const risk = r.type === 'risk';
  return <LogDetails pre="raid" name={raidName(r)} noun="entry" archived={!!r.archived} back={() => setView({ selRaid: null })}
    archive={on => archiveRaid(r.id, on)} del={() => deleteRaid(r.id)}
    main={<LogSection title="The entry">
      <div className="field" id="raid-type-l">Type
        <Segmented className="log-seg" aria-labelledby="raid-type-l" id="raid-type" attr="data-rt" value={r.type} onPick={t => setRaid(r.id, x => { x.type = t })} choices={TYPES.map(t => ({ v: t, label: RAIDT[t] }))} /></div>
      <LogHint id="raid-type-hint">A risk might happen; an issue already has. Assumptions and dependencies are what the plan counts on.</LogHint>
      <LogText label="Title" id="raid-title" max={LOG_MAX.title} data={{ 'data-rf': 'title' }} value={r.title} onType={v => typeRaid(r.id, 'title', v)} placeholder="The vendor feed arrives late" hint="What could hold the plan up, in a few words." />
      <LogText label="Notes" area id="raid-notes" max={LOG_MAX.notes} data={{ 'data-rf': 'notes' }} value={r.notes} onType={v => typeRaid(r.id, 'notes', v)} placeholder="What it is, what's being done about it, what would close it" />
    </LogSection>}
    side={<>
      <LogSection title="Where it stands">
        <div className="field" id="raid-st-l">Status
          <Segmented className="log-seg" aria-labelledby="raid-st-l" id="raid-st" attr="data-st" value={r.status} onPick={st => setRaid(r.id, x => { x.status = st })} choices={STS.map(s => ({ v: s, label: RAIDS[s] }))} /></div>
        {risk ? <div className="log-fld"><label className="field">ROAM<Select id="raid-roam" aria-describedby="raid-roam-hint" value={r.roam ?? ''} onChange={v => setRaid(r.id, x => { if (v) x.roam = v as Roam; else delete x.roam })}
          options={[{ v: '', l: 'Open: not yet answered' }, ...(Object.keys(ROAM) as Roam[]).map(v => ({ v, l: ROAM[v] }))]} /></label>
          <LogHint id="raid-roam-hint">How the risk is being handled.</LogHint></div> : null}
      </LogSection>
      <LogSection title="Owner and due date">
        <div className="two">
          <LogOwner label="Owner" id="raid-owner" max={LOG_MAX.owner} data={{ 'data-rf': 'owner' }} value={r.owner} onType={v => typeRaid(r.id, 'owner', v)} placeholder="Unassigned" hint="Who looks after it." />
          <div className="log-fld">
            <DateIn label="Due" id="raid-due" data-rf="due" aria-describedby="raid-due-hint" value={r.due} set={(S, v) => editRaid(S, r.id, x => { x.due = v })} />
            <LogHint id="raid-due-hint">When it should be dealt with.</LogHint>
          </div>
        </div>
      </LogSection>
      <LogSection title={risk ? 'Impact and likelihood' : 'Impact'}>
        <div className="two">
          <label className="field">Impact<Select id="raid-impact" value={r.impact} onChange={v => setRaid(r.id, x => { x.impact = v as Level | '' })} options={LV_OPTS} /></label>
          {risk ? <label className="field">Likelihood<Select id="raid-like" value={r.likelihood} onChange={v => setRaid(r.id, x => { x.likelihood = v as Level | '' })} options={LV_OPTS} /></label> : null}
        </div>
      </LogSection>
      <LogSection title="What it concerns"><LinkedItems C={C} ids={r.items} pre="raid" link={(x, on) => linkRaid(r.id, x, on)} /></LogSection>
    </>} />;
}
