// Add, change and delete a sprint (#105, #746), from the Calendar's Capacity tab and the Backlog: the same dialogs on the
// same Calendar sprints. A name or dates the server refuses show in the form.
import { useState } from 'react';
import { holidayDates, monDay, workdays } from '../../../shared/dates';
import { nextSprint } from '../model/nextSprint';
import { pl, sameName } from '../model/core';
import { api, ApiError } from '../state/api';
import { holidayYears, overridesOf } from '../state/holidays';
import { useStore } from '../state/hooks';
import { reloadCal } from '../state/planCal';
import { addSprint, deleteSprint, editSprint, type CapTable, type Pi, type Sprint } from '../state/sprints';
import { toast } from '../state/store';
import { DateField } from '../ui/DateField';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { FieldErr } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { dayRange } from './Ooo';

/** What is around the team's sprints on the page: all of them in date order, its PIs, whether the open plan is this
 * team's (or no team's), and today. */
export interface Team { all: readonly Sprint[]; pis: readonly Pi[]; ours: boolean; today: string }
/** A sprint's capacity table as it is now; without rows for someone who manages another team's sprints (#748), as they
 * may not read its capacity. */
export const capOf = (s: Sprint) => api<CapTable>('GET', '/api/capacity?sprint=' + s.id).catch((e: unknown) => {
  if (!(e instanceof ApiError) || e.status !== 404) throw e;
  return { sprint: s, ended: s.state === 'closed', can_edit: false, rows: [], totals: { planned_sp: 0, available_sp: 0, completed_sp: 0, flagged: 0, completed_n: 0, not_counted: 0 } } satisfies CapTable;
});

/** What Delete's question says around a sprint. Plans keep a sprint as a name on each task, so the server can't count
 * them: the page counts the plan it has open, unless that is another team's plan (ours, #849). */
export function useTies({ all, pis, ours, today }: Team): (s: Sprint) => SprintTies {
  const plan = useStore(s => (ours && s.cur ? s.plan.S : null));
  return s => {
    const pi = pis.find(p => p.id === s.pi_id), rest = all.filter(x => x.pi_id === s.pi_id && x.id !== s.id);
    const left = rest.length ? { start: rest.reduce((m, x) => (x.start < m ? x.start : m), rest[0]!.start), end: rest.reduce((m, x) => (x.end > m ? x.end : m), rest[0]!.end) } : null;
    return { today, pi: pi ? { name: pi.name, left } : null, tasks: plan?.items.filter(i => i.type === 'task' && i.sprint === s.name).length ?? 0, plan: plan?.title ?? '' };
  };
}

/** The question before a sprint is deleted. */
export function DelAsk({ s, text, err, busy, onDel, onClose }: { s: Sprint; text: string; err: string; busy: boolean; onDel: () => void; onClose: () => void }) {
  return <DialogShell open onClose={onClose} dismiss="backdrop" labelledBy="sp-del-h" onOpenAutoFocus={focusCancel} id="sp-del-dlg" className="sm">
    <h2 id="sp-del-h">{`Delete ${s.name}?`}</h2>
    <p>{text}</p>
    {err ? <p className="ferr" id="sp-del-err" role="alert">{err}</p> : null}
    <div className="btns"><button className="btn danger" type="button" id="sp-del-ok" disabled={busy} onClick={onDel}><Ico n="trash" />Delete sprint</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button></div>
  </DialogShell>;
}

/** sprint: the one to change; null: a new one, suggested from the last (#746). all: the team's sprints in date order.
 * ours: the open plan is this team's, or no team's. */
export function SprintForm({ sprint, team, all, pis, ours, cadence, today, onClose }: Team & { sprint: Sprint | null; team: number; cadence: boolean; onClose: () => void }) {
  // A new sprint follows the last one: the next name, as long, from the day after it.
  const [sug] = useState(() => sprint ?? nextSprint(all, today));
  const [name, setName] = useState(sug.name);
  const [label, setLabel] = useState(sprint?.label ?? '');
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [start, setStart] = useState(sug.start), [end, setEnd] = useState(sug.end);
  // nameErr and daysErr: the name's and the dates' refusals, under them (#588).
  const [err, setErr] = useState(''), [nameErr, setNameErr] = useState(''), [daysErr, setDaysErr] = useState(''), [busy, setBusy] = useState(false), ov = overridesOf(holidayYears.use());
  const [first] = useState({ name, label, goal, start, end }), dirty = name !== first.name || label !== first.label || goal !== first.goal || start !== first.start || end !== first.end;
  const wd = start && end && end >= start ? workdays(start, end, holidayDates(start, end, ov)) : null;
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await f(); reloadCal(); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  // asking: the sprint's capacity table as just read, while Delete's question is open (#582); it closes once the sprint
  // is gone, and a failure shows in it. Only a sprint in no PI that hasn't started, with no SP entered, no objectives
  // and no task of the open plan in it, goes without a question (#814).
  const [asking, setAsking] = useState<CapTable | null>(null);
  const ties = useTies({ all, pis, ours, today });
  const del = (s: Sprint) => run(async () => { const gone = await deleteSprint(s); setAsking(null); if (gone) toast(`Sprint "${s.name}" deleted.`) });
  const ask = async (s: Sprint) => {
    setBusy(true); setErr('');
    try { const t = await capOf(s); if (sprintGoes(t, ties(t.sprint))) setAsking(t); else await del(t.sprint) }
    catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const save = () => {
    if (!name.trim() || !start || !end) { setErr('Give the sprint a name, a first and a last day.'); return }
    // Tasks keep their sprint by name, so two of one name would be one sprint to them; a sprint is for working in.
    if (all.some(s => s.id !== sprint?.id && sameName(s.name, name))) { setNameErr(`${name.trim()} is already a sprint's name. Give this one its own: tasks keep their sprint by name.`); return }
    if (wd === 0) { setDaysErr('A sprint needs at least one working day; these dates have none.'); return }
    const f = { name: name.trim(), label: label.trim() || null, goal: goal.trim() || null, start, end };
    void run(() => (sprint ? editSprint(sprint, f) : addSprint(team, f)));
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="sp-dlg" labelledBy="sp-h" dismiss="form" dirty={dirty}>
    <h2 id="sp-h">{sprint ? `Change ${sprint.name}` : 'Add sprint'}</h2>
    <form onSubmit={e => { e.preventDefault(); save() }}>
      <div className="ooo-dates">
        <label className="field">Name<input id="sp-name" maxLength={80} value={name} onChange={e => { setName(e.target.value); setNameErr('') }}
          aria-invalid={nameErr ? true : undefined} aria-describedby={nameErr ? 'sp-name-err' : undefined} /><FieldErr id="sp-name-err" msg={nameErr} /></label>
        {/* A label leaves a repeating sprint the cadence's: only a name or date change makes it the PM's. */}
        <label className="field">Label<input id="sp-label" maxLength={60} placeholder="Optional, e.g. Payments" value={label} onChange={e => setLabel(e.target.value)} /></label>
      </div>
      <label className="field">Goal<input id="sp-goal" maxLength={200} placeholder="Optional: what the sprint should achieve, in one sentence" value={goal} onChange={e => setGoal(e.target.value)} /></label>
      <div className="ooo-dates">
        <DateField id="sp-start" label="First day" value={start} clearable={false} aria-invalid={daysErr ? true : undefined} aria-describedby={daysErr ? 'sp-days-err' : undefined} onChange={v => { setStart(v); setDaysErr(''); if (v && end && end < v) setEnd(v) }} />
        <DateField id="sp-end" label="Last day" value={end} min={start || undefined} clearable={false} aria-invalid={daysErr ? true : undefined} aria-describedby={daysErr ? 'sp-days-err' : undefined} onChange={v => { setEnd(v); setDaysErr('') }} />
      </div>
      <p className="hint" id="sp-days" aria-live="polite">{wd !== null ? `${pl(wd, 'working day')}: Monday to Friday, without holidays.` : 'Monday to Friday, without holidays.'} Sprints can't overlap.{sprint || !cadence ? '' : ' This team\'s sprints repeat, so one made here has to go where none of them is.'}</p>
      {sprint ? <p className="hint" id="sp-ren">A new name goes to every task in the team's plans, and to saved filters.</p> : null}
      <FieldErr id="sp-days-err" msg={daysErr} />
      {err && !asking ? <p className="ferr" id="sp-err" role="alert">{err}</p> : null}
      <div className="btns">
        {sprint ? <button type="button" className="btn danger" id="sp-del" disabled={busy} onClick={() => void ask(sprint)}><Ico n="trash" />Delete</button> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="sp-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="sp-save" disabled={busy}>{sprint ? 'Save' : 'Add'}</button>
      </div>
    </form>
    {asking ? <DelAsk s={asking.sprint} text={sprintGoes(asking, ties(asking.sprint))} err={err} busy={busy} onDel={() => void del(asking.sprint)} onClose={() => { setAsking(null); setErr('') }} /> : null}
  </DialogShell>;
}

/** What the page knows around a sprint, for Delete's question (#814): today; its PI's name and the first and last day
 * of the sprints that stay in it (left null: none stays; pi null: a PI the page hasn't loaded); and how many tasks of
 * the open plan, by its title, are planned into the sprint (0 with no plan open). */
interface SprintTies { today: string; pi: { name: string; left: { start: string; end: string } | null } | null; tasks: number; plan: string }

/** "It leaves PI 1, which then ends Jan 1 instead of Jan 15.": a PI's days span its sprints, so losing its first or last
 * one moves them. */
function leavesPi(s: Sprint, pi: NonNullable<SprintTies['pi']>) {
  const l = pi.left;
  if (!l) return `It leaves ${pi.name}, which then has no sprints and no dates.`;
  const moved = [s.start < l.start && `starts ${monDay(l.start)} instead of ${monDay(s.start)}`, s.end > l.end && `ends ${monDay(l.end)} instead of ${monDay(s.end)}`].filter(x => typeof x === 'string');
  return `It leaves ${pi.name}, which ${moved.length ? `then ${moved.join(' and ')}` : `keeps its dates, ${dayRange(l.start, l.end)}`}.`;
}

/** What deleting a sprint does (#582, #814): it deletes the planned SP someone entered, the completed SP, from which an
 * ended sprint's velocity is worked out, and its objectives; the suggested planned SP the page counts (they follow the
 * working days and aren't stored) go too; it leaves its PI, whose dates may move; and the open plan's tasks planned into
 * it keep its name. '' for a sprint that hasn't started, is in no PI and holds none of this bar suggested SP (every
 * sprint of a team with people shows those), so it goes without a question. */
export function sprintGoes(t: CapTable, x: SprintTies) {
  const s = t.sprint, sum = (k: 'planned_sp' | 'completed_sp') => t.rows.reduce((a, r) => a + (k === 'planned_sp' && r.planned_auto ? 0 : r[k] ?? 0), 0);
  const typed = t.rows.some(r => !r.planned_auto && r.planned_sp !== null), done = t.rows.some(r => r.completed_sp !== null), n = s.objectives;
  if (!typed && !done && !n && s.pi_id === null && s.state === 'planned' && !x.tasks) return '';
  const gone = [typed && `${sum('planned_sp')} planned SP`, done && `${sum('completed_sp')} completed SP`, n && pl(n, 'objective')].filter(x => typeof x === 'string');
  const one = gone.length === 1 && !typed && !done && n === 1, many = x.tasks !== 1, auto = t.rows.reduce((a, r) => a + (r.planned_auto && r.counted ? r.planned_sp ?? 0 : 0), 0);
  const say = [gone.length ? `Its ${gone.length > 1 ? `${gone.slice(0, -1).join(', ')} and ${gone.at(-1)}` : gone[0]} ${one ? 'is' : 'are'} deleted with it.` : '',
    auto ? `${typed ? 'The other' : 'Its'} ${auto} planned SP, suggested from its working days, go with it.` : '',
    t.ended && done ? 'The team\'s velocity is worked out from completed SP, so it changes.' : '',
    s.pi_id === null ? '' : x.pi ? leavesPi(s, x.pi) : 'It leaves its PI.',
    x.tasks ? `${pl(x.tasks, 'task')} in ${x.plan} ${many ? 'are' : 'is'} planned into it; ${many ? 'they keep' : 'it keeps'} the sprint's name.` : ''].filter(Boolean);
  // Started with nothing to name (nobody on the team, say): the question still has to say why it asks.
  return [...(say.length ? say : [t.ended ? 'This sprint has ended.' : 'This sprint has started.']), 'This can\'t be undone.'].join(' ');
}
