// Complete sprint (#747), one dialog for the Backlog and the sprint report: what is done and what isn't, and where the
// unfinished items of the open plan go. For a team that closes its sprints by hand (closes) it closes the sprint too.
import { useState } from 'react';
import { monDay, today } from '../../../shared/dates';
import { hasEnded } from '../../../shared/sprintstate';
import { pl } from '../model/core';
import { completeSprint, completeText, sprintReport } from '../model/sprintReport';
import type { Computed, Plan } from '../model/types';
import { usePlan, useStore } from '../state/hooks';
import { reloadCal } from '../state/planCal';
import { CHANGED_SAY, closeSprint, sprintNow, sprintsNow, sprintTitle, type Sprint } from '../state/sprints';
import { mutate, rehearse, store, toast, upToDate } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

export interface Completing { s: Sprint; all: readonly Sprint[]; closes: boolean; note: string }
interface P extends Completing { onClose: () => void; onReport?: () => void; onStart: (s: Sprint) => void }

export function CompleteDlg({ s: asked, all, closes, note, onClose, onReport, onStart }: P) {
  // Someone else's change refuses the close: the dialog then goes on with the sprints as they are now.
  const [s, setS] = useState(asked), [list, setList] = useState(all);
  const { S, C } = usePlan(), day = today(), openIn = (l: readonly Sprint[]) => l.filter(x => x.id !== s.id && !hasEnded(x, day)), open = openIn(list), next = open.find(x => x.start > s.start);
  // The picked sprint by its id, since its name may change meanwhile; null: the backlog.
  const [to, setTo] = useState(next?.id ?? null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const { done, notDone } = sprintReport(s.name, null, S, undefined, C), n = notDone.length;
  const others = useStore(st => st.plans.filter(p => p.team === s.team_id && p.id !== st.cur?.id && !p.archived).length);
  /** Everything that could stop the move comes before the close, so a refusal changes nothing. Returns why not. */
  const run = async (): Promise<string | null> => {
    const pid = store.get().cur?.id, here = () => store.get().cur?.id === pid;
    if (!await upToDate()) return 'Your last changes to this plan aren\'t saved yet, so nothing was done. Try again once they are.';
    const now = await sprintsNow(s.team_id), target = to === null ? null : openIn(now).find(x => x.id === to);
    setList(now);
    if (target === undefined) { setTo(null); return 'The sprint you picked has ended or was deleted, so nothing was done. Pick where the unfinished tasks go.' }
    if (!here()) return 'Another plan is open now, so nothing was done.';
    const move = (P: Plan, D: Computed) => completeSprint(P, D, s.name, target?.name ?? null), { r: count, no } = rehearse(move);
    if (no) return `${no} Nothing was changed.${closes ? ' Close sprint, in the sprint\'s ⋯ menu, closes it and leaves its tasks in it.' : ''}`;
    if (closes && !await closeSprint(s)) { reloadCal(); setS(await sprintNow(s.id)); return CHANGED_SAY }
    const moved = count && here() ? mutate(move) : 0;
    if (closes) reloadCal();
    const after = openIn(now).find(x => x.start > s.start), start = closes && after?.state === 'planned' && !after.tracker ? after : null;
    toast([closes ? `${s.name} closed.` : '', moved ? `${pl(moved, 'unfinished item')} moved to ${target?.name ?? 'the backlog'}.` : count ? 'Its unfinished items weren\'t moved.' : ''].filter(Boolean).join(' '), start ? { label: `Start ${start.name}`, run: () => onStart(start) } : undefined);
    onClose();
    return null;
  };
  const go = async () => {
    setBusy(true); setErr('');
    const no = await run().catch((e: unknown) => (e as Error).message);
    if (no) { setErr(no); setBusy(false) }
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="sprep-dlg" labelledBy="sprep-dlg-h" dismiss="form">
    <h2 id="sprep-dlg-h">{`Complete ${sprintTitle(s)}`}</h2>
    <p id="sprep-dlg-sum">{completeText(done, notDone)}</p>
    {n ? <>
      <ul className="cs-left" aria-label="Not done">{notDone.map(r => <li key={r.id} data-left={r.id}><span className="cs-n">{r.name}</span><span className="muted">{[r.note, r.sp ? `${r.sp} SP` : ''].filter(Boolean).join(' · ')}</span></li>)}</ul>
      <label className="field" id="sprep-to-l">Move unfinished tasks to
        <Select id="sprep-to" aria-labelledby="sprep-to-l" value={to === null ? '' : String(to)} onChange={v => setTo(v ? +v : null)} options={[...open.map(x => ({ v: String(x.id), l: sprintTitle(x) })), { v: '', l: 'Backlog' }]} /></label></> : null}
    <p className="hint">{[closes ? (day < s.end ? `The sprint closes today instead of ${monDay(s.end)}.` : 'The sprint closes.') : '', done.length ? 'Done tasks stay in it.' : '',
      n ? `One Undo puts the tasks back${closes ? '; the sprint stays closed until you reopen it' : ''}.` : '', note].filter(Boolean).join(' ')}</p>
    {others ? <p className="cal-note" id="sprep-others"><Ico n="info" /><span>{`Only this plan's tasks move. The team has ${pl(others, 'other plan')}; unfinished tasks there stay in the sprint.`}</span></p> : null}
    {onReport ? <p><button type="button" className="btn sm quiet" id="sprep-open" onClick={() => { onClose(); onReport() }}><Ico n="list-checks" />Open the sprint report</button></p> : null}
    {err ? <p className="ferr" id="sprep-err" role="alert">{err}</p> : null}
    <div className="btns"><span className="grow"></span><button type="button" className="btn" id="sprep-cancel" onClick={onClose}>Cancel</button>
      <button type="button" className="btn pri" id="sprep-go" disabled={busy} onClick={() => void go()}><Ico n="check" />{closes ? 'Complete sprint' : `Move ${pl(n, 'item')}`}</button></div>
  </DialogShell>;
}
