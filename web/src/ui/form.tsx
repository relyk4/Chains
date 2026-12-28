// What forms that save share (docs/DESIGN.md, Dialog): being busy while one saves, why it failed, and the last row.
import { useState, type ReactNode } from 'react';

/** busy while `run` works, err why it failed; run is true when it went through. setErr: for what the form checks itself. */
export function useBusy() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await work(); return true } catch (e) { setErr((e as Error).message); return false } finally { setBusy(false) }
  };
  return { busy, err, setErr, run };
}

/** A form's error and its last row: what else it can do (children) at the left, then Cancel and the button that sends it.
 * id: the start of every id in it: -err, -cancel and, unless okId says another, -save. */
export function FormFoot({ id, okId = id + '-save', err, ok, off, onCancel, children }: {
  id: string; okId?: string; err?: string; ok: ReactNode; off?: boolean; onCancel: () => void; children?: ReactNode;
}) {
  return <>
    {err ? <p className="ferr" id={id + '-err'} role="alert">{err}</p> : null}
    <div className="btns">{children}<span className="grow"></span>
      <button type="button" className="btn" id={id + '-cancel'} onClick={onCancel}>Cancel</button>
      <button type="submit" className="btn pri" id={okId} disabled={off}>{ok}</button></div>
  </>;
}
