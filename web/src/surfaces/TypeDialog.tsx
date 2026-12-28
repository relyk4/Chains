// Asks before a type change that drops or moves something (#565, decision 254): each value that goes, by name.
import { KIND } from '../model/core';
import type { Plan } from '../model/types';
import { setTypes, typeAsk, typePlan } from '../state/rowEdits';
import { DialogShell } from '../ui/Dialog';

/** Mounted once (Main). */
export function TypeHost({ S }: { S: Plan }) {
  const ask = typeAsk.use(), close = () => typeAsk.set(null);
  if (!ask) return null;
  const ps = typePlan(S, ask.ids, ask.to), can = ps.filter(p => !('no' in p.c)), kind = KIND[ask.to].toLowerCase(), one = ps.length === 1;
  const list = (h: string, pick: 'lost' | 'say') => {
    const rows = ps.flatMap(p => 'no' in p.c || !p.c[pick].length ? [] : one ? p.c[pick].map(t => ({ k: t, t })) : [{ k: p.id, t: `${p.name}: ${p.c[pick].join('; ')}` }]);
    return rows.length ? <><h3>{h}</h3><ul className="ty-l">{rows.map(r => <li key={r.k}>{r.t}</li>)}</ul></> : null;
  };
  const no = ps.flatMap(p => 'no' in p.c ? [{ k: p.id, t: `${p.name}: ${p.c.no}` }] : []);
  return <DialogShell open onClose={close} id="ty-dlg" labelledBy="ty-h" describedBy="ty-b" dismiss="backdrop">
    <h2 id="ty-h">{one ? `Change ${ps[0]!.name} to ${/^[aeio]/.test(kind) ? 'an' : 'a'} ${kind}?` : `Change ${can.length} items to ${kind}?`}</h2>
    <div id="ty-b">{list('This is removed', 'lost')}{list('This moves', 'say')}{no.length ? <><h3>These stay as they are</h3><ul className="ty-l">{no.map(r => <li key={r.k}>{r.t}</li>)}</ul></> : null}<p className="hint">{`${ask.more} Undo puts it all back.`.trim()}</p></div>
    <div className="btns"><button className="btn pri" id="ty-ok" disabled={!can.length} onClick={() => { close(); setTypes(ask.ids, ask.to) }}>Change type</button><button className="btn" id="ty-no" onClick={close}>Cancel</button></div>
  </DialogShell>;
}
