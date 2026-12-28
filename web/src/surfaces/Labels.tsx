// Labels on items (#382): the chips every view shows and the editor's field.
import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { labelColor, labKey, MAX_LABEL, MAX_LABELS, normLabels, planLabels } from '../model/labels';
import type { Item, Plan } from '../model/types';
import { mutate } from '../state/store';
import { palCss } from '../styles/palette';
import { Ico } from '../ui/Icon';

const lc = (l: string) => ({ '--lc': palCss(labelColor(l)) }) as CSSProperties;

/** An item's labels as coloured chips; nothing when it has none. */
export function LabelChips({ ls }: { ls: readonly string[] | undefined }) {
  return ls?.length ? <span className="labs">{ls.map(l => <span key={labKey(l)} className="chip lab" style={lc(l)}>{l}</span>)}</span> : null;
}

/** The editor's Labels: chips to remove, and a box that adds what's typed on Enter, comma or leaving it, suggesting the
 * plan's other labels. */
export function LabelsField({ S, it }: { S: Plan; it: Item }) {
  const [txt, setTxt] = useState(''), ls = it.labels ?? [], id = it.id, list = 'labs-' + id;
  const put = (next: string[]) => mutate(S => { const o = S.items.find(i => i.id === id); if (!o) return; const n = normLabels(next); if (n.length) o.labels = n; else delete o.labels });
  const add = () => { const t = txt.trim(); setTxt(''); if (t) put([...ls, ...t.split(',')]) };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() }
    // Esc drops the typed label; the next one closes the editor (#616).
    else if (e.key === 'Escape' && txt) { e.preventDefault(); setTxt('') }
    else if (e.key === 'Backspace' && !txt && ls.length) put(ls.slice(0, -1));
  };
  const mine = new Set(ls.map(labKey)), others = planLabels(S.items).filter(x => !mine.has(labKey(x.l)));
  return <div className="field">Labels
    <div className="labed">
      {ls.map(l => <span key={labKey(l)} className="chip lab" style={lc(l)}><span data-tip={l} data-tipcut="">{l}</span><button className="lnk bare" data-rmlab={l} aria-label={`Remove label ${l}`} onClick={() => put(ls.filter(x => x !== l))}><Ico n="x" /></button></span>)}
      {ls.length < MAX_LABELS ? <input id="f-labels" data-f="labels" value={txt} list={list} maxLength={MAX_LABEL} placeholder={ls.length ? 'Add' : 'e.g. backend'} autoComplete="off" aria-label="Add a label"
        onChange={e => setTxt(e.target.value)} onKeyDown={key} onBlur={add} /> : null}
      <datalist id={list}>{others.map(x => <option key={labKey(x.l)} value={x.l} />)}</datalist>
    </div></div>;
}
