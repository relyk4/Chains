// The Decision log (#330): the open plan's decisions in the main area instead of the plan (view state `decisions`),
// while its module is on. A searchable list on the left, the decision picked (v.selDec) in a details panel beside it;
// under 900px wide the panel replaces the list, with Back. Every change goes through state/decisions.ts.
import { useMemo, useState } from 'react';
import { DST } from '../model/core';
import type { Computed, Decision, DecStatus, Item, Plan } from '../model/types';
import { addDecision, deleteDecision, linkDecision, setDecStatus, supersede, typeDecision, type DecText } from '../state/decisions';
import { usePlan, useStore } from '../state/hooks';
import { beginEdit, setView } from '../state/store';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { DecChip, decName } from './decparts';
import { Arm, DateIn, ItemChip } from './edparts';
import { AppBarStart } from './Main';
import { SearchBox } from './Search';

const STS = Object.keys(DST) as DecStatus[];
const longDate = (iso: string) => iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';

export function Decisions() {
  const { S, C } = usePlan(), selDec = useStore(s => s.v.selDec), [q, setQ] = useState(''), [only, setOnly] = useState<DecStatus | 'all'>('all');
  const all = S.decisions ?? [], d = all.find(x => x.id === selDec);
  const ql = q.trim().toLowerCase(), list = all.filter(x => (only === 'all' || x.status === only)
    && (!ql || [x.title, x.by, x.decision, x.why, x.options, DST[x.status]].join('\n').toLowerCase().includes(ql)));
  return <main className={'main decs' + (d ? ' has-sel' : '')} id="decs">
    <header className="appbar">
      <AppBarStart />
      <h2 className="dec-h" id="dec-h">Decision log</h2><span className="dec-pn muted">{S.title}</span>
      <span className="grow"></span>
      <SearchBox />
      <button className="btn pri" id="dec-add" onClick={() => addDecision()}><Ico n="plus" /><span className="bl">New decision</span></button>
    </header>
    <div className="dec-body">
      <section className="dec-list" aria-labelledby="dec-h">
        <span className="srch"><Ico n="search" /><input id="dec-q" type="search" aria-label="Search decisions" placeholder="Search decisions" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span>
        <Segmented className="dec-only" aria-label="Show" attr="data-dst" value={only} onPick={setOnly} choices={[{ v: 'all', label: 'All' }, ...STS.map(s => ({ v: s, label: DST[s] }))]} />
        {list.length ? <ul className="dec-ul" id="dec-ul">{list.map(x => <li key={x.id}>
          <button className={'dec-row' + (x.id === selDec ? ' on' : '')} data-dec={x.id} aria-current={x.id === selDec ? 'true' : undefined} onClick={() => setView({ selDec: x.id })}>
            <span className="dec-rt">{decName(x)}</span>
            <span className="dec-rm"><DecChip st={x.status} />{x.date ? <span>{longDate(x.date)}</span> : null}{x.by ? <span>{x.by}</span> : null}</span>
          </button></li>)}</ul>
          : <p className="dec-none" id="dec-none">{all.length ? 'No decisions match.' : 'No decisions yet. Record what was decided, by whom and why, and link it to the items it concerns.'}</p>}
      </section>
      {d ? <Details key={d.id} S={S} C={C} d={d} /> : <section className="dec-pane dec-empty"><p className="dec-none">{all.length ? 'Pick a decision to see it here.' : 'New decision starts one.'}</p></section>}
    </div>
  </main>;
}

function Text({ d, f, label, area, ...rest }: { d: Decision; f: DecText; label: string; area?: boolean; id: string; placeholder?: string }) {
  const p = { value: d[f], onFocus: beginEdit, 'data-df': f, ...rest };
  return <label className="field">{label}{area
    ? <textarea {...p} onChange={e => typeDecision(d.id, f, e.target.value)} />
    : <input {...p} autoComplete="off" onChange={e => typeDecision(d.id, f, e.target.value)} />}</label>;
}

function Details({ S, C, d }: { S: Plan; C: Computed; d: Decision }) {
  const all = S.decisions ?? [], others = all.filter(x => x.id !== d.id), by = all.find(x => x.id === d.supersededBy), replaces = all.filter(x => x.supersededBy === d.id);
  const goDec = (id: string) => setView({ selDec: id });
  return <section className="dec-pane" id="dec-pane" aria-label={decName(d)}>
    <div className="dec-ph">
      <IconButton icon="chev-left" className="sm dec-back" id="dec-back" label="Back to the list" onClick={() => setView({ selDec: null })} />
      <span className="grow"></span>
      <Arm key={d.id} className="btn sm danger" id="dec-del" icon="trash" tip="Delete this decision" label="Delete" armed="Click again to delete" onFire={() => deleteDecision(d.id)} />
    </div>
    <Text d={d} f="title" label="Title" id="dec-title" placeholder="What was decided, in a few words" />
    <div className="two">
      <DateIn label="Date" id="dec-date" data-df="date" value={d.date} set={(S, v) => { const x = S.decisions?.find(y => y.id === d.id); if (x) x.date = v }} />
      <Text d={d} f="by" label="Decided by" id="dec-by" placeholder="A person or a group" />
    </div>
    <div className="field" id="dec-st-l">Status
      <Segmented aria-labelledby="dec-st-l" id="dec-st" attr="data-st" value={d.status} onPick={st => setDecStatus(d.id, st)} choices={STS.map(s => ({ v: s, label: DST[s] }))} /></div>
    {d.status === 'superseded' ? <label className="field">Replaced by<Select id="dec-by-sel" value={d.supersededBy ?? ''} onChange={v => supersede(d.id, v)}
      options={[{ v: '', l: 'Not named' }, ...others.map(x => ({ v: x.id, l: decName(x) }))]} /></label> : null}
    {by ? <p className="hint" id="dec-repl"><button className="lnk inl" data-dec-go={by.id} onClick={() => goDec(by.id)}>Open the decision that replaced it</button></p> : null}
    {replaces.length ? <p className="hint" id="dec-repls">{'Replaces '}{replaces.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<button className="lnk inl" data-dec-go={x.id} onClick={() => goDec(x.id)}>{decName(x)}</button></span>)}</p> : null}
    <Text d={d} f="decision" label="Decision" area id="dec-text" placeholder="What was decided" />
    <Text d={d} f="why" label="Why" area id="dec-why" placeholder="The reasons behind it" />
    <Text d={d} f="options" label="Options considered" area id="dec-opts" placeholder="What else was on the table, and why not" />
    <Linked C={C} d={d} />
  </section>;
}

/** The items the decision concerns, each opening in the plan, then a search to link more. */
function Linked({ C, d }: { C: Computed; d: Decision }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), on = new Set(d.items), items = d.items.filter(x => C.map[x]);
  return <div className="field dec-links" id="dec-links">{`Linked items (${items.length})`}
    {items.length ? <div className="ilist">{items.map(x => <ItemChip key={x} C={C} d={x} all meta={<IconButton icon="x" className="sm" data-unlink={x} label={`Unlink ${C.lbl[x]} ${C.map[x]!.name}`} onClick={() => linkDecision(d.id, x, false)} />} />)}</div> : null}
    <div className="btns"><button className="btn sm" id="dec-link" aria-expanded={open} onClick={() => setOpen(!open)}><Ico n="link" />{open ? 'Done linking' : 'Link items'}</button></div>
    {open ? <div className="pickw"><span className="srch"><Ico n="search" /><input id="dec-iq" type="search" aria-label="Find an item to link" placeholder="Search the plan's items" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span>
      <div className="pick"><Pick C={C} q={q} on={on} id={d.id} /></div></div> : null}
  </div>;
}
function Pick({ C, q, on, id }: { C: Computed; q: string; on: Set<string>; id: string }) {
  const ql = q.trim().toLowerCase(), order = useOutline(C);
  const list = order.filter(t => !ql || `${C.lbl[t.id]} ${t.name}`.toLowerCase().includes(ql)).slice(0, 200);
  if (!list.length) return <p className="empty">Nothing matches.</p>;
  return <>{list.map(t => <CheckRow key={t.id} cls="pk" data-dlink={t.id} checked={on.has(t.id)} onChange={v => linkDecision(id, t.id, v)}
    inner={<><span className="cd">{C.lbl[t.id]}</span><span className="nm">{t.name}</span></>} />)}</>;
}
/** Every item in outline order: milestones, externals, then the tree. */
function useOutline(C: Computed): Item[] {
  return useMemo(() => { const out: Item[] = [...C.mss, ...C.exts], seen = new Set(out.map(i => i.id)); const walk = (p: string) => (C.kids[p] || []).forEach(n => { if (!seen.has(n.id)) { seen.add(n.id); out.push(n) } walk(n.id) }); walk('root'); return out }, [C]);
}
