// Where the page is scrolled to while a long list is on it (decisions 286, 287). One rule for all the lists of a view, as
// lists that each scrolled the page for themselves counted the same shift twice. The rules:
//
// Opening   A tab of a plan opens where it was left on this visit, down and sideways, the first time at its top (openTab()).
//           A long list, whose rows above are guessed at, then goes by its first row in sight, as far down the window. Only
//           the tab opening counts: not a list growing long, nor a section unfolded.
// Holding   Whatever changes the rows' places (rows added, gone or measured, a list starting or ceasing to be drawn in part, a new
//           window width) leaves the first row in sight where it is in the window. With that row gone, the next one still there;
//           with a list's start in sight, its section's heading, so that new first rows show.
// Letting go While a row is dragged, and just after the person is taken to a row, rows changing order hold nothing: the page
//           follows the row. What is only measured then still holds. A sorted list holds nothing, nor does a page at its top.
// Scrolling Only this file scrolls the page for a list, once for each draw. TanStack Virtual's own
//           making-up is off, and so is the browser's (overflow-anchor, on the whole page while such a view shows), which would make up
//           for the same shift again, or hold on to something else than the row.

/** A row near the window: its place in the list, and where it starts and ends on the page, in px. */
export interface Drawn { id: string; index: number; start: number; end: number }
/** A list as last drawn. rows: those near the window. list: the same while its rows are. */
export interface HeldList { part: string; list: unknown; rows: readonly Drawn[]; start: number }
/** The page as last drawn: its scroll place, its lists, and the headings between them, top to bottom. */
export interface Page<M = Element> { y: number; lists: readonly HeldList[]; heads: readonly { at: M; start: number }[] }
/** The page after a change. at: a row's place in list `part` now. head: where a heading starts now. */
export interface Now<M = Element> { list: (part: string) => unknown; at: (part: string, id: string) => { index: number; start: number } | undefined; head: (at: M) => number | undefined }

/** The row to hold still when the list changes: the first of those given that ends below `from`, the top of what can be
 * seen, and is still there, at `now` in the new list. A row moved among the others is passed over. None when the list starts
 * in sight, so new first rows show, or when most rows changed places, as by a sort. */
export function heldRow(near: readonly Drawn[], from: number, now: (id: string) => number | undefined): Drawn | undefined {
  const i = near.findIndex(r => r.end > from), top = near[i]; if (!top || top.index === 0 && top.start >= from) return;
  // Those above the window count for the order, not to be held.
  const left = near.filter((r, k) => r.index - top.index === k - i && now(r.id) !== undefined), seen = left.filter(r => r.end > from);
  if (left.length < 2) return seen[0];
  const order = [...left].sort((x, y) => now(x.id)! - now(y.id)!), next = new Map(order.map((r, k) => [r, order[k + 1]]));
  const still = left.filter((r, k) => left[k + 1] ? next.get(r) === left[k + 1] : !next.get(r));
  return still.length * 2 >= left.length ? still.find(r => r.end > from) : undefined;
}
/** How far the page must scroll for what is in sight to stay put. under: how much of the window's top is covered. tall: its height.
 * free: rows changing order hold nothing now. */
export function shift<M>(was: Page<M>, now: Now<M>, { under, tall, free }: { under: number; tall: number; free: boolean }): number {
  if (was.y <= 0 || free && was.lists.some(l => now.list(l.part) !== l.list)) return 0;
  const from = was.y + under, L = was.lists.find(l => l.rows.some(r => r.end > from && r.start < was.y + tall));
  const r = L && heldRow(L.rows, from, id => now.at(L.part, id)?.index);
  if (r) return now.at(L.part, r.id)!.start - r.start;
  const heads = was.heads.filter(h => (!L || h.start <= L.start) && now.head(h.at) !== undefined), h = heads.find(h => h.start >= from) ?? heads.at(-1);
  return h ? now.head(h.at)! - h.start : 0;
}

/** Where a tab was left: the scroll place and, with a long list, its first row in sight, how far down the window. By list: where it started, and the heights learned. */
export interface Left { part: string; id: string; y: number; scroll: number; starts: Record<string, number> }
/** Where the page was, to open it there again; undefined at its top. */
export function leftAt<M>(p: Page<M>, tall: number): Left | undefined {
  if (p.y <= 0) return;
  const starts = Object.fromEntries(p.lists.map(l => [l.part, l.start]));
  for (const l of p.lists) { const r = l.rows.find(r => r.end > p.y && r.start < p.y + tall); if (r) return { part: l.part, id: r.id, y: r.start - p.y, scroll: p.y, starts } }
  return { part: '', id: '', y: 0, scroll: p.y, starts };
}
/** Where to scroll to as a view opens. at: where a row starts now. */
export function openAt(left: Left | undefined, at: (part: string, id: string) => { start: number } | undefined): number {
  if (!left) return 0;
  const r = left.id ? at(left.part, left.id) : undefined; return r ? r.start - left.y : left.scroll;
}

/** A list on the page, as useRows() keeps it. at: a row's place and page offset now, drawn or not. rows: those a window's height around the window at y, or all
 * of a short list, drawn or not: a list that has just moved far down the page is drawn there only in its next draw. */
export interface Held {
  part: string; place: string; list: unknown; on: boolean; still: boolean; heads?: string; tall: Record<string, number>;
  under: () => number; start: () => number | undefined; at: (id: string) => { index: number; start: number } | undefined; rows: (y: number) => Drawn[];
  /** Tells the library where the page is when it thinks otherwise, and draws the rows there. */
  moved: () => void;
}
const lists = new Set<Held>(), places = new Map<string, Left & { x: number; tall: Record<string, Record<string, number>> }>();
/** A tab's name among the places. */
export const placeOf = (plan: string | undefined, tab: string) => `${plan ?? ''}/${tab}`;
let page: (Page & { place: string; on: boolean; tall: Record<string, Record<string, number>> }) | null = null, opening = false, drawn = true;

/** How long after the person is taken to a row the page follows it, in ms. */
const JUMP = 700;
let jumped = -JUMP;
/** The person is taken to a row: the page follows it for a moment. */
export const jump = () => { jumped = performance.now() };
export const leftOf = (place: string) => places.get(place);
/** Whether a list of this view is on the page already. */
export const showing = (place: string) => page?.place === place;

const find = (part: string) => [...lists].find(l => l.part === part);
const at = (part: string, id: string) => find(part)?.at(id);
/** Scrolls and draws the rows there before paint. The library is told at once: it would hear with the next frame, or thinks it
 * has scrolled itself. */
function goTo(y: number) {
  if (Math.abs(y - scrollY) >= 1) scrollTo({ top: y, behavior: 'instant' });
  for (const l of lists) l.moved();
}
/** Notes how the page is drawn now. y: where it should be, when it is too short to scroll there yet. */
function note(place: string, y: number) {
  const ls = [...lists].flatMap(l => { const start = l.start(); return start === undefined ? [] : [{ part: l.part, list: l.list, start, rows: l.rows(y) }] }).sort((a, b) => a.start - b.start);
  const heads = [...lists][0]?.heads;
  page = { place, y, on: [...lists].some(l => l.on), tall: Object.fromEntries([...lists].map(l => [l.part, l.tall])), lists: ls, heads: heads ? [...document.querySelectorAll(heads)].map(at => ({ at, start: at.getBoundingClientRect().top + scrollY })) : [] };
}
const scrolled = () => { if (page && !stepping) page.y = scrollY };

/** How a tab scrolls sideways. */
export interface Sideways { get: () => number; set: (x: number) => void }
// On Back the browser scrolls to where the page it goes to was, while the one being left still shows: not that one's place.
let stepping = 0;
if (typeof addEventListener === 'function') addEventListener('popstate', () => { clearTimeout(stepping); stepping = setTimeout(() => { stepping = 0 }, 500) as unknown as number });

/** A tab comes on the page, before what is drawn in it does; returns what to do when it goes. */
export function openTab(place: string, side: Sideways): () => void {
  const l = places.get(place), to = l?.scroll ?? 0;
  let y = to, at = scrollY;
  const go = () => { if (Math.abs(to - scrollY) >= 1) scrollTo({ top: to, behavior: 'instant' }); at = scrollY };
  go(); side.set(l?.x ?? 0);
  // Drawn in steps, the page may be too short to get there at first. Until it is, unless something else scrolls it or a long list takes over.
  const ro = new ResizeObserver(() => { if (Math.abs(at - to) < 1 || Math.abs(scrollY - at) >= 1 || page?.on) ro.disconnect(); else go() });
  if (Math.abs(at - to) >= 1) ro.observe(document.body);
  // Nor is the browser to make up for what settles above, as the toolbar taking a second row: the place counts from the page's top.
  const root = document.documentElement.style, done = () => { ro.disconnect(); root.overflowAnchor = '' }, end = setTimeout(done, 1000);
  root.overflowAnchor = 'none';
  const keep = () => { if (!stepping && Math.abs(scrollY - at) >= 1) { ro.disconnect(); y = at = scrollY } };
  stepping = 0;
  addEventListener('scroll', keep, { passive: true });
  return () => { removeEventListener('scroll', keep); clearTimeout(end); done(); places.set(place, { part: '', id: '', y: 0, scroll: y, starts: {}, x: side.get(), tall: {} }) };
}

/** A list is about to be drawn: the next settle() looks again. */
export const drawing = () => { drawn = true };
/** After each draw of a list; the first of the lists drawn together answers for all. sized: only its size on the page changed. */
export function settle(me: Held, sized = false) {
  if (page && page.place !== me.place) page = null;
  if (!drawn && !sized && page?.lists.some(l => l.part === me.part)) return;
  const p = page;
  // Lists all short: only a change of rows or of size can move them, not every draw.
  if (p && !me.on && !p.on && !sized && p.lists.find(l => l.part === me.part)?.list === me.list) return;
  drawn = false;
  if (!p) { note(me.place, scrollY); return }
  // A page grown shorter has already been scrolled up to its new end.
  const y = p.y > scrollY && scrollY + innerHeight >= document.documentElement.scrollHeight - 1 ? p.y : scrollY;
  const to = y + shift({ ...p, y }, { list: part => find(part)?.list, at, head: h => h.isConnected ? h.getBoundingClientRect().top + scrollY : undefined },
    { under: me.under(), tall: innerHeight, free: performance.now() - jumped < JUMP || [...lists].some(l => l.still) });
  goTo(to); note(me.place, to > scrollY + 1 ? to : scrollY);
}
/** A list comes on the page; returns what to do when it goes. */
export function enter(me: Held) {
  const first = !lists.size, { place } = me;
  lists.add(me);
  if (first) { addEventListener('scroll', scrolled, { passive: true }); opening = true; queueMicrotask(() => { opening = false }) }
  if (opening) { const l = places.get(place); if (!l || !l.id || l.part === me.part) { goTo(openAt(l, at)); note(place, scrollY) } }
  return () => {
    lists.delete(me); if (lists.size) return;
    // The last one: the view is left.
    removeEventListener('scroll', scrolled);
    const l = page ? leftAt(page, innerHeight) : undefined;
    if (l) places.set(place, { ...l, x: places.get(place)?.x ?? 0, tall: page!.tall });
    page = null;
  };
}
