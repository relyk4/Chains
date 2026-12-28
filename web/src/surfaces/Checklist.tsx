// An item's checklist (#400): steps inside the item with a done box each. Not plan rows; scheduling ignores them.
import { useState } from 'react';
import { CHECK_LEN, CHECK_MAX, nid } from '../model/core';
import type { Item } from '../model/types';
import { beginEdit, mutate, soft } from '../state/store';
import { IconButton } from '../ui/controls';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';

/** Runs f on the item's checklist in a plan edit; an emptied list is removed, so the item stays as before. */
const edit = (id: string, f: (c: NonNullable<Item['check']>) => void, typing = false) => (typing ? soft : mutate)(S => {
  const it = S.items.find(i => i.id === id); if (!it) return; const c = it.check ?? []; f(c); if (c.length) it.check = c; else delete it.check;
});

/** Swaps step i with the one before or after it. */
const shift = (id: string, i: number, d: 1 | -1) => edit(id, l => { const a = l[i], b = l[i + d]; if (a && b) { l[i] = b; l[i + d] = a } });

/** add: the new step's field id, for a list shown beside the editor's (the Grid's). */
export function Checklist({ it, add: addId = 'f-ckadd' }: { it: Item; add?: string }) {
  const [txt, setTxt] = useState(''), cs = it.check ?? [], full = cs.length >= CHECK_MAX;
  const add = () => { const t = txt.trim(); if (!t || full) return; edit(it.id, c => { c.push({ id: nid(), t: t.slice(0, CHECK_LEN) }) }); setTxt('') };
  return <div className="ckl">
    {cs.length ? <ul>{cs.map((c, i) => <li key={c.id} className={c.done ? 'done' : undefined}>
      <Checkbox checked={!!c.done} aria-label={`Done: ${c.t || 'untitled step'}`} data-ck={c.id} onChange={v => edit(it.id, l => { const x = l.find(y => y.id === c.id); if (!x) return; if (v) x.done = true; else delete x.done })} />
      <input value={c.t} maxLength={CHECK_LEN} aria-label={`Checklist step ${i + 1}`} onFocus={beginEdit} onChange={e => { const v = e.target.value; edit(it.id, l => { const x = l.find(y => y.id === c.id); if (x) x.t = v }, true) }}
        // A step left with no words goes, as adding one without words does nothing (#616). Undo sees one change with the typing.
        onBlur={e => { if (!e.target.value.trim()) edit(it.id, l => { const x = l.findIndex(y => y.id === c.id); if (x >= 0) l.splice(x, 1) }, true) }} />
      {cs.length > 1 ? <><IconButton icon="chev-up" label="Move step up" className="sm" disabled={!i} onClick={() => shift(it.id, i, -1)} /><IconButton icon="chev-down" label="Move step down" className="sm" disabled={i === cs.length - 1} onClick={() => shift(it.id, i, 1)} /></> : null}
      <IconButton icon="trash" label="Remove step" className="sm" onClick={() => edit(it.id, l => { const x = l.findIndex(y => y.id === c.id); if (x >= 0) l.splice(x, 1) })} />
    </li>)}</ul> : null}
    <div className="ckl-add"><input id={addId} value={txt} maxLength={CHECK_LEN} disabled={full} placeholder={full ? `At most ${CHECK_MAX} steps` : 'Add a step and press Enter'} aria-label="New checklist step"
      onChange={e => setTxt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
      <button className="btn sm" data-act="ck-add" disabled={!txt.trim() || full} onClick={add}><Ico n="plus" />Add</button></div>
  </div>;
}
