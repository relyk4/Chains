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
  const p = planDelAsk.use(), no = useRef<HTMLButtonElement>(null), back = useBack(() => no.current), [busy, setBusy] = useState(false);
  const close = () => planDelAsk.set(null);
  const del = async () => { if (!p) return; setBusy(true); await deletePlan(p.id, p.name); setBusy(false); close() };
  return <DialogShell open={!!p} onClose={close} id="pdel-dlg" labelledBy="pdel-h" describedBy="pdel-p" dismiss="backdrop" className="sm"
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
    <h2 id="pdel-h">{`Delete “${p?.name ?? ''}” for good?`}</h2>
    <p id="pdel-p">Its versions, history and scenarios go with it, and so do its comments and files. This can't be undone.</p>
    <div className="btns">
      <button className="btn danger" id="pdel-yes" disabled={busy} onClick={() => void del()}><Ico n="trash" />Delete for good</button>
      <button className="btn" id="pdel-no" ref={no} onClick={close}>Cancel</button>
    </div>
  </DialogShell>;
}
