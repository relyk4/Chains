// Deleting an archived plan for good (#642): asked for from its row in the archived list, that row's menu, or More while
// it is open; one confirmation for all three.
import { useRef, useState } from 'react';
import { cell } from '../state/cell';
import { deletePlan } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';

/** The archived plan being asked about. */
export const planDelAsk = cell<{ id: string; name: string } | null>(null);

export function DeletePlan() {
  const p = planDelAsk.use(), no = useRef<HTMLButtonElement>(null), back = useBack(() => no.current), [busy, setBusy] = useState(false), [bad, setBad] = useState('');
  const close = () => { setBad(''); planDelAsk.set(null) };
  const del = async () => {
    if (!p) return;
    setBusy(true); setBad(''); const why = await deletePlan(p.id, p.name); setBusy(false);
    // The pressed button was off meanwhile and lost the focus: it goes to Cancel, as when the question opened.
    if (why) { setBad(why); no.current?.focus() } else close();
  };
  return <DialogShell open={!!p} onClose={close} id="pdel-dlg" labelledBy="pdel-h" describedBy="pdel-p" dismiss="backdrop" className="sm"
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
    <h2 id="pdel-h">{`Delete “${p?.name ?? ''}” for good?`}</h2>
    <p id="pdel-p">Its versions, history, scenarios and saved status reports go with it, and so do its comments, files, followers and Inbox entries. This can't be undone.</p>
    {bad ? <p className="ferr" id="pdel-err" role="alert">{bad}</p> : null}
    <div className="btns">
      <button className="btn danger" id="pdel-yes" disabled={busy} onClick={() => void del()}><Ico n="trash" />Delete for good</button>
      <button className="btn" id="pdel-no" ref={no} onClick={close}>Cancel</button>
    </div>
  </DialogShell>;
}
