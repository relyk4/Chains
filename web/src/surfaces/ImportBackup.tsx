// Restoring a full backup in the Import dialog (#651): what the file holds, a box per plan to pick which to restore
// (plans already in the list flagged and left unticked), then Restore, which says what came back and what didn't.
import { useState } from 'react';
import { norm, pl } from '../model/core';
import { repairPlan } from '../model/importOwn';
import type { Plan } from '../model/types';
import { api, db } from '../state/api';
import { useStore } from '../state/hooks';
import { loadPeople } from '../state/team';
import { reloadPlans, setView, toast } from '../state/store';
import { CheckRow } from '../ui/controls';

/** fix: what the plan needed repaired to be usable (#652), '' for nothing. */
interface BackupPlan { key: number; name: string; data: Plan | null; fix: string }
/** A backup file read: when it was made (seconds), its plans (data null: it can't be read) and its team data. */
export interface Backup { at: number | null; plans: BackupPlan[]; team: unknown }

/** j as a full backup, each plan made whole by norm(); null when it isn't one (a plan file). */
export function readBackup(j: unknown): Backup | null {
  const o = j as { plans?: unknown; exported?: unknown; team_data?: unknown } | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.plans)) return null;
  const plans = o.plans.map((p: unknown, key): BackupPlan => {
    const x = (p && typeof p === 'object' ? p : {}) as { name?: unknown; data?: unknown }, data = norm(x.data || x);
    if (data) delete data.sample;
    return { key, name: (typeof x.name === 'string' && x.name) || data?.title || 'Untitled plan', data, fix: data ? repairPlan(data) : '' };
  });
  return { at: typeof o.exported === 'number' ? o.exported : null, plans, team: o.team_data ?? null };
}

/** A backup's people, teams and calendar data (#136), for an admin behind a sign-in; anyone else is told it was left
 * out. Returns the words for the toast. */
async function restoreTeam(td: unknown): Promise<string> {
  try {
    const r = await api<{ summary: string }>('POST', '/api/team/restore', { team_data: td });
    await loadPeople();
    return ` Team data: ${r.summary}.`;
  } catch (e) { return ` Its people, teams and calendar data were left out: ${(e as Error).message}.` }
}

const q = (s: string) => `"${s}"`;
/** What a restore did: how many of the backup's plans came back, which couldn't be read, and how many were left out. */
function restoredSay(done: number, total: number, bad: readonly string[], left: number) {
  return (done === total ? `Restored ${pl(done, 'plan')} from the backup.` : `Restored ${done} of ${pl(total, 'plan')} from the backup.`)
    + (bad.length ? ` ${bad.map(q).join(', ')} could not be read.` : '') + (left ? ` ${pl(left, 'plan')} left out, as you chose.` : '');
}

/** The backup's plans to pick from, and Restore. say: the dialog's message line, for a restore the server stops. */
export function BackupPick({ bk, say }: { bk: Backup; say: (m: string) => void }) {
  const have = useStore(s => s.plans), names = new Set(have.map(p => p.name));
  // A plan already in the list starts unticked, so restoring the same backup twice doesn't make every plan twice.
  const [on, setOn] = useState(() => new Set(bk.plans.filter(p => p.data && !names.has(p.name)).map(p => p.key))), [busy, setBusy] = useState(false);
  const [withTeam, setWithTeam] = useState(!!bk.team);
  const ok = bk.plans.filter(p => p.data), bad = bk.plans.filter(p => !p.data), pick = ok.filter(p => on.has(p.key));
  const tick = (k: number, v: boolean) => setOn(s => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n });
  const when = bk.at ? ` of ${new Date(bk.at * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : '';
  const go = async () => {
    setBusy(true); let done = 0, err = '';
    try { for (const p of pick) { await db.create(p.name, p.data); done++ } } catch (e) { err = (e as Error).message }
    await reloadPlans().catch((e: Error) => toast('Could not load the plan list again: ' + e.message));
    if (err) { setBusy(false); say(`Restored ${done} of ${pl(pick.length, 'plan')}, then the server refused one: ${err}`); return }
    const team = bk.team && withTeam ? await restoreTeam(bk.team) : '';
    setView({ importOpen: false }); toast(restoredSay(done, bk.plans.length, bad.map(p => p.name), ok.length - done) + team);
  };
  return <>
    <div id="impbk">
      <p className="dsay" id="impbk-say">{`A backup${when} with ${pl(bk.plans.length, 'plan')}${bk.team ? ', and people, teams and calendar data' : ''}. Check what to restore: each plan comes back as a new plan.`}</p>
      {bk.plans.map(p => <CheckRow key={p.key} cls={'pk' + (p.data ? '' : ' off')} data-bk={p.key} checked={on.has(p.key) && !!p.data} disabled={!p.data || busy} onChange={v => tick(p.key, v)}
        inner={<><span className="nm">{p.name}</span>{!p.data ? <span className="muted">Can't be read, so it can't be restored.</span>
          : names.has(p.name) ? <span className="muted">Already in your plans: restoring it makes a second one.</span> : null}
        {p.fix ? <span className="muted">{`Repaired: ${p.fix}.`}</span> : null}</>} />)}
      {bk.team ? <CheckRow cls="pk" id="impbk-team" checked={withTeam} disabled={busy} onChange={setWithTeam}
        inner={<><span className="nm">People, teams and calendar data</span><span className="muted">Matched with what is here, not doubled. Admins only.</span></>} /> : null}
    </div>
    <div className="btns"><button className="btn pri" id="impgo" disabled={!(pick.length || bk.team && withTeam) || busy} onClick={() => void go()}>{pick.length ? `Restore ${pl(pick.length, 'plan')}` : 'Restore'}</button>
      <button className="btn" id="impclose" onClick={() => setView({ importOpen: false })}>Cancel</button></div>
  </>;
}
