// A GitLab-linked task's merge requests (#542): read from the server when the item opens, never stored in the plan.
import { useEffect } from 'react';
import type { Plan } from '../model/types';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { useLoad } from '../state/useLoad';
import { Empty, ErrorRetry, Skeleton } from '../ui/parts';

interface Mr { ref: string; title: string; state: 'opened' | 'merged' | 'closed' | 'locked'; url: string; merged_at: string | null }
const TONE: Record<Mr['state'], string> = { opened: 'doing', merged: 'ok', closed: '', locked: '' };
const SAY: Record<Mr['state'], string> = { opened: 'Open', merged: 'Merged', closed: 'Closed', locked: 'Locked' };
const GL_KEY = /^[\w.-]+(?:\/[\w.-]+)+#\d{1,9}$/;

/** Can this key have merge requests: a plan linked to GitLab, and a GitLab issue's key (group/project#iid). */
export const hasMrs = (S: Plan, itemKey: string) => S.sync?.int === 'gitlab' && GL_KEY.test(itemKey.trim());
/** The open plan's id when this key can have merge requests. */
export function useMrPlan(itemKey: string): string | null {
  const pid = useStore(s => s.cur?.id), on = useStore(s => hasMrs(s.plan.S, itemKey));
  return pid && on ? pid : null;
}

/** The list itself. onCount: how many there are, the ones past the server's limit included. */
export function ItemMrs({ pid, k, onCount }: { pid: string; k: string; onCount: (n: number) => void }) {
  const got = useLoad(`${pid}:${k}`, () => api<{ mrs: Mr[]; more: number }>('GET', `/api/plans/${encodeURIComponent(pid)}/sync/mrs?key=${encodeURIComponent(k)}`)), mrs = got.data?.mrs, more = got.data?.more ?? 0;
  useEffect(() => { if (mrs) onCount(mrs.length + more) }, [mrs, more, onCount]);
  return <div data-mrs={k}>
    {got.err ? <ErrorRetry busy={got.busy} onRetry={got.retry}>{got.err}</ErrorRetry>
      : !mrs ? <Skeleton label="Loading merge requests" />
      : !mrs.length ? <Empty>No merge requests mention this issue.</Empty>
      : <><ul className="stack mr-list">{mrs.map(m => <li key={m.url} className="mr-row">
        <a className="lnk mr-t" href={m.url} rel="noreferrer noopener" target="_blank"><span className="mr-ref">{m.ref}</span>{' ' + m.title}</a>
        <span className={'chip ' + TONE[m.state]}>{SAY[m.state]}</span></li>)}</ul>
        {more ? <p className="hint">{`And ${more} more in GitLab.`}</p> : null}</>}
  </div>;
}
