// A team page whose list stays up to date by asking (decision 92): Ideas, Standup and Health check. While its page is shown
// it asks every few seconds with the revision it has, and gets the list only when something changed. Nothing is asked
// while it isn't shown or the tab is hidden.
import { api } from './api';
import { cell } from './cell';
import { chat, pollChat } from './chat';
import { dragBusy, orToast, setView, store, toast, whenShown, type TeamTool } from './store';
import { moduleOn, people, type Person } from './team';

/** Every second while a chat is on the page (#863), so a message shows about as soon as in the other meetings. */
const POLL = 3000, CHAT_POLL = 1000;

/** tool: the page, which is its module's id too. what: the list, in "Couldn't load …". off: said when the module is turned
 * off while shown. query: what to ask for, or null while there is nothing to ask. */
export function livePage<T extends { rev: number }>({ tool, path, what, off, query }: { tool: TeamTool; path: string; what: string; off: string; query?: () => URLSearchParams | null }) {
  const data = cell<T | null>(null);
  /** Why the list can't be shown, when it never loaded; '' otherwise. */
  const err = cell('');
  const on = () => moduleOn(people.get(), tool), shown = () => store.get().v.tool === tool;

  let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0;
  async function poll(fresh = false) {
    clearTimeout(pollT);
    const q = query ? query() : new URLSearchParams(), cur = data.get();
    if (!q || !on() || !shown() || document.visibilityState === 'hidden') return;
    void pollChat();
    const n = ++asked;
    if (cur && !fresh) q.set('rev', String(cur.rev));
    try {
      const r = await api<T | { rev: number; unchanged: true }>('GET', path + '?' + q.toString());
      if (n === asked) { err.set(''); if (!('unchanged' in r) && !dragBusy()) data.set(r) } // under a drag the next poll brings it
    } catch (e) {
      // With nothing on screen the page itself says so, in place of the placeholder; the next poll tries again.
      if (n === asked) { if (data.get()) toast.err(`Couldn't load ${what}: ${(e as Error).message}`); else err.set((e as Error).message) }
    }
    if (n === asked) pollT = setTimeout(() => void poll(), chat.get() ? CHAT_POLL : POLL);
  }
  /** Load it anew: for another team or day, another person, or after an error. A reply on its way is for the old one. */
  function reload() { asked++; data.set(null); err.set(''); void poll(true) }
  function show() {
    setView({ tool, retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  }
  whenShown(v => v.tool === tool, () => void poll(true));
  /** Make a change; the list with it in follows, and isn't waited for. Throws why it failed, as the page says it. */
  async function send(method: string, url: string, body: unknown, doing: string) {
    try { await api(method, url, body) } catch (e) { throw new Error(`Couldn't ${doing}: ${(e as Error).message}`, { cause: e }) }
    void poll(true);
  }
  /** send, with a failure in a toast; true when it went through. */
  const act = (...a: Parameters<typeof send>) => orToast(send(...a));

  addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void poll() });
  // What you may see goes by your team and by being an admin, so losing either drops the list at once (#985). Any other new
  // role only asks again: the list stays, and so does what you are typing in it.
  let was: Person | null = null;
  people.subscribe(() => {
    const p = people.get()?.me ?? null, me = p && on() ? p : null, old = was;
    was = me;
    if (me?.id === old?.id && me?.team_id === old?.team_id && (old?.role !== 'admin' || me?.role === 'admin')) { if (me?.role !== old?.role) void poll(true); return }
    reload();
    if (!shown()) return;
    if (!me) { setView({ tool: null }); if (p) toast(off) }
    else if (old) toast('Your team or role changed, so this page shows what you can see now.');
  });
  return { data, err, reload, show, send, act };
}
