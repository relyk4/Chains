// The Calendar's Workload tab (#411): for the team's sprints from the running one on, each person's story points
// assigned in the team's plans (the tasks whose sprint and owner are theirs) against the SP they have available after
// OOO, the Capacity tab's number. Read only; the server counts only plans you may view (GET /api/workload).
import { useEffect, useState } from 'react';
import { pl } from '../model/core';
import { round1 } from '../model/velocity';
import { api } from '../state/api';
import { calPick } from '../state/ooo';
import { sprints } from '../state/sprints';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Empty, Meter } from '../ui/parts';
import { dayRange } from './Ooo';

/** counted (#556): whether the sprint's team totals include them; muted when not. */
interface Cell { available_sp: number | null; planned_sp: number | null; counted: boolean; assigned_sp: number; tasks: number; done: number }
interface Load {
  team_id: number | null; plans: number;
  sprints: { id: number; name: string; title: string; start: string; end: string }[];
  people: { person_id: number; name: string; in_team: boolean; sprints: Cell[] }[];
  unassigned: Omit<Cell, 'available_sp' | 'planned_sp' | 'counted'>[];
}

/** The team's workload, asked again whenever the sprints change (their SP or OOO moved; the change counter, #135). */
function useLoad(): Load | string | null {
  const team = calPick.use().team, list = sprints.use();
  const [got, setGot] = useState<{ key: string; load: Load | string } | null>(null), key = `${team ?? ''}:${list?.team_id ?? ''}`;
  useEffect(() => {
    if (!list) return;
    let live = true;
    api<Load>('GET', '/api/workload' + (team === undefined || team === null ? '' : '?team=' + team))
      .then(load => { if (live) setGot({ key, load }) })
      .catch((e: Error) => { if (live) setGot({ key, load: 'Couldn\'t load the workload: ' + e.message }) });
    return () => { live = false };
  }, [key, team, list]);
  return got?.key === key ? got.load : null;
}

export function Workload() {
  const w = useLoad(), [how, setHow] = useState(false);
  if (!w) return <p className="muted">Loading the workload…</p>;
  if (typeof w === 'string') return <p className="ferr" id="wl-err" role="alert">{w}</p>;
  if (w.team_id === null) return <p className="hint">You are not on a team yet, so there is no workload to show.</p>;
  if (!w.sprints.length) return <p className="hint" id="wl-none">The team has no sprints from today on. Add them on the Capacity tab.</p>;
  if (!w.plans) return <Empty icon="info" title="No plans to count" id="wl-noplans" framed>
    {'Workload counts story points in the team\'s plans, and this team has none you can open. To give a plan a team, open the plan, then More › Plan settings › Team.'}
  </Empty>;
  return <section className="wl" aria-label="Workload">
    <p className="cal-note" id="wl-note"><Ico n="info" /><span>{`Assigned of available story points, from ${pl(w.plans, 'plan')} of the team you can open. `}
      <button type="button" className="lnk inl" id="wl-how" onClick={() => setHow(true)}>How it's counted</button></span></p>
    <div className="cap-scroll"><table className="cap-t wl-t cal-stack" id="wl-table" aria-label="Assigned and available SP per person and sprint">
      <thead><tr><th scope="col" className="cap-who">Person</th>{w.sprints.map(s => <th key={s.id} scope="col" data-tip={dayRange(s.start, s.end)}>{s.title}</th>)}</tr></thead>
      <tbody>
        {w.people.map(p => <tr key={p.person_id} data-person={p.person_id}>
          <th scope="row" className="cap-who"><span className="cap-nm" data-tip={p.name} data-tipcut>{p.name}</span></th>
          {p.sprints.map((c, i) => <WlCell key={w.sprints[i]!.id} c={c} sprint={w.sprints[i]!.title} />)}
        </tr>)}
        <tr className="wl-un"><th scope="row" className="cap-who">No matching owner</th>
          {w.unassigned.map((c, i) => <td key={w.sprints[i]!.id} data-l={w.sprints[i]!.title}>{c.tasks ? `${round1(c.assigned_sp)} SP · ${pl(c.tasks, 'task')}` : '–'}</td>)}</tr>
      </tbody>
    </table></div>
    <DialogShell open={how} onClose={() => setHow(false)} className="ooo-dlg" id="wl-how-dlg" labelledBy="wl-how-h" dismiss="any">
      <h2 id="wl-how-h">How the workload is counted</h2>
      <p>{`Story points assigned in ${pl(w.plans, 'plan')} of the team you can open, against what each person has available after time off. A task counts for its owner in the sprint its Sprint field names.`}</p>
      <p>Each cell shows assigned of available SP; a highlighted cell is more than the person has. Available is each person's working days in the sprint less their PTO and Holiday days. Tasks whose owner matches nobody on the team are counted under No matching owner.</p>
      <div className="btns"><span className="grow"></span><button type="button" className="btn pri" onClick={() => setHow(false)}>Close</button></div>
    </DialogShell>
  </section>;
}

function WlCell({ c, sprint }: { c: Cell; sprint: string }) {
  const over = c.available_sp !== null && c.assigned_sp > c.available_sp;
  const tip = `${round1(c.assigned_sp)} SP assigned in ${pl(c.tasks, 'task')}${c.done ? ` (${c.done} done)` : ''}; ${c.available_sp === null ? 'no SP planned on Capacity' : `${c.available_sp} SP available`}${c.counted ? '' : '; not counted in the team\'s capacity'}`;
  return <td data-l={sprint} data-tip={tip} className={[over && 'wl-over', !c.counted && 'cap-nc'].filter(Boolean).join(' ') || undefined}>
    <span className="wl-n">{`${round1(c.assigned_sp)} / ${c.available_sp ?? '–'}`}</span>
    {c.available_sp ? <Meter className="wl-bar" value={c.assigned_sp} max={c.available_sp} tone={over ? 'late' : undefined} label={`${round1(c.assigned_sp)} of ${c.available_sp} SP assigned`} /> : null}
  </td>;
}
