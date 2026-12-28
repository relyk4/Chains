// A GitLab-linked task's merge requests (#542): read from the server when the item opens, never stored in the plan.
import { useEffect, useState } from 'react';
import type { Plan } from '../model/types';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { store } from '../state/store';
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
  const [got, setGot] = useState<{ mrs: Mr[]; more: number } | null>(null), [failed, setFailed] = useState(''), [n, setN] = useState(0), mrs = got?.mrs;
  useEffect(() => {
    let gone = false;
    const live = () => !gone && store.get().cur?.id === pid;
    api<{ mrs: Mr[]; more: number }>('GET', `/api/plans/${encodeURIComponent(pid)}/sync/mrs?key=${encodeURIComponent(k)}`)
      .then(r => { if (live()) { setGot(r); onCount(r.mrs.length + r.more); setFailed('') } })
      .catch((e: unknown) => { if (live()) setFailed((e as Error).message) });
    return () => { gone = true };
  }, [pid, k, n, onCount]);
  const retry = () => { setFailed(''); setGot(null); onCount(0); setN(x => x + 1) };
  return <div data-mrs={k}>
    {failed ? <ErrorRetry onRetry={retry}>{failed}</ErrorRetry>
      : !mrs ? <Skeleton label="Loading merge requests" />
      : !mrs.length ? <Empty>No merge requests mention this issue.</Empty>
      : <><ul className="stack mr-list">{mrs.map(m => <li key={m.url} className="mr-row">
        <a className="lnk mr-t" href={m.url} rel="noreferrer noopener" target="_blank"><span className="mr-ref">{m.ref}</span>{' ' + m.title}</a>
        <span className={'chip ' + TONE[m.state]}>{SAY[m.state]}</span></li>)}</ul>
        {got.more ? <p className="hint">{`And ${got.more} more in GitLab.`}</p> : null}</>}
  </div>;
}
