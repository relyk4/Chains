// Make a retro action a plan task (#329): pick the plan and the feature it goes under, and an owner. The server adds
// the task through the normal plan save, so the plan's History shows it; the toast offers Undo.
import { useEffect, useState, type FormEvent } from 'react';
import { norm } from '../model/core';
import { api, type PlanDoc } from '../state/api';
import { makeTask, type Card } from '../state/retro';
import { useStore } from '../state/hooks';
import { toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

interface Feat { id: string; name: string }

export function TaskDialog({ card, onClose }: { card: Card | null; onClose: () => void }) {
  return <DialogShell open={!!card} onClose={onClose} dismiss="backdrop" labelledBy="rt-tk-h" id="rt-tk">
    {card ? <TaskForm key={card.id} card={card} onClose={onClose} /> : null}
  </DialogShell>;
}

function TaskForm({ card, onClose }: { card: Card; onClose: () => void }) {
  const plans = useStore(s => s.plans), cur = useStore(s => s.cur?.id);
  const [plan, setPlan] = useState(cur && plans.some(p => p.id === cur) ? cur : plans[0]?.id ?? ''), [feats, setFeats] = useState<{ plan: string; list: Feat[] } | null>(null);
  const [feat, setFeat] = useState(''), [owner, setOwner] = useState(card.owner), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    api<PlanDoc>('GET', '/api/plans/' + encodeURIComponent(plan)).then(r => {
      if (!live) return;
      const items = norm(r.data)?.items ?? [];
      const list = items.filter(i => i.type === 'feat').map(i => ({ id: i.id, name: i.name || 'Untitled feature' }));
      setFeats({ plan, list });
      setFeat(list[0]?.id ?? '');
    }, (e: Error) => toast.err('Couldn\'t load that plan: ' + e.message));
    return () => { live = false };
  }, [plan]);
  const list = feats && feats.plan === plan ? feats.list : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !feat) return;
    setBusy(true);
    void makeTask(card.id, { plan, feature: feat, owner: owner.trim() }, plans.find(p => p.id === plan)?.name ?? 'the plan')
      .then(ok => { setBusy(false); if (ok) onClose() });
  };
  return <form onSubmit={submit}>
    <h2 id="rt-tk-h">Make a plan task</h2>
    <p>{card.text}</p>
    <label className="field">Plan
      <Select id="rt-tk-plan" value={plan} options={plans.map(p => ({ v: p.id, l: p.name }))} onChange={setPlan} />
    </label>
    <label className="field">Feature
      {list && !list.length ? <span className="hint" id="rt-tk-none">That plan has no features yet.</span>
        : <Select id="rt-tk-feat" value={feat} disabled={!list} options={(list ?? []).map(f => ({ v: f.id, l: f.name }))} onChange={setFeat} />}
    </label>
    <label className="field">Owner
      <input id="rt-tk-owner" maxLength={80} value={owner} placeholder="Optional" onChange={e => setOwner(e.target.value)} />
    </label>
    <div className="btns">
      <button className="btn pri" id="rt-tk-ok" type="submit" disabled={busy || !feat}><Ico n="plus" />Add task</button>
      <button className="btn" type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
