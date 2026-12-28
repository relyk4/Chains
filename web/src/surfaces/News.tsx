// What's new (#988, decision 279): the page with every entry, newest first; the sidebar's button; and the quiet card in the
// corner that says something is new. What the entries are is model/news.ts; how far you have got, state/news.ts.
import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import { monDay, today } from '../../../shared/dates';
import { ENTRIES, suits, unread, type Entry, type Seat } from '../model/news';
import { chatOn } from '../state/chat';
import { useCanEdit, useStore } from '../state/hooks';
import { news, newsLater, putOffNews, readNews, showNews } from '../state/news';
import type { Page } from '../state/page';
import { usePlanModOn } from '../state/planModules';
import { leaveSettings } from '../state/route';
import { moduleOn, people } from '../state/team';
import { IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Card, CardHead, Empty } from '../ui/parts';
import { goPlace } from './newsGo';
import { NewsPicture } from './NewsPicture';
import { ToolPage } from './ToolPage';
import { useHeldBack } from './newsQuiet';

const CHATS = ['poker', 'retros', 'standup', 'objectives'];
/** The entries for you, oldest first, and which of them are new to you. */
function useNews(): { mine: Entry[]; fresh: Set<string> } {
  const p = people.use(), seen = news.use(), plan = useStore(s => s.cur !== null), edit = useCanEdit(), rm = usePlanModOn('roadmap');
  // Asked once a render: a tablet that gains a mouse is read again as anything else changes.
  const seat: Seat = { plan, edit: plan && edit, team: !!p && p.me.team_id !== null, mouse: !window.matchMedia?.('(pointer:coarse)').matches,
    chat: CHATS.some(m => moduleOn(p, m) && chatOn(p, m)), module: id => id === 'roadmap' ? rm : moduleOn(p, id) };
  const mine = ENTRIES.filter(e => suits(e.need, seat)), all = unread(ENTRIES, seen);
  return { mine, fresh: new Set(mine.filter(e => all.has(e.id)).map(e => e.id)) };
}
const updatesN = (n: number) => n === 1 ? '1 new update' : `${n} new updates`;

/** The sidebar's button, with a dot while an update is unread. */
export function NewsButton({ on }: { on: boolean }) {
  const { mine, fresh } = useNews(), n = mine.filter(e => e.kind === 'update' && fresh.has(e.id)).length;
  return <IconButton icon="megaphone" id="news-btn" className={'sm' + (on ? ' on' : '') + (n ? ' news-dot' : '')} aria-current={on ? 'page' : undefined}
    label={n ? `What's new, ${updatesN(n)}` : 'What\'s new'} tip="What's new, and tours of what the app can do" onClick={() => { if (leaveSettings()) showNews() }} />;
}

export function NewsPage() {
  const { mine, fresh } = useNews(), [marked] = useState(fresh);
  // Opening the list is reading it: nothing here is offered again, while the marks stay as they were on opening.
  useEffect(() => readNews([...fresh]), [fresh]);
  return <ToolPage id="news" icon="megaphone" title="What's new" narrow>
    {mine.length ? <ol className="cards" id="news-list" aria-label="What's new, newest first" reversed>
      {[...mine].reverse().map(e => <Card as="li" key={e.id} data-news={e.id}>
        <CardHead as="div"><h3 className="card-t">{e.title}</h3>{marked.has(e.id) ? <span className="chip news-new">New</span> : null}<span className="meta">{e.kind === 'welcome' ? 'Tour' : monDay(e.date)}</span></CardHead>
        <p className="card-p">{e.text}</p>
        <div className="news-pics">{e.pictures.map(p => <NewsPicture key={p.name} pic={p} />)}</div>
        <div><button type="button" className="btn sm" data-news-show={e.id} aria-label={`Show me: ${e.title}`} onClick={() => goPlace(e.place)}>Show me</button></div>
      </Card>)}
    </ol> : <Empty icon="megaphone" title="Nothing here yet" level={3}>What's new shows what you can do in the open plan. Open a plan to see it.</Empty>}
  </ToolPage>;
}

/** Pages the card stays off: a live session, one full of forms, and the list itself. */
const OFF: ReadonlySet<Page> = new Set(['poker', 'retro', 'settings', 'news']);

/** The card in the corner: what is new, Show me, and Later until tomorrow. It waits while the note over a
 * starter or sample plan shows, so the two never talk over each other. */
export function NewsCard({ page }: { page: Page }) {
  const { mine, fresh } = useNews(), later = newsLater.use(), view = useStore(s => s.v.view), plan = useStore(s => s.cur?.id ?? '');
  const note = useStore(s => !s.noteX && !!(s.plan.S.starter || s.plan.S.sample)) && page === 'plan', held = useHeldBack(`${plan}/${page}/${view}`);
  const from = useRef<HTMLElement | null>(null);
  // The page's end scrolls clear of the card (news.css).
  const room = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const root = document.documentElement.style; root.setProperty('--news-h', el.offsetHeight + 'px');
    return () => { root.removeProperty('--news-h') };
  }, []);
  const news = mine.filter(e => fresh.has(e.id)), ups = news.filter(e => e.kind === 'update'), offer = ups.length ? ups : news, first = offer.at(-1);
  if (!first || note || later === today() || held || OFF.has(page)) return null;
  // The pressed button goes with the card: focus returns to where it was, or to the page.
  const put = () => { const b = from.current; putOffNews(); (b?.isConnected ? b : document.querySelector<HTMLElement>('#views, main[tabindex]'))?.focus({ preventScroll: true }) };
  return <section className="card compact news-card" id="news-card" ref={room} aria-label="What's new"
    onFocus={(e: FocusEvent<HTMLElement>) => { if (e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget }}>
    <p className="news-t"><Ico n="megaphone" />{ups.length ? updatesN(ups.length) : 'New here? Take a short tour'}</p>
    <p className="news-p">{ups.length > 1 ? `${first.title}, and more` : first.title}</p>
    <div className="btns">
      <button type="button" className="btn sm pri" id="news-go" onClick={showNews}>Show me</button>
      <button type="button" className="btn sm" id="news-later" onClick={put}>Later</button>
    </div>
  </section>;
}
