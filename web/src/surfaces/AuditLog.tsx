// Settings > Audit log (#420, decision 150), admins only: who changed a module, an integration, someone's role or team,
// a team, or a plan's access or team, and when, newest first, a page at a time. The server keeps the newest entries.
import { useEffect, useRef, useState } from 'react';
import { stampDay } from '../../../shared/dates';
import { api } from '../state/api';
import { ago, toast } from '../state/store';
import { ROLE_LABEL, type Role } from '../state/team';
import { Empty, Skeleton } from '../ui/parts';
import { Ico } from '../ui/Icon';

interface Entry { id: number; at: number; who: string; action: string; target: string; plan?: { id: string; name: string | null }; before: string; after: string }
interface Page { entries: Entry[]; total: number; offset: number; limit: number }

const WHAT: Record<string, string> = {
  module: 'Module', module_option: 'Module option', integration: 'Integration', role: 'Role', person_team: 'Team of a person',
  privs: 'Privileges', team_add: 'Team added', team_rename: 'Team renamed', team_map: 'Team sign-in groups', team_delete: 'Team deleted',
  plan_access: 'Plan access', plan_team: 'Plan team', plan_delete: 'Plan deleted',
  team_restore: 'People and teams restored', list_settings: 'People list settings', plan_owner: 'Plan owner',
  scenario_apply: 'Scenario applied', scenario_discard: 'Scenario discarded', person_add: 'Person added', password: 'Password', setup: 'First admin set up', module_access: 'Who may use a module',
  token_add: 'Access token made', token_revoke: 'Access token revoked',
};
/** A role as the rest of the page writes it: entries keep the stored key, alone or first in a person added. */
const roles = (e: Entry, s: string) => e.action === 'role' || e.action === 'person_add' ? s.replace(/^(admin|pm|member)\b/, k => ROLE_LABEL[k as Role]) : s;
const change = (e: Entry) => [e.before, e.after].filter(Boolean).map(s => roles(e, s)).join(' → ');
const PAGE = 50;

export function AuditLog() {
  const [list, setList] = useState<Entry[] | null>(null), [total, setTotal] = useState(0), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null);
  // seq tags each load so a late reply can't land over a newer one; shown is how many entries are on screen.
  const seq = useRef(0), inFlight = useRef(false), shown = useRef(0);
  useEffect(() => { shown.current = list?.length ?? 0 }, [list]);
  const load = async (offset: number) => {
    const n = ++seq.current; inFlight.current = true; setBusy(true);
    try {
      const p = await api<Page>('GET', `/api/audit?limit=${PAGE}&offset=${offset}`);
      if (n !== seq.current) return;
      setList(l => offset && l ? [...l, ...p.entries] : p.entries); setTotal(p.total);
    } catch (e) { if (n === seq.current) { toast.err('Couldn\'t load the audit log: ' + (e as Error).message); setList(l => l ?? []) } }
    finally { if (n === seq.current) { inFlight.current = false; setBusy(false) } }
  };
  // Settings is one long page, so changes made further up land while this stays mounted: it loads afresh each time it
  // scrolls into view (no polling), unless a load is under way or older pages are shown; Refresh reloads on demand.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') { void load(0); return }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !inFlight.current && shown.current <= PAGE) void load(0) });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const refresh = <div className="btns aud-bar"><button className="btn sm" id="aud-refresh" disabled={busy} onClick={() => void load(0)}><Ico n="reset" />Refresh</button></div>;
  return <div ref={box}>
    {!list ? <Skeleton label="Loading the audit log" />
      : !list.length ? <>{refresh}<Empty id="aud-none" icon="history">Nothing recorded yet.</Empty></>
        : <>
          {refresh}
          <table className="aud-t" id="aud-t">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr></thead>
            <tbody>{list.map(e => <tr key={e.id} data-aud={e.action}>
              <td data-tip={`${stampDay(e.at)}, ${new Date(e.at * 1000).toLocaleTimeString()}`}>{ago(e.at)}</td>
              <td>{e.who || 'Unknown'}</td>
              <td>{`${WHAT[e.action] ?? e.action}: ${e.plan?.name ?? e.target}`}</td>
              <td>{change(e)}</td>
            </tr>)}</tbody>
          </table>
          {list.length < total ? <div className="btns"><button className="btn sm" id="aud-more" disabled={busy} onClick={() => void load(list.length)}>{`Show more (${total - list.length} older)`}</button></div> : null}
        </>}
  </div>;
}
