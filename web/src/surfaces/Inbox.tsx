// The inbox (#384, #488): a bell at the top of the sidebar with the unread count; it opens the newest entries, each opening its plan and
// item and marking it read. Behind a sign-in only.
import { useState, type KeyboardEvent } from 'react';
import { go } from '../state/items';
import { inboxN, loadInbox, markRead, setWatch, watching, type InboxEntry } from '../state/inbox';
import { leaveSettings } from '../state/route';
import { ago, openPlan, setView, store, toast } from '../state/store';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { Empty, Skeleton } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { useMedia } from '../ui/useMedia';

const WHAT: Record<InboxEntry['kind'], string> = { change: 'changed', comment: 'commented on', mention: 'mentioned you on', assign: 'gave you' };

/** "Mo Member changed Load test and 2 more in Ingest": who, what, which items and plan. */
function says(e: InboxEntry) {
  const named = e.items.map(i => i.name ?? 'a deleted item'), more = e.n - named.slice(0, 1).length;
  const what = named.length ? `${named[0]}${more > 0 ? ` and ${more} more` : ''}` : 'the plan';
  return `${e.by} ${WHAT[e.kind]} ${what}`;
}

/** Up, Down, Home and End move between the entries. */
function arrows(ev: KeyboardEvent<HTMLElement>) {
  const all = [...ev.currentTarget.querySelectorAll<HTMLButtonElement>('.inbox-e')], i = all.indexOf(document.activeElement as HTMLButtonElement);
  const to = ev.key === 'ArrowDown' ? Math.min(i + 1, all.length - 1) : ev.key === 'ArrowUp' ? Math.max(i - 1, 0) : ev.key === 'Home' ? 0 : ev.key === 'End' ? all.length - 1 : null;
  if (to === null) return;
  ev.preventDefault(); all[to]?.focus();
}

export function InboxBell() {
  const n = inboxN.use(), w = watching.use(), [open, setOpen] = useState(false), [list, setList] = useState<InboxEntry[] | null>(null), drawer = useMedia('(max-width:629px)');
  if (n === null) return null;
  const toggle = (o: boolean) => {
    setOpen(o);
    if (o) loadInbox().then(r => { setList(r.entries); inboxN.set(r.unread) }).catch((e: Error) => { setList([]); toast.err('Couldn\'t load your inbox: ' + e.message) });
  };
  const pick = async (e: InboxEntry) => {
    setOpen(false);
    if (!e.read) void markRead([e.id]);
    if (!leaveSettings()) return;
    if (store.get().cur?.id !== e.plan.id && !await openPlan(e.plan.id)) return;
    setView({ calendar: false, poker: false, retro: false, tool: null, pio: false, railOpen: false });
    const it = e.items.find(i => i.name !== null);
    if (it) go(it.id);
  };
  const label = n ? `Inbox, ${n} unread` : 'Inbox';
  return <Pop id="inbox" className="menu inbox" label="Inbox" at={drawer ? {} : { side: 'right', sideOffset: 12 }} open={open} onOpenChange={toggle}
    trigger={<Tip tip={label}><button className="btn icon sm inbox-bell" id="inbox-btn" aria-label={label}><Ico n="bell" />{n ? <span className="inbox-n" aria-hidden="true">{n > 9 ? '9+' : n}</span> : null}</button></Tip>}>
    {/* Around the header too, so Down from Mark all read reaches the first entry. */}
    <div className="inbox-b" onKeyDown={arrows}>
    <div className="inbox-hd"><p className="fh">Inbox</p>{list?.some(e => !e.read) ? <button className="btn sm quiet" id="inbox-all" onClick={() => { void markRead(); setList(l => l && l.map(e => ({ ...e, read: true }))) }}>Mark all read</button> : null}</div>
    {!list ? <Skeleton label="Loading your inbox" /> : !list.length ? <Empty id="inbox-none" icon="bell" title="Nothing yet" level={2}
      action={w && !w.whole ? <button type="button" className="btn sm" id="inbox-watch" onClick={() => void setWatch(true)}><Ico n="eye" />Watch this plan</button> : undefined}>
      Watch a plan from its More menu, or an item from its comments, to hear of its changes here.</Empty>
      : <ul className="inbox-l">{list.map(e => <li key={e.id}><button type="button" className={'inbox-e' + (e.read ? '' : ' unread')} data-inbox={e.kind} onClick={() => void pick(e)} aria-label={`${e.read ? '' : 'Unread: '}${says(e)}, ${e.plan.name}, ${ago(e.at)}`}>
        <span className="inbox-t">{says(e)}</span>
        {e.comment ? <span className="inbox-c">{e.comment}</span> : null}
        <span className="inbox-m">{`${e.plan.name} · ${ago(e.at)}`}</span>
      </button></li>)}</ul>}
    </div>
  </Pop>;
}
