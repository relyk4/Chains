// A GitLab-linked task's merge requests (#542): read from the server when the item opens, never stored in the plan.
import { useEffect, useState } from 'react';
import type { Plan } from '../model/types';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import { store } from '../state/store';
import { Empty, ErrorRetry, Section, Skeleton } from '../ui/parts';

interface Mr { ref: string; title: string; state: 'opened' | 'merged' | 'closed' | 'locked'; url: string; merged_at: string | null }
const TONE: Record<Mr['state'], string> = { opened: 'doing', merged: 'ok', closed: '', locked: '' };
const SAY: Record<Mr['state'], string> = { opened: 'Open', merged: 'Merged', closed: 'Closed', locked: 'Locked' };
const GL_KEY = /^[\w.-]+(?:\/[\w.-]+)+#\d{1,9}$/;

/** Has merge requests to show: on a plan linked to GitLab, an item whose key is a GitLab issue (group/project#iid). */
export const hasMrs = (S: Plan, itemKey: string) => S.sync?.int === 'gitlab' && GL_KEY.test(itemKey.trim());
/** bare: inside a section that has its own heading (an item's page). */
export function ItemMrs({ itemKey, bare }: { itemKey: string; bare?: boolean }) {
  const pid = useStore(s => s.cur?.id), on = useStore(s => hasMrs(s.plan.S, itemKey)), key = itemKey.trim();
  if (!pid || !on) return null;
  return <MrList key={pid + ':' + key} pid={pid} k={key} bare={bare} />;
}

function MrList({ pid, k, bare }: { pid: string; k: string; bare?: boolean }) {
  const [mrs, setMrs] = useState<Mr[] | null>(null), [failed, setFailed] = useState(''), [n, setN] = useState(0);
  useEffect(() => {
    let gone = false;
    const live = () => !gone && store.get().cur?.id === pid;
    api<{ mrs: Mr[] }>('GET', `/api/plans/${encodeURIComponent(pid)}/sync/mrs?key=${encodeURIComponent(k)}`)
      .then(r => { if (live()) { setMrs(r.mrs); setFailed('') } })
      .catch((e: unknown) => { if (live()) setFailed((e as Error).message) });
    return () => { gone = true };
  }, [pid, k, n]);
  const retry = () => { setFailed(''); setMrs(null); setN(x => x + 1) };
  const body = failed ? <ErrorRetry onRetry={retry}>{failed}</ErrorRetry>
    : !mrs ? <Skeleton label="Loading merge requests" />
    : !mrs.length ? <Empty>No merge requests mention this issue.</Empty>
    : <ul className="mr-list">{mrs.map(m => <li key={m.url} className="mr-row">
        <a className="lnk mr-t" href={m.url} rel="noreferrer noopener" target="_blank"><span className="mr-ref">{m.ref}</span>{' ' + m.title}</a>
        <span className={'chip ' + TONE[m.state]}>{SAY[m.state]}</span></li>)}</ul>;
  return bare ? <div data-mrs={k}>{body}</div> : <Section title="Merge requests" count={mrs?.length || undefined} countLabel={`${mrs?.length} merge requests`} className="ed-mrs" data-mrs={k}>{body}</Section>;
}
