// Signing out or switching person while the plan's last edits can't be saved asks before they are lost (#679).
import { useStore } from '../state/hooks';
import { leaveAsk } from '../state/signin';
import { DialogShell, focusCancel } from '../ui/Dialog';

export function LeaveUnsaved() {
  const a = leaveAsk.use(), title = useStore(s => s.plan.S.title), close = () => leaveAsk.set(null);
  return <DialogShell open={!!a} onClose={close} id="leave-dlg" labelledBy="leave-h" describedBy="leave-p" dismiss="backdrop" className="sm" onOpenAutoFocus={focusCancel}>
    <h2 id="leave-h">{`${a?.what ?? ''} without saving?`}</h2>
    <p id="leave-p">{`Your last changes to “${title || 'Untitled plan'}” couldn't be saved. If you go on now, they are lost.`}</p>
    <div className="btns">
      <button className="btn danger" type="button" id="leave-yes" onClick={() => { close(); a?.go() }}>{a?.what}</button>
      <button className="btn" type="button" onClick={close}>Cancel</button>
    </div>
  </DialogShell>;
}
