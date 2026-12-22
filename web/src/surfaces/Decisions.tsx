// The Decision log (#330): the open plan's decisions in the main area instead of the plan (view state `decisions`),
// while its module is on, in the logs' shared layout (logparts.tsx, #355). Every change goes through state/decisions.ts.
import { useState } from 'react';
import { DST, LOG_MAX, replacedVia } from '../model/core';
import type { Computed, Decision, DecStatus, Plan } from '../model/types';
import { addDecision, archiveDecision, deleteDecision, linkDecision, setDecStatus, supersede, typeDecision } from '../state/decisions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { setView } from '../state/store';
import { Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { DecChip, decName } from './decparts';
import { DateIn, LinkedItems } from './edparts';
import { LogDetails, LogEmpty, LogHint, LogList, LogOwner, LogPage, LogSection, LogText } from './logparts';

const STS = Object.keys(DST) as DecStatus[];
const longDate = (iso: string) => iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
const ADD = { label: 'New decision', run: () => addDecision() };

export function Decisions() {
  // A viewer (#375) adds nothing.
  const add = useCanEdit() ? ADD : null;
  const { S, C } = usePlan(), selDec = useStore(s => s.v.selDec), [q, setQ] = useState(''), [only, setOnly] = useState<DecStatus | ''>(''), [arch, setArch] = useState(false);
  const all = S.decisions ?? [], d = all.find(x => x.id === selDec), nArch = all.filter(x => x.archived).length;
  const ql = q.trim().toLowerCase(), list = all.filter(x => (arch || !x.archived) && (!only || x.status === only)
    && (!ql || [x.title, x.by, x.decision, x.why, x.options, DST[x.status]].join('\n').toLowerCase().includes(ql)));
  return <LogPage icon="scale" pre="dec" id="decs" title="Decision log" n={all.length - nArch} noun="decisions" add={add} sel={!!d} q={q} setQ={setQ}
    empty={all.length ? null : <LogEmpty pre="dec" icon="scale" title="No decisions yet" say="Record what was decided, by whom and why, and link it to the plan items it concerns." add={add} />}
    filters={<Segmented className="log-seg" id="dec-fs" aria-label="Status" attr="data-st" value={only || 'all'} onPick={v => setOnly(v === 'all' ? '' : v)}
      choices={[{ v: 'all' as const, label: 'All' }, ...STS.map(s => ({ v: s, label: DST[s] }))]} />}
    archived={{ n: nArch, on: arch, set: setArch }}
    list={<LogList pre="dec" data="data-dec" sel={selDec} pick={id => setView({ selDec: id })} none={nArch === all.length ? 'Every decision is archived.' : 'No decisions match.'}
      rows={list.map(x => ({ id: x.id, name: decName(x), tone: x.status, archived: !!x.archived,
        meta: <><DecChip st={x.status} />{x.date ? <span>{longDate(x.date)}</span> : null}{x.by ? <span>{x.by}</span> : null}</> }))} />}
    pane={d ? <Details key={d.id} S={S} C={C} d={d} /> : <LogEmpty pre="dec" id="dec-nosel" icon="scale" title="No decision selected" say="Select a decision, or add a new one." add={add} />} />;
}

function Details({ S, C, d }: { S: Plan; C: Computed; d: Decision }) {
  const all = S.decisions ?? [], loop = replacedVia(all, d.id);
  const others = all.filter(x => x.id === d.supersededBy || (x.id !== d.id && !x.archived && !loop.has(x.id))), by = all.find(x => x.id === d.supersededBy), replaces = all.filter(x => x.supersededBy === d.id);
  const goDec = (id: string) => setView({ selDec: id });
  return <LogDetails pre="dec" name={decName(d)} noun="decision" tone={d.status} archived={!!d.archived} back={() => setView({ selDec: null })}
    archive={on => archiveDecision(d.id, on)} del={() => deleteDecision(d.id)}
    main={<LogSection title="The decision">
      <LogText label="Title" id="dec-title" max={LOG_MAX.title} data={{ 'data-df': 'title' }} value={d.title} onType={v => typeDecision(d.id, 'title', v)} placeholder="Use the vendor's data feed" hint="What was decided, in a few words." />
      <LogText label="Decision" area id="dec-text" max={LOG_MAX.decision} data={{ 'data-df': 'decision' }} value={d.decision} onType={v => typeDecision(d.id, 'decision', v)} placeholder="What was agreed, in full" />
      <LogText label="Why" area id="dec-why" max={LOG_MAX.why} data={{ 'data-df': 'why' }} value={d.why} onType={v => typeDecision(d.id, 'why', v)} placeholder="The reasons behind it" hint="What tipped it: the facts, costs or constraints." />
      <LogText label="Options considered" area id="dec-opts" max={LOG_MAX.options} data={{ 'data-df': 'options' }} value={d.options} onType={v => typeDecision(d.id, 'options', v)} placeholder="What else was on the table, and why not" />
    </LogSection>}
    side={<>
      <LogSection title="Where it stands">
        <div className="field" id="dec-st-l">Status
          <Segmented className="log-seg" aria-labelledby="dec-st-l" id="dec-st" attr="data-st" value={d.status} onPick={st => setDecStatus(d.id, st)} choices={STS.map(s => ({ v: s, label: DST[s] }))} /></div>
        <LogHint id="dec-st-hint">Proposed until it's agreed; Superseded once another decision replaces it.</LogHint>
        {d.status === 'superseded' ? <label className="field">Replaced by<Select id="dec-by-sel" value={d.supersededBy ?? ''} onChange={v => supersede(d.id, v)}
          options={[{ v: '', l: 'Not named' }, ...others.map(x => ({ v: x.id, l: decName(x) }))]} /></label> : null}
        {by ? <p className="hint" id="dec-repl"><button className="lnk inl" data-dec-go={by.id} onClick={() => goDec(by.id)}>Open the decision that replaced it</button></p> : null}
        {replaces.length ? <p className="hint" id="dec-repls">{'Replaces '}{replaces.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<button className="lnk inl" data-dec-go={x.id} onClick={() => goDec(x.id)}>{decName(x)}</button></span>)}</p> : null}
      </LogSection>
      <LogSection title="Who and when">
        <div className="two">
          <div className="log-fld">
            <DateIn label="Date" id="dec-date" data-df="date" aria-describedby="dec-date-hint" value={d.date} set={(S, v) => { const x = S.decisions?.find(y => y.id === d.id); if (x) x.date = v }} />
            <LogHint id="dec-date-hint">When it was made.</LogHint>
          </div>
          <LogOwner label="Decided by" id="dec-by" max={LOG_MAX.by} data={{ 'data-df': 'by' }} value={d.by} onType={v => typeDecision(d.id, 'by', v)} placeholder="A person or a group" hint="Who made the call." />
        </div>
      </LogSection>
      <LogSection title="What it concerns"><LinkedItems C={C} ids={d.items} pre="dec" link={(x, on) => linkDecision(d.id, x, on)} /></LogSection>
    </>} />;
}
