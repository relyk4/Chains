// Decision log pieces (#330) shared by the log (Decisions.tsx) and the item editor, kept apart so the editor doesn't
// load the whole log page.
import { useCanEdit } from '../state/hooks';
import { DST } from '../model/core';
import type { Decision, DecStatus } from '../model/types';
import { addDecision, showDecisions } from '../state/decisions';
import { Ico } from '../ui/Icon';

export const decName = (d: Decision) => d.title.trim() || 'Untitled decision';
/** The status as a chip: Decided in the done colour, Superseded quiet. */
export const DecChip = ({ st }: { st: DecStatus }) => <i className={'chip log-st ' + st}>{DST[st]}</i>;

/** The item editor's Decisions section: the decisions linked to the item, each opening in the log, and New decision. */
export function ItemDecisions({ ds, id }: { ds: Decision[]; id: string }) {
  const edit = useCanEdit();
  return <>
    {ds.length ? <div className="ilist" id="f-decs">{ds.map(d => <span key={d.id} className="irow"><button className="lnk" data-dec-open={d.id} onClick={() => showDecisions(d.id)}>{decName(d)}</button><DecChip st={d.status} /></span>)}</div>
      : <p className="muted">No decisions linked yet.</p>}
    {edit ? <div className="btns"><button className="btn sm" id="f-dec-add" onClick={() => addDecision([id])}><Ico n="plus" />New decision</button></div> : null}
  </>;
}
