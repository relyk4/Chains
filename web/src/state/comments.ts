// Comments on items (#376, decision 121): kept by the server apart from the plan, so they make no rev, no Undo step and
// no change-log row. Only behind a sign-in. The open plan's counts per item (the Grid's and editor's badges) are polled
// with the plan; an item's thread is loaded by its editor section.
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { cell } from './cell';
import { POLL_MS, store } from './store';

export interface ItemComment { id: number; item: string; by_name: string; body: string; created: number; edited: number | null; mine: boolean; can_delete: boolean;
  /** The people it reaches, as written after the @, in lower case (#693). */
  mentions: string[] }
export interface Thread { rev: string; comments: ItemComment[] }
type Unchanged = { rev: string; unchanged: true };

/** Longest comment and most comments on an item, as the server checks them. */
export const COMMENT_MAX = 2000, COMMENTS_PER_ITEM = 500;

const counts = cell<{ pid: string; rev: string; n: Record<string, number> } | null>(null);
const plansUrl = (pid: string) => '/api/plans/' + encodeURIComponent(pid);
const threadUrl = (pid: string, item: string) => `${plansUrl(pid)}/items/${encodeURIComponent(item)}/comments`;

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0, watched: string | null = null;
/** Ask for the open plan's counts now (after a post, or when the plan changes); the next ask follows POLL_MS later. */
export async function refreshCounts() {
  clearTimeout(pollT);
  const s = store.get(), pid = s.signin !== null ? s.cur?.id ?? null : null;
  if (!pid) { counts.set(null); return }
  const n = ++asked, cur = counts.get();
  try {
    const r = await api<{ rev: string; counts: Record<string, number> } | Unchanged>('GET', `${plansUrl(pid)}/comments${cur?.pid === pid ? `?rev=${encodeURIComponent(cur.rev)}` : ''}`);
    if (n === asked && store.get().cur?.id === pid && !('unchanged' in r)) counts.set({ pid, rev: r.rev, n: r.counts });
  } catch { /* the plans' poll shows the connection state; the next tick tries again */ }
  if (n === asked && document.visibilityState !== 'hidden') pollT = setTimeout(() => void refreshCounts(), POLL_MS);
}
store.subscribe(() => {
  const s = store.get(), k = s.signin !== null && s.server.up ? s.cur?.id ?? null : null;
  if (k === watched) return;
  watched = k; counts.set(null); void refreshCounts();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(pollT); else if (watched) void refreshCounts() });

/** How many comments an item has in the open plan (0 without a sign-in). */
export const useCommentCount = (id: string) => useSyncExternalStore(counts.subscribe, () => counts.get()?.n[id] ?? 0);

/** An item's thread, or { unchanged } when rev is still current. */
export const loadThread = (pid: string, item: string, rev?: string) => api<Thread | Unchanged>('GET', threadUrl(pid, item) + (rev ? `?rev=${encodeURIComponent(rev)}` : ''));
/** People to @mention: those who can open the plan with q in their name. mention: what goes after the @. */
export const mentionable = (pid: string, q: string) => api<{ people: { id: number; name: string; mention: string }[] }>('GET', `${plansUrl(pid)}/mentions?q=${encodeURIComponent(q)}`).then(r => r.people);
export const postComment = (pid: string, item: string, body: string) => api<ItemComment>('POST', threadUrl(pid, item), { body });
export const editComment = (pid: string, id: number, body: string) => api<ItemComment>('PATCH', `${plansUrl(pid)}/comments/${id}`, { body });
export const deleteComment = (pid: string, id: number) => api('DELETE', `${plansUrl(pid)}/comments/${id}`);
