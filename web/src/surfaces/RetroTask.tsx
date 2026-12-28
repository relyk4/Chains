// Make a retro action a plan task (#329): pick the plan and the feature it goes under, and an owner. The server adds
// the task through the normal plan save, so the plan's History shows it; the toast offers Undo.
import { useState, type FormEvent } from 'react';
import { makeTask, type Card } from '../state/retro';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { LoadState } from '../ui/parts';
import { PlanField, useEditPlan, usePickedPlan } from './planPick';

export function TaskDialog({ card, onClose }: { card: Card | null; onClose: () => void }) {
  return <DialogShell open={!!card} onClose={onClose} dismiss="backdrop" labelledBy="rt-tk-h" id="rt-tk">
    {card ? <TaskForm key={card.id} card={card} onClose={onClose} /> : null}
  </DialogShell>;
}

function TaskForm({ card, onClose }: { card: Card; onClose: () => void }) {
  const p = useEditPlan(), from = usePickedPlan(p.plan), [feat, setFeat] = useState(''), [owner, setOwner] = useState(card.owner), [busy, setBusy] = useState(false);
  const list = from.data?.items.filter(i => i.type === 'feat'), pick = list?.some(f => f.id === feat) ? feat : list?.[0]?.id ?? '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !pick) return;
    setBusy(true);
    void makeTask(card.id, { plan: p.plan, feature: pick, owner: owner.trim() }, p.name).then(ok => { setBusy(false); if (ok) onClose() });
  };
  return <form onSubmit={submit}>
    <h2 id="rt-tk-h">Make a plan task</h2>
    <p>{card.text}</p>
    <PlanField id="rt-tk-plan" pick={p} />
    <label className="field">Feature
      {list && !list.length ? <span className="hint" id="rt-tk-none">That plan has no features yet.</span>
        : <Select id="rt-tk-feat" value={pick} disabled={!list} options={(list ?? []).map(f => ({ v: f.id, l: f.name || 'Untitled feature' }))} onChange={setFeat} />}
    </label>
    {from.err ? <LoadState of={from} what="that plan" /> : null}
    <label className="field">Owner
      <input id="rt-tk-owner" maxLength={80} value={owner} placeholder="Optional" onChange={e => setOwner(e.target.value)} />
    </label>
    <div className="btns">
      <button className="btn pri" id="rt-tk-ok" type="submit" disabled={busy || !pick}><Ico n="plus" />Add task</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
