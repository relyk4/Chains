// Objectives (#331, #370): the team's objectives for a period with their business value (BV), the live fist-of-five
// confidence vote and the objective's details, used by the Objectives page (#357, ObjectivesPage.tsx); and the one-line
// summary under the PI on the Calendar's Team tab, which links there while the team sets objectives per PI. The table
// groups committed objectives above stretch ones; the PM and admins enter the actual BV in the row or edit everything
// in the details, which open with a click on the title; everyone opens its linked plan items there.
import { useEffect, useState, type KeyboardEvent } from 'react';
import { BV_MAX, BV_MIN, krPct, krProgress, MAX_KRS, type KeyResult } from '../../../shared/objectives';
import { compute } from '../model/compute';
import { norm, pl } from '../model/core';
import { outline, outlineLabel } from '../model/outline';
import { bvState, type BvState } from '../model/periods';
import type { Level } from '../../../shared/objectives';
import { db } from '../state/api';
import { useStore } from '../state/hooks';
import { go } from '../state/items';
import { addObjective, castVote, deleteObjective, editObjective, getLevel, levelSeq, piErr, piSection, setVoteOpen, showObjectives, watchObjectives, type ItemLink, type Objective, type PiSection } from '../state/objectives';
import { openPlan, setView, store, toast } from '../state/store';
import { Count, IconButton, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { FieldErr, NumberField, Select } from '../ui/fields';
import { numIn } from '../model/numText';
import { Ico } from '../ui/Icon';
import { Info } from '../ui/Info';
import { Tip } from '../ui/Tip';
import { FieldGroup, Meter } from '../ui/parts';
import { Arm } from './edparts';

const FIST = [1, 2, 3, 4, 5] as const;
/** A new objective's planned BV: the middle of the scale, for the PM to move. */
const BV_NEW = 5;
const FIST_SAY = ['No confidence', 'Low', 'Some', 'High', 'Very high'];

/** Open a linked item in its plan, leaving the Objectives page. */
function openItem(l: ItemLink) {
  if (store.get().cur?.id === l.plan) { setView({ calendar: false, pio: false }); go(l.item); return }
  void openPlan(l.plan).then(ok => { if (ok) go(l.item) });
}

/** "80%", or "–" before any actual BV is in. */
export const predPct = (s: PiSection) => (s.predictability.pct === null ? '–' : s.predictability.pct + '%');

/** Under the PI on the Team tab: while the team sets objectives per PI, one line of how they stand; at another level,
 * which one, with the way to the page. The level is asked again each time the tab shows and after a change. */
export function PiSummary({ pi, team }: { pi: number; team: number }) {
  const [level, setLevel] = useState<{ team: number; level: Level } | null>(null), seq = levelSeq.use();
  useEffect(() => {
    let live = true;
    getLevel(team).then(r => { if (live) setLevel({ team, level: r.level }) }, (e: Error) => toast.err('Couldn\'t load the team\'s objectives level: ' + e.message));
    return () => { live = false };
  }, [team, seq]);
  if (level?.team !== team) return null;
  if (level.level === 'pi') return <PiLine pi={pi} team={team} />;
  return <p className="pio-sum" id="pio-sum"><Ico n="flag" /><span id="pio-sum-t">{`Objectives per ${level.level}`}</span>
    <button className="btn sm" id="pio-go" onClick={() => showObjectives()}>Open<Ico n="chev-right" /></button></p>;
}

function PiLine({ pi, team }: { pi: number; team: number }) {
  const sec = piSection.use(), err = piErr.use(), period = `pi:${pi}`;
  useEffect(() => watchObjectives(team, period), [team, period]);
  const s = sec?.team_id === team && sec.period === period ? sec : null, v = s?.vote;
  const line = !s || !v ? err ? `Couldn't load the objectives: ${err}` : 'Loading objectives…' : s.objectives.length
    ? `${pl(s.objectives.length, 'objective')} · Predictability ${predPct(s)} · ${v.count ? `Confidence ${v.average} from ${pl(v.count, 'vote')}` : 'No confidence votes yet'}`
    : 'No objectives for this PI yet';
  return <p className="pio-sum" id="pio-sum"><Ico n="flag" /><span id="pio-sum-t">{line}</span>
    <button className="btn sm" id="pio-go" onClick={() => showObjectives({ team, period })}>Open objectives<Ico n="chev-right" /></button></p>;
}

const STATE: Record<BvState, { l: string; cls: string; tip: string }> = {
  open: { l: 'Open', cls: '', tip: 'No actual business value yet' },
  met: { l: 'Met', cls: ' ok', tip: 'Actual business value at or above planned' },
  part: { l: 'Partly met', cls: ' late', tip: 'Some of the planned business value delivered' },
  missed: { l: 'Missed', cls: ' bad', tip: 'No business value delivered' },
};

/** The objectives, committed first and stretch under them, each group with its count and planned BV. */
export function ObjectiveList({ s, onOpen }: { s: PiSection; onOpen: (id: number) => void }) {
  const groups = [{ k: 'committed', l: 'Committed', tip: 'counts toward predictability', list: s.objectives.filter(o => !o.stretch) },
    { k: 'stretch', l: 'Stretch', tip: 'adds to actual BV only', list: s.objectives.filter(o => o.stretch) }].filter(g => g.list.length);
  return <div className="pio-scroll"><table className="pio-t" id="pio-list" aria-label="Objectives">
    <colgroup><col /><col className="pio-cbv" /><col className="pio-cbv" /><col className="pio-cst" /><col className="pio-cit" /></colgroup>
    <thead><tr><th scope="col">Objective</th><th scope="col" className="num" data-tip="Planned business value">Planned BV</th><th scope="col" className="num" data-tip="Actual business value">Actual BV</th><th scope="col">Status</th><th scope="col" className="num pio-it">Items</th></tr></thead>
    {groups.map(g => <tbody key={g.k} data-group={g.k}>
      <tr className="pio-grp"><th scope="rowgroup" colSpan={5}><span className="pio-gl">{g.l}</span><Count n={g.list.length} label={pl(g.list.length, 'objective')} />
        <span className="muted">{`${g.list.reduce((n, o) => n + o.planned_bv, 0)} BV planned · ${g.tip}`}</span></th></tr>
      {g.list.map(o => <ObjectiveRow key={o.id} o={o} edit={s.can_edit} onOpen={onOpen} />)}
    </tbody>)}
  </table></div>;
}

/** An objective's key results in its row (#407): their average progress as a bar, and how many. A button, so a keyboard
 * reaches each one's numbers too, in its tip or in the details it opens (#647). */
function KrSum({ ks, onOpen }: { ks: readonly KeyResult[]; onOpen: () => void }) {
  const p = krProgress(ks);
  if (p === null) return null;
  return <button type="button" className="lnk pio-kr" data-kr={p} data-tip={ks.map(k => `${k.name}: ${k.current} of ${k.target} (${krPct(k)}%)`).join('\n')} onClick={onOpen}>
    <Meter className="pio-bvt" value={p} max={100} label={`Key results ${p}% done`} />{`${pl(ks.length, 'key result')} · ${p}%`}</button>;
}

const PLANNED_SAY = `Planned business value is a whole number from ${BV_MIN} to ${BV_MAX}.`, ACTUAL_SAY = `Actual business value is a whole number from 0 to ${BV_MAX}, or empty.`;
/** A typed actual BV's problem: blank, or a whole number from 0 to BV_MAX (#644). */
const actualWhy = (v: string) => !v.trim() || numIn(v, 0, BV_MAX) !== null ? '' : ACTUAL_SAY;
/** Planned BV as a bar out of BV_MAX with its number. */
const Bv = ({ n }: { n: number }) => <span className="pio-bv"><Meter className="pio-bvt" value={n} max={BV_MAX} label={`Business value ${n} of ${BV_MAX}`} /><b>{n}</b></span>;

function ObjectiveRow({ o, edit, onOpen }: { o: Objective; edit: boolean; onOpen: (id: number) => void }) {
  const st = STATE[bvState(o.planned_bv, o.actual_bv)];
  /** The typed actual BV saved: blank clears it; anything else outside 0..BV_MAX puts the stored one back. */
  const commit = (el: HTMLInputElement) => {
    const t = el.value.trim(), n = t === '' ? null : Number(t), was = o.actual_bv === null ? '' : String(o.actual_bv);
    if (t === was) return;
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > BV_MAX)) { el.value = was; toast(`Actual business value is a whole number from 0 to ${BV_MAX}, or empty.`); return }
    editObjective(o, { actual_bv: n }).catch((e: Error) => { el.value = was; toast.err('Couldn\'t save the actual business value: ' + e.message) });
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    else if (e.key === 'Escape') { e.currentTarget.value = o.actual_bv === null ? '' : String(o.actual_bv); e.currentTarget.blur() }
  };
  return <tr data-obj={o.id}>
    <th scope="row"><button className="lnk pio-open" onClick={() => onOpen(o.id)}>{o.title}</button><KrSum ks={o.key_results} onOpen={() => onOpen(o.id)} /></th>
    <td className="num" data-l="Planned BV"><Bv n={o.planned_bv} /></td>
    <td className="num" data-k="actual" data-l="Actual BV">{edit
      ? <input key={o.rev} className="pio-in" inputMode="numeric" aria-label={`Actual business value of ${o.title}`} placeholder="–" defaultValue={o.actual_bv ?? ''} onBlur={e => commit(e.currentTarget)} onKeyDown={key} />
      : o.actual_bv ?? '–'}</td>
    <td><Tip tip={st.tip}><span className={'chip pio-state' + st.cls} data-state={bvState(o.planned_bv, o.actual_bv)}>{st.l}</span></Tip></td>
    <td className={'num pio-it' + (o.items.length ? '' : ' pio-none')} data-l="Items">{o.items.length ? <Count n={o.items.length} label={pl(o.items.length, 'linked item')} /> : <span className="muted">–</span>}</td>
  </tr>;
}

/** The fist-of-five, in its own card: your vote (and, at 1 or 2, why), the average, the spread and who voted what and
 * why; the PM closes it. */
export function VotePanel({ s }: { s: PiSection }) {
  const v = s.vote, [reason, setReason] = useState(v.mine?.reason ?? ''), [was, setWas] = useState(v.mine?.reason ?? null);
  if ((v.mine?.reason ?? null) !== was) { setWas(v.mine?.reason ?? null); setReason(v.mine?.reason ?? '') }
  const fail = (e: Error) => toast.err('Couldn\'t save your vote: ' + e.message);
  const max = Math.max(1, ...v.counts), why = new Map(v.reasons.map(r => [r.person_id, r.reason]));
  return <section className="pio-card pio-vote" id="pio-vote" aria-labelledby="pio-vh">
    <div className="pio-head"><h3 id="pio-vh">Confidence vote</h3>
      <Info id="pio-vinfo" label="About the confidence vote"><p className="cal-info-t">SAFe's fist-of-five: once the objectives for this period are set, everyone on the team shows how confident they are (1 to 5) that the team will meet them. A low average, or any 1s and 2s, means the plan needs another look before you commit.</p>
        <p className="cal-info-t">The vote isn&apos;t anonymous: everyone on the team sees who voted what. A 1 or 2 can say what would raise your confidence, and the team sees that answer too.</p></Info>
      <span className={'chip' + (v.open ? ' doing' : '')} id="pio-vstate">{v.open ? 'Open' : 'Closed'}</span>
      <span className="grow"></span>
      {s.can_edit ? <button className="btn sm" id="pio-close" onClick={() => setVoteOpen(s, !v.open).catch((e: Error) => toast.err('Couldn\'t change the vote: ' + e.message))}>{v.open ? 'Close vote' : 'Reopen vote'}</button> : null}
    </div>
    {s.can_vote && v.open ? <Segmented className="pio-fist" id="pio-fist" aria-label="Your confidence, 1 to 5" aria-describedby="pio-who" attr="data-fist" value={String(v.mine?.value ?? '')}
      choices={FIST.map(n => ({ v: String(n), label: n, say: `${n}, ${FIST_SAY[n - 1]}` }))}
      onPick={p => { const n = +p; castVote(s, v.mine?.value === n ? null : n, n <= 2 ? reason : undefined).catch(fail) }} /> : null}
    {s.can_vote && v.open ? <p className="hint" id="pio-who">Everyone on the team sees your vote with your name.</p> : null}
    {/* The team reads the answer with the voter's name and vote (decision 105, #773), so the question says so (#645). */}
    {s.can_vote && v.open && v.mine && v.mine.value <= 2 ? <><form className="pio-why" onSubmit={e => { e.preventDefault(); castVote(s, v.mine!.value, reason).then(() => toast('Thanks. The team sees why, with your name and vote.'), fail) }}>
      <label className="field">What would raise your confidence?<input id="pio-reason" maxLength={500} aria-describedby="pio-why-who" value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className="btn sm" id="pio-reason-ok" type="submit">Send</button>
    </form><p className="hint" id="pio-why-who">Everyone on the team sees this with your name and your vote.</p></> : null}
    <p className="pio-avg" id="pio-avg">{v.count ? `Average ${v.average} · ${v.count} ${v.count === 1 ? 'vote' : 'votes'}` : 'No votes yet'}</p>
    <div className="pio-spread" aria-label="Votes per value">
      {FIST.map(n => <div key={n} className="pio-bar" data-n={n}>
        <span className="pio-bn">{n}</span><Meter className="pio-bt" value={v.counts[n - 1]!} max={max} tone={n <= 2 ? 'late' : undefined} label={`${n}: ${pl(v.counts[n - 1]!, 'vote')}`} /><span className="pio-bc">{v.counts[n - 1]}</span>
      </div>)}
    </div>
    {v.ballots.length ? <ul className="pio-ballots" id="pio-ballots" aria-label="Who voted what">
      {v.ballots.map(b => <li key={b.person_id}><b>{`${b.name} · ${b.value}`}</b>{why.get(b.person_id) ?? null}</li>)}
    </ul> : null}
  </section>;
}

interface PlanItem { id: string; name: string; type: string; label: string }

/** Every item of a plan: milestones, externals, objectives, features and tasks, with their IDs as the plan shows them. */
function planItems(data: unknown): PlanItem[] {
  const S = norm(data); if (!S) throw new Error('that plan could not be read');
  const C = compute(S);
  return outline(C).map(it => ({ id: it.id, name: it.name, type: it.type, label: outlineLabel(C, it) }));
}

/** A key result being edited: its numbers as typed, and a key for React. */
interface KrRow extends KeyResult { key: number; t: string; c: string }

/** The objective's key results (#407): read as name, progress and numbers; the PM edits, adds and removes them. */
function KrEdit({ ks, edit, onChange }: { ks: KrRow[]; edit: boolean; onChange: (ks: KrRow[]) => void }) {
  const set = (k: KrRow, p: Partial<KrRow>) => onChange(ks.map(x => (x === k ? { ...x, ...p } : x)));
  return <FieldGroup className="pio-items" label="Key results" labelId="pio-kl">{id => <div className="pio-grp pio-krs" id="pio-krs" role="group" aria-labelledby={id}>
    {ks.length ? ks.map((k, i) => <div key={k.key} className="pio-kri" data-kr={i}>
      {edit ? <>
        <input className="pio-krn" aria-label={`Key result ${i + 1}`} placeholder="What you'll measure" maxLength={200} value={k.name} onChange={e => set(k, { name: e.target.value })} />
        <input className="pio-in" inputMode="decimal" aria-label={`Current value of key result ${i + 1}`} placeholder="0" value={k.c} onChange={e => set(k, { c: e.target.value })} />
        <span className="muted">of</span>
        <input className="pio-in" inputMode="decimal" aria-label={`Target of key result ${i + 1}`} placeholder="Target" value={k.t} onChange={e => set(k, { t: e.target.value })} />
        <IconButton type="button" icon="x" className="quiet" label={`Remove key result ${i + 1}`} onClick={() => onChange(ks.filter(x => x !== k))} />
      </> : <><span className="pio-krn">{k.name}</span><Meter className="pio-bvt" value={krPct(k)} max={100} label={`${k.name}: ${krPct(k)}% done`} />
        <span className="muted">{`${k.current} of ${k.target} · ${krPct(k)}%`}</span></>}
    </div>) : <p className="hint">None yet.</p>}
    {edit && ks.length < MAX_KRS ? <button type="button" className="btn sm" id="pio-kr-add" onClick={() => onChange([...ks, { key: Math.max(-1, ...ks.map(x => x.key)) + 1, name: '', target: 0, current: 0, t: '', c: '' }])}><Ico n="plus" />Add key result</button> : null}
  </div>}</FieldGroup>;
}

/** An objective's details: read by everyone, edited by the PM and admins. */
export function ObjectiveDialog({ s, o, onClose }: { s: PiSection; o: Objective | null; onClose: () => void }) {
  const edit = s.can_edit, plans = useStore(st => st.plans);
  const [title, setTitle] = useState(o?.title ?? ''), [stretch, setStretch] = useState(o?.stretch ?? false);
  const [planned, setPlanned] = useState(String(o?.planned_bv ?? BV_NEW)), [actual, setActual] = useState(o?.actual_bv === null || !o ? '' : String(o.actual_bv));
  const [items, setItems] = useState<ItemLink[]>(o?.items ?? []), [pid, setPid] = useState(''), [got, setGot] = useState<PlanItem[] | null>(null);
  const [krs, setKrs] = useState<KrRow[]>(() => (o?.key_results ?? []).map((k, key) => ({ ...k, key, t: String(k.target), c: String(k.current) })));
  // err: the form's error at its foot; bad: a field's, under that field.
  const [err, setErr] = useState(''), [bad, setBad] = useState<{ k: 'title' | 'planned' | 'actual'; msg: string } | null>(null), [busy, setBusy] = useState(false);
  // What Save would send, as typed: anything else than at the start is unsaved.
  const now = JSON.stringify([title, stretch, planned, actual, items.map(x => [x.plan, x.item]), krs.map(k => [k.name, k.t, k.c])]), [was] = useState(now), dirty = edit && now !== was;
  const pick = (id: string) => {
    setPid(id); setGot(null);
    if (!id) return;
    db.get(id).then(p => { setGot(planItems(p.data)) }).catch((e: Error) => setErr('Couldn\'t open that plan: ' + e.message));
  };
  const link = (item: string) => {
    const it = got?.find(x => x.id === item), plan = plans.find(p => p.id === pid);
    if (it && !items.some(x => x.plan === pid && x.item === item)) setItems([...items, { plan: pid, item, plan_name: plan?.name ?? '', name: it.name, type: it.type }]);
  };
  const save = async () => {
    const p = numIn(planned, BV_MIN, BV_MAX), a = actual.trim() === '' ? null : numIn(actual, 0, BV_MAX);
    if (!title.trim()) { setBad({ k: 'title', msg: 'Give the objective a title.' }); return }
    if (p === null) { setBad({ k: 'planned', msg: PLANNED_SAY }); return }
    if (actualWhy(actual)) { setBad({ k: 'actual', msg: ACTUAL_SAY }); return }
    setBad(null);
    const key_results = krs.map(k => ({ name: k.name.trim(), target: Number(k.t), current: Number(k.c || 0) }));
    if (key_results.some(k => !k.name || !(k.target > 0) || !(k.current >= 0))) { setErr('Each key result needs a name, a target above 0 and a current value from 0.'); return }
    const f = { title: title.trim(), stretch, planned_bv: p, actual_bv: a, items: items.map(x => ({ plan: x.plan, item: x.item })), key_results };
    setBusy(true); setErr('');
    try { if (o) await editObjective(o, f); else await addObjective(s, f); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteObjective(o!); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const errOf = (k: 'title' | 'planned' | 'actual') => bad?.k === k ? bad.msg : '';
  return <DialogShell open onClose={onClose} className="pio-dlg" id="pio-dlg" top labelledBy="pio-dh" dismiss={edit ? 'form' : 'any'} dirty={dirty}
    onEscape={edit ? () => { if (dirty) return 'nudge'; onClose(); return 'done' } : undefined}>
    <h2 id="pio-dh">{o ? (edit ? 'Objective' : o.title) : 'New objective'}</h2>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      {edit ? <>
        <label className="field">Title<input id="pio-title" maxLength={200} value={title} onChange={e => { setTitle(e.target.value); if (bad?.k === 'title') setBad(null) }} autoFocus
          aria-invalid={errOf('title') ? true : undefined} aria-describedby={errOf('title') ? 'pio-title-err' : undefined} /><FieldErr id="pio-title-err" msg={errOf('title')} /></label>
        <div className="pio-nums">
          <FieldGroup className="pio-type" label="Type">{id => <Segmented id="pio-type" attr="data-type" aria-labelledby={id} value={stretch ? 'stretch' : 'committed'} onPick={v => setStretch(v === 'stretch')}
            choices={[{ v: 'committed', label: 'Committed', tip: 'Counts toward predictability' }, { v: 'stretch', label: 'Stretch', tip: 'Adds to actual BV only' }]} />}</FieldGroup>
          {/* Out of range is refused, never made 1 or 10 (#644). */}
          <label className="field">{`Planned business value (${BV_MIN}–${BV_MAX})`}<NumberField id="pio-planned" min={BV_MIN} max={BV_MAX} value={planned} check={v => numIn(v, BV_MIN, BV_MAX) === null ? PLANNED_SAY : ''} err={errOf('planned')}
            onInput={v => { setPlanned(v); if (bad?.k === 'planned') setBad(null) }} onCommit={setPlanned} /></label>
          {/* Actual BV is known only once the period is over, so a new objective doesn't ask for it; the row and this
              dialog take it later. */}
          {o ? <label className="field">Actual business value<NumberField id="pio-actual" min={0} max={BV_MAX} value={actual} check={actualWhy} err={errOf('actual')}
            onInput={v => { setActual(v); if (bad?.k === 'actual') setBad(null) }} onCommit={setActual} /></label> : null}
        </div>
      </> : o ? <p className="pio-facts">{`${o.stretch ? 'Stretch' : 'Committed'} · planned BV ${o.planned_bv} · actual BV ${o.actual_bv ?? 'not yet'}`}</p> : null}
      <KrEdit ks={krs} edit={edit} onChange={setKrs} />
      <FieldGroup className="pio-items" label="Linked plan items" labelId="pio-il">{id => <div className="pio-grp" id="pio-items" role="group" aria-labelledby={id}>
        {items.length ? items.map(l => <div key={l.plan + ':' + l.item} className="pio-item" data-item={l.item}>
          {l.plan_name === null ? <span className="muted">{`${l.item} · Plan deleted`}</span>
            : l.name === null ? <span className="muted">{`${l.item} · no longer in ${l.plan_name}`}</span>
            : <><button type="button" className="lnk" onClick={() => { onClose(); openItem(l) }}>{l.name || 'Untitled'}</button><span className="muted">{l.plan_name}</span></>}
          {edit ? <IconButton type="button" icon="x" className="quiet" label={`Unlink ${l.name ?? l.item}`} onClick={() => setItems(items.filter(x => x !== l))} /> : null}
        </div>) : <p className="hint">None linked.</p>}
        {edit ? <div className="pio-link">
          <Select id="pio-plan" aria-label="Plan" value={pid} options={[{ v: '', l: 'Link from a plan…' }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={pick} />
          {got ? <Select id="pio-item" aria-label="Item" value="" options={[{ v: '', l: got.length ? 'Pick an item' : 'That plan has no items' }, ...got.map(x => ({ v: x.id, l: x.label }))]} onChange={v => { if (v) link(v) }} /> : null}
        </div> : null}
      </div>}</FieldGroup>
      {err ? <p className="ferr" id="pio-err" role="alert">{err}</p> : null}
      <div className="btns">
        {edit && o ? <Arm type="button" className="btn danger" id="pio-del" disabled={busy} icon="trash" label="Delete" armed="Click again to delete" onFire={() => void remove()} /> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="pio-cancel" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</button>
        {edit ? <button type="submit" className="btn pri" id="pio-save" disabled={busy}>{o ? 'Save' : 'Add objective'}</button> : null}
      </div>
    </form>
  </DialogShell>;
}
