// The question before something is deleted or ended (docs/DESIGN.md, Dialog). Render it while it is asked. Enter as it
// opens cancels (#816); it closes once `run` is done, and stays open with the reason when `run` fails.
import { useRef, useState, type ReactNode } from 'react';
import { toast } from '../state/store';
import { DialogShell, focusCancel } from './Dialog';
import { Ico } from './Icon';

/** id: the start of every id in it: -dlg, -h, -err and, unless okId says another, -ok. children: what goes and what stays. */
export function Confirm({ id, okId = id + '-ok', title, icon, ok, danger, run, onClose, children }: {
  id: string; okId?: string; title: string; icon?: string; ok: string; danger?: boolean; run: () => Promise<unknown>; onClose: () => void; children: ReactNode;
}) {
  const no = useRef<HTMLButtonElement>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = () => {
    setBusy(true); setErr('');
    // Closed while it ran (no.current is gone): another question may be open by now, and a failure still has to be said.
    run().then(() => { if (no.current) onClose() }, (e: Error) => {
      if (!no.current) { toast(e.message); return }
      setErr(e.message); setBusy(false); no.current.focus(); // the pressed button was off meanwhile and lost the focus
    });
  };
  return <DialogShell open onClose={onClose} dismiss="backdrop" labelledBy={id + '-h'} id={id + '-dlg'} className="sm" onOpenAutoFocus={focusCancel}>
    <h2 id={id + '-h'}>{title}</h2>
    {children}
    {err ? <p className="ferr" id={id + '-err'} role="alert">{err}</p> : null}
    <div className="btns"><button type="button" className={'btn ' + (danger ? 'danger' : 'pri')} id={okId} disabled={busy} onClick={go}>{icon ? <Ico n={icon} /> : null}{ok}</button>
      <button type="button" className="btn" ref={no} onClick={onClose}>Cancel</button></div>
  </DialogShell>;
}
