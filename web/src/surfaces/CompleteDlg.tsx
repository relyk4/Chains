// Complete sprint (#747), one dialog for the Backlog and the sprint report: what is done and what isn't, and where the
// unfinished items of the open plan go. For a team that closes its sprints by hand (closes) it closes the sprint too.
import { useState } from 'react';
import { monDay, today } from '../../../shared/dates';
import { hasEnded } from '../../../shared/sprintstate';
import { pl } from '../model/core';
import { completeSprint, completeText, sprintReport } from '../model/sprintReport';
import { usePlan, useStore } from '../state/hooks';
import { reloadCal } from '../state/planCal';
import { CHANGED_SAY, closeSprint, sprintNow, sprintTitle, type Sprint } from '../state/sprints';
import { mutate, onThisPlan, toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

export interface Completing { s: Sprint; all: readonly Sprint[]; closes: boolean; note: string }
interface P extends Completing { onClose: () => void; onReport?: () => void; onStart: (s: Sprint) => void }

export function CompleteDlg({ s: asked, all, closes, note, onClose, onReport, onStart }: P) {
  // Someone else's change refuses the close: the dialog then goes on with the sprint as it is now.
  const [s, setS] = useState(asked);
  const { S, C } = usePlan(), day = today(), open = all.filter(x => x.id !== s.id && !hasEnded(x, day)), next = open.find(x => x.start > s.start);
  const [to, setTo] = useState(next?.name ?? ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const { done, notDone } = sprintReport(s.name, null, S, undefined, C), n = notDone.length;
  const others = useStore(st => st.plans.filter(p => p.team === s.team_id && p.id !== st.cur?.id && !p.archived).length);
  // The close comes first: refused, it leaves the plan as it was, and the report's last version is from before the move.
  const go = async () => {
    const move = onThisPlan(() => { if (n) mutate((P, D) => completeSprint(P, D, s.name, to || null)) });
    setBusy(true); setErr('');
    try {
      if (closes && !await closeSprint(s)) { reloadCal(); setS(await sprintNow(s.id)); setErr(CHANGED_SAY); setBusy(false); return }
    } catch (e) { setErr((e as Error).message); setBusy(false); return }
    move();
    if (closes) reloadCal();
    const start = closes && next?.state === 'planned' && !next.tracker ? next : null;
    toast([closes ? `${s.name} closed.` : '', n ? `${pl(n, 'unfinished item')} moved to ${to || 'the backlog'}.` : ''].filter(Boolean).join(' '), start ? { label: `Start ${start.name}`, run: () => onStart(start) } : undefined);
    onClose();
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="sprep-dlg" labelledBy="sprep-dlg-h" dismiss="form">
    <h2 id="sprep-dlg-h">{`Complete ${sprintTitle(s)}`}</h2>
    <p id="sprep-dlg-sum">{completeText(done, notDone)}</p>
    {n ? <>
      <ul className="cs-left" aria-label="Not done">{notDone.map(r => <li key={r.id} data-left={r.id}><span className="cs-n">{r.name}</span><span className="muted">{[r.note, r.sp ? `${r.sp} SP` : ''].filter(Boolean).join(' · ')}</span></li>)}</ul>
      <label className="field" id="sprep-to-l">Move unfinished tasks to
        <Select id="sprep-to" aria-labelledby="sprep-to-l" value={to} onChange={setTo} options={[...open.map(x => ({ v: x.name, l: sprintTitle(x) })), { v: '', l: 'Backlog' }]} /></label></> : null}
    <p className="hint">{[closes ? (day < s.end ? `The sprint closes today instead of ${monDay(s.end)}.` : 'The sprint closes.') : '', done.length ? 'Done tasks stay in it.' : '',
      n ? `One Undo puts the tasks back${closes ? '; the sprint stays closed until you reopen it' : ''}.` : '', note].filter(Boolean).join(' ')}</p>
    {others ? <p className="cal-note" id="sprep-others"><Ico n="info" /><span>{`Only this plan's tasks move. The team has ${pl(others, 'other plan')}; unfinished tasks there stay in the sprint.`}</span></p> : null}
    {onReport ? <p><button type="button" className="btn sm quiet" id="sprep-open" onClick={() => { onClose(); onReport() }}><Ico n="list-checks" />Open the sprint report</button></p> : null}
    {err ? <p className="ferr" id="sprep-err" role="alert">{err}</p> : null}
    <div className="btns"><span className="grow"></span><button type="button" className="btn" id="sprep-cancel" onClick={onClose}>Cancel</button>
      <button type="button" className="btn pri" id="sprep-go" disabled={busy} onClick={() => void go()}><Ico n="check" />{closes ? 'Complete sprint' : `Move ${pl(n, 'item')}`}</button></div>
  </DialogShell>;
}
