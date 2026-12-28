// Managing sprints from the Backlog (#746): Create sprint, and in a sprint's ⋯ menu Edit, Move all tasks, its report and
// Capacity on the Calendar, and Delete. They are the Calendar's own sprints, through its form (SprintForm.tsx) and API;
// only someone the server lets change the team's sprints (canEdit) gets what changes them.
import { useState } from 'react';
import { today } from '../../../shared/dates';
import { pl } from '../model/core';
import { emptySprint } from '../model/sprintReport';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { showView } from '../state/ooo';
import { reloadCal, type CalNames } from '../state/planCal';
import { capPick, deleteSprint, sprintTitle, type CapTable, type Sprint } from '../state/sprints';
import { mutate, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Item as MItem, Sep } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { openCal, whenShown } from './searchGroups';
import { capOf, DelAsk, SprintForm, sprintGoes, useTies } from './SprintForm';

type Open = { k: 'form'; s: Sprint | null } | { k: 'move'; s: Sprint } | { k: 'del'; t: CapTable };
const opened = cell<Open | null>(null);
const close = () => opened.set(null);

/** Create sprint, or why there can't be one; nothing for someone who may not change the team's sprints. */
export function CreateSprint({ cal, id }: { cal: CalNames | null; id: string }) {
  const edit = useCanEdit(), team = useStore(s => s.plans.find(p => p.id === s.cur?.id)?.team ?? null), on = moduleOn(people.use(), 'calendar');
  const why = !on ? 'Sprints come from the Calendar, which is off' : team === null ? 'Give the plan a team to plan sprints' : '';
  if (why ? !edit : !cal?.canEdit) return null;
  return <Tip tip={why || undefined} wrap={!!why}><button type="button" className="btn sm" id={id} disabled={!!why} onClick={() => opened.set({ k: 'form', s: null })}><Ico n="plus" />Create sprint</button></Tip>;
}

/** The Calendar's Capacity tab on this sprint; at: what to scroll to there. */
const goCapacity = (s: Sprint, at?: string) => openCal(() => { capPick.set(s.id); showView('cap'); if (at) whenShown(at) });
/** The Calendar shows your own team, or an admin any: someone let manage another team's sprints has no way there. */
export const useOwnCal = (team: number) => { const me = people.use()?.me; return !!me && (me.role === 'admin' || me.team_id === team) };
export const goReport = (s: Sprint) => goCapacity(s, '#sprep-h');

/** The sprint's part of its section menu. */
export function SprintItems({ s, canEdit }: { s: Sprint; canEdit: boolean }) {
  const edit = useCanEdit(), { S } = usePlan(), own = useOwnCal(s.team_id);
  const del = () => { capOf(s).then(t => opened.set({ k: 'del', t }), (e: Error) => toast(e.message)) };
  return <>
    {canEdit ? <MItem data-sprint-act="edit" onSelect={() => opened.set({ k: 'form', s })}><Ico n="pencil" />Edit sprint…</MItem> : null}
    {edit ? <MItem data-sprint-act="move" disabled={!S.items.some(i => i.sprint === s.name)} onSelect={() => opened.set({ k: 'move', s })}><Ico n="chev-right" />Move all tasks to…</MItem> : null}
    {canEdit ? <>
      <Sep />
      {own ? <>
      <MItem data-sprint-act="report" disabled={s.state === 'planned'} tip={s.state === 'planned' ? 'It has a report once it starts' : undefined} onSelect={() => goReport(s)}><Ico n="list-checks" />Open the sprint report</MItem>
      <MItem data-sprint-act="capacity" onSelect={() => goCapacity(s)}><Ico n="calendar" />Open in Capacity</MItem>
      <Sep /></> : null}
      <MItem data-sprint-act="delete" className="danger" onSelect={del}><Ico n="trash" />Delete sprint…</MItem></> : null}
  </>;
}

/** The open dialog, once for the Backlog. */
export function SprintDialogs({ cal }: { cal: CalNames | null }) {
  const o = opened.use();
  if (!o || !cal) return null;
  if (o.k === 'form') return <SprintForm key={o.s?.id ?? 'new'} sprint={o.s} team={cal.team} all={cal.list} pis={cal.piList} ours cadence={cal.cadence} today={today()} onClose={close} />;
  return o.k === 'move' ? <MoveAll s={o.s} cal={cal} /> : <Delete t={o.t} cal={cal} />;
}

const itemsN = (l: { type: string }[]) => l.every(i => i.type === 'task') ? pl(l.length, 'task') : pl(l.length, 'item');

function MoveAll({ s, cal }: { s: Sprint; cal: CalNames }) {
  const others = cal.upcoming.filter(x => x !== s.name), { S, C } = usePlan(), [to, setTo] = useState(others[cal.upcoming.indexOf(s.name)] ?? others[0] ?? '');
  const its = S.items.filter(i => i.sprint === s.name), done = its.filter(i => C.done(i.id)).length;
  const go = () => {
    if (mutate(P => emptySprint(P, s.name, to || null)) === undefined) return;
    toast(`${itemsN(its)} moved to ${to ? cal.titles[to] ?? to : 'the backlog'}.`);
    close();
  };
  return <DialogShell open onClose={close} className="ooo-dlg" id="bk-all-dlg" labelledBy="bk-all-h" dismiss="form">
    <h2 id="bk-all-h">{`Move all tasks in ${sprintTitle(s)}`}</h2>
    <label className="field" id="bk-all-l">Move to
      <Select id="bk-all-to" aria-labelledby="bk-all-l" value={to} onChange={setTo} options={[...others.map(x => ({ v: x, l: cal.titles[x] ?? x })), { v: '', l: 'Back to the backlog' }]} /></label>
    <p className="hint">{done ? `${done} of the ${itemsN(its)} ${done === 1 ? 'is' : 'are'} done and ${done === 1 ? 'moves' : 'move'} too. ` : ''}One Undo puts everything back.</p>
    <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={close}>Cancel</button>
      <button type="button" className="btn pri" id="bk-all-go" onClick={go}>{`Move ${itemsN(its)}`}</button></div>
  </DialogShell>;
}

/** Deletes the sprint, then takes its tasks out of it as one Undo step: a refused delete leaves the plan as it was. */
function Delete({ t, cal }: { t: CapTable; cal: CalNames }) {
  const s = t.sprint, { S } = usePlan(), [err, setErr] = useState(''), [busy, setBusy] = useState(false), ties = useTies({ all: cal.list, pis: cal.piList, ours: true, today: today() })(s);
  const edit = useCanEdit(), its = edit ? S.items.filter(i => i.sprint === s.name) : [];
  const back = its.length ? `${itemsN(its)} in ${S.title} ${its.length === 1 ? 'goes' : 'go'} back to the backlog.` : 'No tasks in this plan are in it.';
  const go = async () => {
    setBusy(true); setErr('');
    try {
      if (!await deleteSprint(s)) { close(); return }
      reloadCal();
      if (its.length) mutate(P => emptySprint(P, s.name, null));
      toast(`Sprint "${s.name}" deleted.`);
      close();
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  };
  return <DelAsk s={s} text={`${back} ${sprintGoes(t, edit ? { ...ties, tasks: 0 } : ties) || 'This can\'t be undone.'}`} err={err} busy={busy} onDel={() => void go()} onClose={close} />;
}
