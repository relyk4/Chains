// A roadmap entry's editor (#397), in a dialog whose changes save as they're made (Undo works while it's open): what it
// links to in the plan (nothing: roadmap-only; symbols, notes and lines always are), its name, lane, dates and RAG, a
// roadmap-only external's team, ref and status, a decision's state and who it's needed from; how it looks and the
// arrows from it (#554, RoadmapLook.tsx); then Add to plan, Unlink, Delete. The dates are the keyboard way to do what
// dragging does on the chart.
import { isoDay } from '../../../shared/dates';
import { fr, fd, live, XS } from '../model/core';
import { RAGS, type Rag } from '../model/report';
import { isKey, linkable, MAX_NAME, MAX_NOTE, MAX_SHORT, RM_KINDS } from '../model/roadmap';
import { clipName, showEntry } from '../model/roadmapView';
import type { Computed, Plan, RmEntry } from '../model/types';
import { openRel } from '../state/actions';
import { showDecisions, useDecOn } from '../state/decisions';
import { usePlan } from '../state/hooks';
import { go } from '../state/items';
import { addToPlan, deleteEntry, duplicateEntry, linkEntry, rmEdit, setDue, setEntry, typeEntry, type RmText } from '../state/roadmap';
import { beginEdit } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Arm, DateIn, LinkedItems } from './edparts';
import { EntryArrows, EntryLook } from './RoadmapLook';

/** The entry open in the editor, if it still exists. */
export function EntryDialog({ edit }: { edit: boolean }) {
  const id = rmEdit.use(), { S, C } = usePlan(), e = id ? S.roadmap?.entries.find(x => x.id === id) : undefined;
  return <DialogShell open={!!e} onClose={() => rmEdit.set(null)} className="rm-dlg" id="rm-dlg" labelledBy="rm-dlg-h" dismiss="backdrop" live>
    {e ? <EntryForm key={e.id} e={e} S={S} C={C} edit={edit} /> : null}
  </DialogShell>;
}

/** A roadmap-only bar's or line's End typed before its Start (#612). */
const RM_ORDER = "End can't be before Start.";

function Text({ e, f, label, hint, placeholder }: { e: RmEntry; f: RmText; label: string; hint?: string; placeholder?: string }) {
  return <label className="field">{label}<input id={'rm-' + f} data-rmf={f} value={e[f] ?? ''} placeholder={placeholder} maxLength={f === 'short' ? MAX_SHORT : f === 'label' && e.kind === 'text' ? MAX_NOTE : MAX_NAME} autoComplete="off" aria-describedby={hint ? 'rm-' + f + '-hint' : undefined}
    onFocus={beginEdit} onChange={x => typeEntry(e.id, f, x.target.value)} />{hint ? <span className="hint" id={'rm-' + f + '-hint'}>{hint}</span> : null}</label>;
}

/** Opens a linked id where it lives: an item in the plan, a release on its page, a decision in the log. */
function openIn(kind: RmEntry['kind'], id: string) {
  rmEdit.set(null);
  if (kind === 'rel') openRel(id); else if (kind === 'dec') showDecisions(id); else go(id);
}

/** A marker's link: one milestone, external, release or decision of the plan, or none. */
function MarkerLink({ e, S, C, decOn }: { e: RmEntry; S: Plan; C: Computed; decOn: boolean }) {
  const opts = e.kind === 'ms' ? C.mss.map(n => ({ v: n.id, l: n.name || 'Untitled' })) : e.kind === 'ext' ? C.exts.map(n => ({ v: n.id, l: n.name || 'Untitled' }))
    : e.kind === 'rel' ? S.releases.map(r => ({ v: r.id, l: r.name || 'Untitled' })) : decOn ? live(S.decisions).map(d => ({ v: d.id, l: d.title || 'Untitled decision' })) : [];
  const cur = e.links?.[0] ?? '';
  const none = { v: '', l: 'Nothing: roadmap only' }, gone = cur && !opts.some(o => o.v === cur) ? [{ v: cur, l: e.was ? `${e.was} (deleted)` : 'Deleted item' }] : [];
  return <label className="field" id="rm-link-l">Linked to
    <Select id="rm-link" aria-labelledby="rm-link-l" aria-describedby="rm-link-hint" value={cur} options={[none, ...gone, ...opts]} onChange={v => linkEntry(e.id, v ? [v] : [], decOn)} />
    <span className="hint" id="rm-link-hint">{e.kind === 'dec' && !decOn ? 'Turn on the Decision log to link a decision.' : `Linked, it follows the plan's ${RM_KINDS[e.kind].toLowerCase()}: its date, name and status.`}</span></label>;
}

function EntryForm({ e, S, C, edit }: { e: RmEntry; S: Plan; C: Computed; edit: boolean }) {
  const decOn = useDecOn(), rm = S.roadmap!, lane = rm.lanes.find(l => l.id === e.lane)!, sh = showEntry(S, C, e, lane.color, decOn), own = !e.links, k = e.kind;
  const at = (S2: Plan) => S2.roadmap?.entries.find(x => x.id === e.id);
  const rags: { v: Rag | 'auto'; label: string }[] = [...(own || sh.gone ? [] : [{ v: 'auto' as const, label: 'From the plan' }]), ...(Object.keys(RAGS) as Rag[]).map(r => ({ v: r, label: RAGS[r] }))];
  const when = sh.a === null ? 'no dates yet' : k === 'bar' ? fr(sh.a, sh.b ?? sh.a) : fd(sh.a), span = k === 'bar' || k === 'line';
  const nameOf = (x: RmEntry) => showEntry(S, C, x, rm.lanes.find(l => l.id === x.lane)?.color ?? lane.color, decOn).label || RM_KINDS[x.kind];
  return <>
    <h2 id="rm-dlg-h">{`${RM_KINDS[k]}${!linkable(k) ? '' : own ? ', roadmap only' : sh.gone ? ', its item deleted' : ', linked'}`}</h2>
    <p id="rm-dlg-p">{own ? 'Stored on the roadmap only: it shows nowhere else in the plan. Changes save as you make them.'
      : k === 'bar' && !sh.gone ? 'Its name and status follow the plan, its dates the Start and Due of its objectives and features (else their work); dragging it changes those dates, after you confirm. Changes save as you make them.'
        : sh.sets ? 'Its date, name and status are the plan\'s. Moving it, or changing its date here, changes its due date in the plan, everywhere it shows. Changes save as you make them.'
          : 'Its dates, name and status follow the plan. Changes save as you make them.'}</p>
    <fieldset className="edfs rm-form" disabled={!edit}>
      {sh.gone ? <p className="rm-gone" id="rm-gone" role="note"><Ico n="alert" />{'The plan item it followed was deleted. Unlink it to keep it as a roadmap-only entry, or delete it.'}</p> : null}
      {k === 'bar' ? <LinkedItems C={C} ids={e.links ?? []} pre="rm" title="Linked objectives and features" only={t => t.type === 'obj' || t.type === 'feat'}
        link={(x, on) => linkEntry(e.id, on ? [...(e.links ?? []), x] : (e.links ?? []).filter(y => y !== x), decOn)} /> : linkable(k) ? <MarkerLink e={e} S={S} C={C} decOn={decOn} /> : null}
      <Text e={e} f="label" label={k === 'text' ? 'Text' : own ? 'Name' : 'Label'} placeholder={k === 'line' || k === 'sym' ? 'Optional' : own ? 'What stakeholders call it' : sh.gone ? e.was : (showEntry(S, C, { ...e, label: '' }, lane.color, decOn).label)}
        hint={own ? (k === 'line' ? 'Not drawn; read out by screen readers.' : undefined) : 'Leave blank to use the plan\'s name.'} />
      {/* What the chart draws beside its symbol (#571); blank, the name itself, cut when long. */}
      {isKey(k) ? <Text e={e} f="short" label="Short name" placeholder={clipName(sh.label) === sh.label ? 'Optional' : clipName(sh.label)}
        hint="Drawn on the chart in place of the name. The key dates list and the tooltip keep the whole name." /> : null}
      <label className="field" id="rm-lane-l">Lane<Select id="rm-lane" aria-labelledby="rm-lane-l" value={e.lane} options={rm.lanes.map(l => ({ v: l.id, l: l.name || 'Untitled lane' }))} onChange={v => setEntry(e.id, x => { x.lane = v })} /></label>
      {own ? <div className="rm-dates">
        {/* A bar's or line's End never comes before its Start (#612), as dragging its end past its start is refused. */}
        <DateIn label={span ? 'Start' : k !== 'dec' ? 'Date' : e.dec === 'decided' ? 'Decided on' : 'Needed by'} id="rm-start" data-rmf="start" required value={e.start} set={(S2, v) => { const x = at(S2); if (x && v) x.start = v }}
          check={span ? v => e.end && v > e.end ? RM_ORDER : '' : undefined} />
        {span ? <DateIn label="End" id="rm-end" data-rmf="end" required value={e.end} set={(S2, v) => { const x = at(S2); if (x && v) x.end = v }} check={v => v < e.start ? RM_ORDER : ''} /> : null}
      </div> : sh.own ? <div className="rm-dates">
        {/* An open decision's day is the roadmap's own even when linked (#571): the log's date is when it was made. */}
        <DateIn label="Needed by" id="rm-start" data-rmf="start" aria-describedby="rm-start-hint" required value={e.start} set={(S2, v) => { const x = at(S2); if (x && v) x.start = v }} />
        <span className="hint" id="rm-start-hint">Set here: the Decision log's date is when a decision was made.</span>
      </div> : sh.sets && sh.a !== null ? <div className="rm-dates">
        {/* A linked release's, milestone's or external's day is its Due in the plan (#571): set here, it is set there. */}
        <DateIn label="Date" id="rm-start" data-rmf="start" aria-describedby="rm-start-hint" required value={isoDay(sh.a)} set={(S2, v) => { if (v) setDue(S2, e.id, v) }} />
        <span className="hint" id="rm-start-hint">{`The ${RM_KINDS[k].toLowerCase()}'s due date in the plan: changed here, it changes on the map, Grid, Gantt and Releases too.`}</span>
      </div> : <p className="field" id="rm-when"><span>Dates</span><span>{sh.gone ? `${when}, as last seen` : sh.a === null ? 'The plan has no dates for it yet.' : `${when}, from the plan`}</span></p>}
      {linkable(k) ? <div className="field" id="rm-rag-l">Status
        <Segmented aria-labelledby="rm-rag-l" id="rm-rag-seg" attr="data-rm-rag" value={e.rag ?? (own || sh.gone ? sh.rag : 'auto')} choices={rags}
          onPick={r => setEntry(e.id, x => { if (r === 'auto') delete x.rag; else x.rag = r })} />
        {!own && !e.rag && !sh.gone ? <span className="hint">{`${RAGS[sh.rag]} from the plan: late or blocked work is red, work at risk amber.`}</span> : null}</div> : null}
      {own && (k === 'rel' || k === 'ms') ? <div className="field" id="rm-met-l">{k === 'rel' ? 'Release' : 'Milestone'}
        <Segmented aria-labelledby="rm-met-l" id="rm-met" attr="data-rm-met" value={e.done ? 'yes' : 'no'} choices={[{ v: 'no', label: 'To come' }, { v: 'yes', label: k === 'rel' ? 'Released' : 'Reached' }]}
          onPick={d => setEntry(e.id, x => { if (d === 'yes') x.done = true; else delete x.done })} /></div> : null}
      {k === 'ext' && own ? <>
        <Text e={e} f="team" label="Team" placeholder="Who delivers it" /><Text e={e} f="ref" label="Their ref" placeholder="A ticket or reference" />
        <label className="field" id="rm-xs-l">Their status<Select id="rm-xs" aria-labelledby="rm-xs-l" value={e.xs ?? 'pending'} options={XS.map(([v, l]) => ({ v, l }))} onChange={v => setEntry(e.id, x => { x.xs = v })} /></label>
      </> : null}
      {k === 'dec' ? <>
        {own ? <div className="field" id="rm-dec-l">Decision<Segmented aria-labelledby="rm-dec-l" id="rm-dec" attr="data-rm-dec" value={e.dec ?? 'open'} choices={[{ v: 'open', label: 'Open' }, { v: 'decided', label: 'Decided' }]}
          onPick={d => setEntry(e.id, x => { x.dec = d })} /></div> : null}
        <Text e={e} f="from" label="Needed from" placeholder="Steering board, the team…" hint="Who has to make the call." />
      </> : null}
    </fieldset>
    <fieldset className="edfs rm-form rm-look" disabled={!edit} aria-labelledby="rm-look-h">
      <h3 className="rm-sec" id="rm-look-h">Look</h3>
      <EntryLook e={e} />
      {k !== 'line' ? <EntryArrows e={e} rm={rm} nameOf={nameOf} ends={[sh.a, sh.b]} /> : null}
    </fieldset>
    <div className="btns rm-foot">
      {sh.open.map(x => <button key={x} className="btn sm" data-rm-open={x} onClick={() => openIn(k, x)}><Ico n="external" />{k === 'bar' && sh.open.length > 1 ? `Open ${C.map[x]?.name ?? ''}` : 'Open in the plan'}</button>)}
      {edit && own && linkable(k) && (k !== 'dec' || decOn) ? <button className="btn sm" id="rm-to-plan" onClick={() => addToPlan(e.id)}><Ico n="plus" />{k === 'bar' ? 'Add to plan as an objective' : 'Add to plan'}</button> : null}
      {edit && sh.gone ? <button className="btn sm" id="rm-unlink" onClick={() => linkEntry(e.id, [], decOn)}><Ico n="unlink" />Unlink</button> : null}
      {edit ? <button className="btn sm" id="rm-dup" onClick={() => duplicateEntry(e.id)}><Ico n="copy" />Duplicate</button> : null}
      <span className="grow" />
      {edit ? <Arm className="btn sm danger" id="rm-del" icon="trash" tip="Delete this entry" label="Delete" armed="Click again to delete" onFire={() => deleteEntry(e.id)} /> : null}
      <button className="btn pri" id="rm-done" onClick={() => rmEdit.set(null)}>Done</button>
    </div>
  </>;
}
