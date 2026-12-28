// The Activity section of an item's page (#754): comments, recorded changes, or both by time, with the comment box last.
// Comments need a sign-in, since they say who wrote them; without one only the change history shows.
import { useCanEdit } from '../state/hooks';
import { actTab, type ActTab } from '../state/itemPage';
import { Segmented } from '../ui/controls';
import { EditOnly } from './edparts';
import { ItemComments } from './ItemComments';
import { ChangeRow } from './ItemEditor';
import type { PageItem } from './itemSections';

const TABS: readonly { v: ActTab; label: string }[] = [{ v: 'comments', label: 'Comments' }, { v: 'history', label: 'Change history' }, { v: 'all', label: 'All' }];
export function Activity({ pid, it, signedIn, changes }: PageItem) {
  const pick = actTab.use(), tab = signedIn ? pick : 'history', edit = useCanEdit();
  const rows = Array.isArray(changes) ? changes : [];
  // The rows are the server's own snapshot, replaced whole; nothing in one tells two of the same second apart but its place.
  const key = (i: number) => 'h' + (rows.length - i);
  return <div className="itp-act">
    {signedIn ? <Segmented attr="data-act-tab" aria-label="Activity" choices={TABS} value={tab} onPick={v => actTab.set(v)} /> : null}
    {tab === 'history' ? typeof changes === 'string' ? <p className="muted">{changes}</p> : changes === null ? <p className="muted">Loading…</p>
      : rows.length ? <div className="ihl">{rows.map((c, i) => <ChangeRow key={key(i)} c={c} />)}</div> : <p className="muted">No changes recorded yet.</p>
      : <EditOnly><ItemComments key={pid + ':' + it.id} pid={pid} id={it.id} watch={false} mixed={tab === 'all' ? rows.map((c, i) => ({ at: c.ts, key: key(i), el: <ChangeRow c={c} /> })) : undefined} /></EditOnly>}
    {tab !== 'history' && !edit ? <p className="hint">You can view this plan, not comment on it.</p> : null}
  </div>;
}
