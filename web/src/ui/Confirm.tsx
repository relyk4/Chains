// The question before something is deleted or ended (docs/DESIGN.md, Dialog). Render it while it is asked. Enter as it
// opens cancels (#816); it closes once `run` is done, and stays open with the reason when `run` fails.
import { useRef, useState, type ReactNode } from 'react';
import { toast } from '../state/store';
import { DialogShell, focusCancel } from './Dialog';
import { Ico } from './Icon';

/** An Enter still held from the press that opened or closed a question would go on to press what has the focus next:
 * Cancel, the menu's button behind it, then the menu's first item. Until the next press, repeats do nothing. */
let holding = false;
document.addEventListener('keydown', e => { if (!e.repeat) holding = false; else if (holding) { e.preventDefault(); e.stopPropagation() } }, true);
// The same for the press itself: a list's choice is picked on keydown, and its keypress lands on Cancel (#1030).
document.addEventListener('keypress', e => { if (holding) e.preventDefault() }, true);

/** id: the start of every id in it: -dlg, -h, -err and, unless okId says another, -ok. children: what goes and what stays. */
export function Confirm({ id, okId = id + '-ok', title, icon, ok, danger, run, onClose, children }: {
  id: string; okId?: string; title: string; icon?: string; ok: string; danger?: boolean; run: () => Promise<unknown>; onClose: () => void; children: ReactNode;
}) {
  const no = useRef<HTMLButtonElement>(null), closed = useRef(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  // Once: the caller may be asking something else by the time `run` is done, or may have gone and taken this with it.
  const close = () => { if (closed.current) return; closed.current = holding = true; onClose() };
  const go = () => {
    setBusy(true); setErr('');
    run().then(close, (e: Error) => {
      if (!no.current) { toast.err(e.message); close(); return }
      setErr(e.message); setBusy(false); no.current.focus(); // the pressed button was off meanwhile and lost the focus
    });
  };
  return <DialogShell open onClose={close} dismiss="backdrop" labelledBy={id + '-h'} id={id + '-dlg'} className="sm" onOpenAutoFocus={e => { holding = true; focusCancel(e) }}>
    <h2 id={id + '-h'}>{title}</h2>
    {children}
    {err ? <p className="ferr" id={id + '-err'} role="alert">{err}</p> : null}
    <div className="btns"><button type="button" className={'btn ' + (danger ? 'danger' : 'pri')} id={okId} disabled={busy} onClick={go}>{icon ? <Ico n={icon} /> : null}{ok}</button>
      <button type="button" className="btn" ref={no} onClick={close}>Cancel</button></div>
  </DialogShell>;
}
