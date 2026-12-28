// The inbox and watching (#384, decision 152), behind a sign-in only. The unread count is asked for every INBOX_MS while
// the tab is visible (the poll pattern, no push); the list loads when the inbox opens. What you watch in the open plan
// loads with it.
import { api } from './api';
import { cell } from './cell';
import { store, toast } from './store';
import { people } from './team';

export interface InboxEntry { id: number; at: number; kind: 'change' | 'comment' | 'mention' | 'assign'; by: string; read: boolean;
  plan: { id: string; name: string }; items: { id: string; name: string | null }[]; n: number; comment?: string }
/** The unread count; null without a sign-in. */
export const inboxN = cell<number | null>(null);
/** What you watch in the open plan: the whole plan, and items by id. null without a sign-in or a plan. */
export const watching = cell<{ plan: string; whole: boolean; items: string[] } | null>(null);

const INBOX_MS = 30000;
let t: ReturnType<typeof setTimeout> | undefined;
function later() { clearTimeout(t); if (people.get() && document.visibilityState !== 'hidden') t = setTimeout(() => void count(), INBOX_MS) }
async function count() {
  clearTimeout(t);
  try { inboxN.set((await api<{ unread: number }>('GET', '/api/inbox/count')).unread) } catch { /* the plans' poll shows the connection state */ }
  later();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(t); else if (people.get()) void count() });
// Someone else signed in (a demo switch): the count starts over, theirs (#831).
let whose: number | undefined;
people.subscribe(() => { const me = people.get()?.me.id; if (me !== whose) { whose = me; inboxN.set(null) } if (people.get()) { if (inboxN.get() === null) void count() } else { clearTimeout(t); inboxN.set(null) } });

export const loadInbox = () => api<{ entries: InboxEntry[]; unread: number }>('GET', '/api/inbox?limit=50');
/** Marks entries read (all of them without ids) and takes the new count. */
export async function markRead(ids?: number[]) {
  try { inboxN.set((await api<{ unread: number }>('POST', '/api/inbox/read', ids ? { ids } : { all: true })).unread) } catch (e) { toast.err('Couldn\'t mark it read: ' + (e as Error).message) }
}

type W = { plan: boolean; items: string[] };
const url = (pid: string) => `/api/plans/${encodeURIComponent(pid)}/watch`;
let wFor: string | null = null;
store.subscribe(() => {
  const id = people.get() ? store.get().cur?.id ?? null : null;
  if (id === wFor) return;
  wFor = id; watching.set(null);
  if (id) api<W>('GET', url(id)).then(w => { if (wFor === id) watching.set({ plan: id, whole: w.plan, items: w.items }) }).catch((e: Error) => toast.err('Couldn\'t load what you watch: ' + e.message));
});
/** Watch the open plan (no item) or one of its items, or stop. */
export async function setWatch(on: boolean, item?: string) {
  const id = store.get().cur?.id; if (!id) return;
  try {
    const w = await api<W>('PUT', url(id), { on, ...(item ? { item } : {}) });
    if (wFor === id) watching.set({ plan: id, whole: w.plan, items: w.items });
    toast(on ? `You'll see changes to ${item ? 'it' : 'this plan'} in your inbox.` : `You no longer watch ${item ? 'it' : 'this plan'}.`);
  } catch (e) { toast.err('Couldn\'t change what you watch: ' + (e as Error).message) }
}
