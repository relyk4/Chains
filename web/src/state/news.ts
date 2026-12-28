// How far you have got in What's new (#988, decision 279). Behind a sign-in the server keeps it, so it follows you to any
// computer; without one it stays in this browser. It only grows (shared/news.ts), so every save sends all of it: one that
// failed is made good by the next.
import { today } from '../../../shared/dates';
import { mergeNews, newsSeen, type NewsSeen } from '../../../shared/news';
import { ENTRIES } from '../model/news';
import { api } from './api';
import { cell } from './cell';
import { K, LS } from './prefs';
import { setView, store } from './store';
import { people } from './team';

/** Null until it is known, and then nothing is offered as new. */
export const news = cell<NewsSeen | null>(null);
/** The day the corner card was put off, for the person here. */
export const newsLater = cell('');

/** This browser had a plan open before What's new knew it, so its updates are news here. Asked before one opens. */
const oldHand = LS.get(K.last) !== null;

function stored(): NewsSeen | null {
  try { return newsSeen(JSON.parse(LS.get(K.news) ?? 'null')) } catch { return null }
}

function save(more: NewsSeen) {
  const was = news.get() ?? { start: null, seen: [] }, all = mergeNews(was, more);
  news.set(all);
  if (!whose) { LS.set(K.news, JSON.stringify(all)); return }
  const id = whose;
  // Not said when it fails: the page's own connection notices do, and nothing of theirs is lost.
  api<NewsSeen>('POST', '/api/whatsnew', all).then(r => { if (whose === id) news.set(mergeNews(news.get() ?? r, r)) }).catch(() => {});
}
/** The first visit sets the start: what is out by now isn't new to someone new. */
function begin(p: NewsSeen, start: number) { news.set(p); if (p.start === null) save({ start, seen: [] }) }

/** The person it is for: their id, 0 without a sign-in, null before that is known. */
let whose: number | null = null;
function follow() {
  const s = store.get(), id = people.get()?.me.id ?? (s.server.up && s.signin === null && s.gate === null ? 0 : null);
  if (id === null || id === whose) return;
  whose = id; news.set(null); newsLater.set(LS.get(K.newsLater(id)) ?? '');
  if (!id) { begin(stored() ?? { start: null, seen: [] }, oldHand ? 0 : ENTRIES.length); return }
  // Without it the list still shows, with nothing marked new.
  api<NewsSeen>('GET', '/api/whatsnew').then(p => { if (whose === id) begin(p, ENTRIES.length) }).catch(() => {});
}
store.subscribe(follow);
people.subscribe(follow);

/** Marks entries read. */
export function readNews(ids: readonly string[]) {
  const p = news.get(); if (p && ids.some(id => !p.seen.includes(id))) save({ start: null, seen: [...ids] });
}
/** Puts the corner card off until tomorrow. */
export function putOffNews() { const d = today(); if (whose !== null) LS.set(K.newsLater(whose), d); newsLater.set(d) }

export function showNews() {
  setView({ tool: 'news', portfolio: false, retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}
