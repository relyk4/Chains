// Starting, closing and reopening a sprint by hand (#745): the buttons, the chips that say where it stands, and the
// dialogs, for the Backlog's section headers and the Calendar's Capacity tab. The server decides who may (can_edit) and
// what a sprint's state is; a team whose sprints go by their dates has none of this.
import { useState } from 'react';
import { monDay, today } from '../../../shared/dates';
import { pastEnd, stateOf } from '../../../shared/sprintstate';
import { inSprint } from '../model/burndown';
import { cell } from '../state/cell';
import { useCanEdit, usePlan } from '../state/hooks';
import { calNames, reloadCal } from '../state/planCal';
import { closeSprint, CHANGED_SAY, reopenSprint, sprintNow, sprintTitle, startSprint, type Sprint } from '../state/sprints';
import { toast } from '../state/store';
import { DateField } from '../ui/DateField';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Item as MItem } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { CompleteDlg, type Completing } from './CompleteDlg';

/** Where the sprint is: the team's sprints in date order, whether they start by hand, and whether the user may change them. */
export interface SprintCtx { all: readonly Sprint[]; byHand: boolean; canEdit: boolean }
/** Someone, or a tracker, says when it starts and closes. */
const stated = (s: Sprint, x: SprintCtx) => x.byHand || s.tracker !== null;
const TRACKER = { jira: 'Jira', gitlab: 'GitLab' } as const;
/** Whose word its state is, for a synced sprint: closing it here never closes the tracker's. */
const from = (s: Sprint) => s.tracker ? `Its state comes from ${TRACKER[s.tracker]}. Changing it here doesn't change ${TRACKER[s.tracker]}'s sprint.` : '';

const asking = cell<{ kind: 'start' | 'close'; s: Sprint; all: readonly Sprint[] } | { kind: 'complete'; c: Completing; report?: () => void } | null>(null);
const dayOf = (ts: number) => monDay(new Date(ts * 1000).toLocaleDateString('en-CA'));

/** "Past its end date" on an active sprint nobody has closed, and "Closed" with when, by whom and its planned end. */
export function StateChips({ s, x }: { s: Sprint; x: SprintCtx }) {
  if (!stated(s, x)) return null;
  if (pastEnd(s, today())) return <Tip tip={`It was to end ${monDay(s.end)}. It stays active until someone closes it.`}><span className="chip late" data-sprint-state="past">Past its end date</span></Tip>;
  if (s.state !== 'closed') return null;
  const when = s.closed === null ? '' : dayOf(s.closed), who = s.closed_by ? ` by ${s.closed_by}` : '';
  return <Tip tip={s.planned_end ? `Planned to ${monDay(s.planned_end)}, closed ${when}${who}` : `Closed ${when}${who}`}><span className="chip" data-sprint-state="closed">Closed</span></Tip>;
}

/** Complete sprint (#747), or null when there is nothing for the user to complete. Completing the active sprint of a team
 * that closes them by hand closes it, so that needs the server's say; otherwise it only moves the plan's tasks. */
function useComplete(s: Sprint, x: SprintCtx, report?: () => void): (() => void) | null {
  const edit = useCanEdit(), { S, C } = usePlan(), closes = stated(s, x) && s.state === 'active';
  if (!edit || s.state === 'planned' || (closes ? !x.canEdit : !S.items.some(i => inSprint(i, s.name) && !C.done(i.id)))) return null;
  return () => asking.set({ kind: 'complete', c: { s, all: x.all, closes, note: closes ? from(s) : '' }, report });
}
export function CompleteButton({ s, x, id }: { s: Sprint; x: SprintCtx; id?: string }) {
  const go = useComplete(s, x);
  return go ? <button type="button" className="btn sm" id={id} data-sprint-act="complete" onClick={go}><Ico n="check" />Complete sprint…</button> : null;
}
/** The Backlog's: the button on the active sprint's header, with a way to the report in the dialog. */
export function CompleteActive({ s, x, report }: { s: Sprint; x: SprintCtx; report?: (() => void) | undefined }) {
  const go = useComplete(s, x, report);
  return go && s.state === 'active' ? <button type="button" className="btn sm" data-sprint-act="complete" onClick={go}>Complete sprint</button> : null;
}
/** Complete sprint and Close sprint in a sprint's menu: closing alone leaves its tasks in it. */
export function CompleteItems({ s, x, report }: { s: Sprint; x: SprintCtx; report?: (() => void) | undefined }) {
  const go = useComplete(s, x, report);
  return <>
    {go ? <MItem data-sprint-act="complete-menu" onSelect={go}><Ico n="check" />Complete sprint…</MItem> : null}
    {x.canEdit && stated(s, x) && s.state === 'active' ? <MItem data-sprint-act="close" tip={from(s) || undefined} onSelect={() => asking.set({ kind: 'close', s, all: x.all })}><Ico n="x" />Close sprint…</MItem> : null}
  </>;
}

/** Start sprint on a planned one, Close sprint on the active one. */
export function StateButton({ s, x }: { s: Sprint; x: SprintCtx }) {
  if (!x.canEdit || !stated(s, x) || s.state === 'closed') return null;
  const on = s.state === 'active', other = on ? undefined : x.all.find(y => y.id !== s.id && y.state === 'active');
  return <Tip tip={other ? `Close ${other.name} first` : from(s) || undefined} wrap={!!other}>
    <button type="button" className="btn sm" data-sprint-act={on ? 'close' : 'start'} disabled={!!other} onClick={() => asking.set({ kind: on ? 'close' : 'start', s, all: x.all })}>{on ? 'Close sprint' : 'Start sprint'}</button></Tip>;
}

/** Reopen sprint, in a closed sprint's menu. */
export function ReopenItem({ s, x }: { s: Sprint; x: SprintCtx }) {
  if (!x.canEdit || !stated(s, x) || s.state !== 'closed') return null;
  const other = x.all.find(y => y.state === 'active');
  const go = () => { reopenSprint(s).then(note => { reloadCal(); if (note !== null) toast(`${s.name} is active again.${note ? ' ' + note : ''}`) }, (e: Error) => toast(e.message)) };
  return <MItem data-sprint-act="reopen" disabled={!!other} tip={other ? `Close ${other.name} first` : from(s) || undefined} onSelect={go}><Ico n="undo" />Reopen sprint</MItem>;
}

/** The open dialog; one per page, beside the buttons that open it. */
export function SprintAsk() {
  const a = asking.use();
  if (!a) return null;
  if (a.kind === 'complete') return <CompleteDlg key={a.c.s.id} {...a.c} onClose={close} onReport={a.report} onStart={s => asking.set({ kind: 'start', s: calNames.get()?.list.find(y => y.id === s.id) ?? s, all: a.c.all })} />;
  return a.kind === 'start' ? <StartDlg key={a.s.id} s={a.s} /> : <CloseDlg key={a.s.id} s={a.s} all={a.all} />;
}

/** Refused because someone else changed the sprint first, the dialog stays open with what was typed, on the sprint as it is
 * now, so pressing again works. */
function useSend(done: string) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const send = async (f: () => Promise<boolean>) => {
    setBusy(true); setErr('');
    try {
      const saved = await f();
      reloadCal();
      if (saved) { asking.set(null); toast(done); return }
      const a = asking.get();
      if (a && a.kind !== 'complete') asking.set({ ...a, s: await sprintNow(a.s.id) });
      setErr(CHANGED_SAY);
    } catch (e) { setErr((e as Error).message) }
    setBusy(false);
  };
  return { err, setErr, busy, send };
}
const close = () => asking.set(null);

function StartDlg({ s }: { s: Sprint }) {
  const [name, setName] = useState(s.name), [goal, setGoal] = useState(s.goal ?? ''), [start, setStart] = useState(s.start), [end, setEnd] = useState(s.end);
  const { err, setErr, busy, send } = useSend(`${name.trim() || s.name} started.`), dirty = name !== s.name || goal !== (s.goal ?? '') || start !== s.start || end !== s.end;
  const go = () => {
    if (!name.trim() || !start || !end) { setErr('Give the sprint a name, a first and a last day.'); return }
    void send(() => startSprint(s, { name: name.trim(), goal: goal.trim() || null, start, end }));
  };
  return <DialogShell open onClose={close} className="ooo-dlg" id="sps-dlg" labelledBy="sps-h" dismiss="form" dirty={dirty}>
    <h2 id="sps-h">{`Start ${sprintTitle(s)}`}</h2>
    <form onSubmit={e => { e.preventDefault(); go() }}>
      <label className="field">Name<input id="sps-name" maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="ooo-dates">
        <DateField id="sps-start" label="First day" value={start} clearable={false} onChange={v => { setStart(v); if (v && end && end < v) setEnd(v) }} />
        <DateField id="sps-end" label="Last day" value={end} min={start || undefined} clearable={false} onChange={setEnd} />
      </div>
      <label className="field">Goal<input id="sps-goal" maxLength={200} placeholder="Optional: what the sprint should achieve, in one sentence" value={goal} onChange={e => setGoal(e.target.value)} /></label>
      <p className="hint">It stays active until someone closes it, even past its last day. {from(s)}</p>
      {err ? <p className="ferr" id="sps-err" role="alert">{err}</p> : null}
      <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="submit" className="btn pri" id="sps-go" disabled={busy}>Start sprint</button></div>
    </form>
  </DialogShell>;
}

function CloseDlg({ s, all }: { s: Sprint; all: readonly Sprint[] }) {
  const { err, busy, send } = useSend(`${s.name} closed.`), day = today(), next = all.find(x => x.start > s.end && stateOf(x, day) === 'planned');
  return <DialogShell open onClose={close} className="sm" id="spc-dlg" labelledBy="spc-h" dismiss="backdrop">
    <h2 id="spc-h">{`Close ${sprintTitle(s)}?`}</h2>
    <p>{day < s.end ? `It ends today instead of ${monDay(s.end)}, and its available points follow.${next ? ` ${next.name} still starts ${monDay(next.start)}.` : ''}` : `It ended ${monDay(s.end)}; that date stays.`} Its tasks stay in it. You can reopen it from its menu.</p>
    {s.tracker ? <p className="hint">{from(s)}</p> : null}
    {err ? <p className="ferr" id="spc-err" role="alert">{err}</p> : null}
    <div className="btns"><button type="button" className="btn pri" id="spc-go" disabled={busy} onClick={() => void send(() => closeSprint(s))}>Close sprint</button>
      <button type="button" className="btn" onClick={close}>Cancel</button></div>
  </DialogShell>;
}
