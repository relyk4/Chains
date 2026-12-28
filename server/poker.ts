// Scrum poker (#157): live estimating sessions anyone signed in can join, from any team (decision 91). Sessions live
// only in this process's memory: nothing about them, votes included, is ever written to the database. A session goes
// when someone ends it or after 12 hours with nobody in it. Only a saved estimate for a story from a plan lasts: it is
// written to that task's Story points through the normal plan save, so History shows who saved it.
// Live updates are polling (decision 92): each session has a revision, and GET /api/poker/<id>?rev=N answers
// {rev, unchanged: true} until something changed, so the page can ask about once a second for almost nothing.
// Session options (decision 96): a vote timer, auto-reveal once everyone has voted, and the deck. The timer is an end
// time on the server; the reveal it causes happens on the first poker request after it, which a polling page sends
// within a second. Auto-point (decision 97): a reveal that reaches consensus saves the agreed value, with an Undo.
// The archive (decision 98): a session with stories, ended or swept (as of when it was last used), keeps its name, dates and stories with
// their final points in the poker_archive table, the last ARCHIVE_MAX only, to look back at read-only. It is read once at start.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { endRoom } from "./chat";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { lockedChange, normLocks } from "../shared/locks";
import { signinOn } from "./config";
import { display, personById } from "./people";
import { planById, savePlan } from "./plans";
import { needLevel, needPlan, needFields } from "./planaccess";
import { err, type Reply } from "./routes";
import { DECKS_SCHEMA, routeDecks, teamDeck, type Custom } from "./pokerDecks";
import { spArg } from "./sprints";
import { GONE, LINK_RE } from "../shared/links";
import { COUNTDOWN_S, FIB, nextStory as nextOf, STORY_DESC_MAX } from "../shared/poker";

/** The decks: their value cards in order, smallest first; every deck adds not sure. */
export const DECKS = {
  fib: FIB,
  modfib: ["0", "0.5", "1", "2", "3", "5", "8", "13", "20", "40", "100"],
  pow2: ["0", "1", "2", "4", "8", "16", "32"],
  tshirt: ["XS", "S", "M", "L", "XL", "XXL"],
} as const;
/** A built-in deck, or a team deck's id (#403), whose cards the session keeps a copy of. */
type DeckId = string;
type Builtin = keyof typeof DECKS;
export const DECK_NAMES: Record<Builtin, string> = { fib: "Fibonacci", modfib: "Modified Fibonacci", pow2: "Powers of 2", tshirt: "T-shirt sizes" };
/** The story points a T-shirt size stands for (#402), while the session's size_points option is on. */
export const SIZE_SP: Record<string, number> = { XS: 1, S: 2, M: 3, L: 5, XL: 8, XXL: 13 };
const EXTRA = ["?"];
/** The value cards of the session's deck: its team deck's copy, else the built-in one. */
const values = (o: Pick<Options, "deck">, custom: Custom | null): readonly string[] => custom?.cards ?? DECKS[o.deck as Builtin];
const deckCards = (o: Pick<Options, "deck">, custom: Custom | null): string[] => [...values(o, custom), ...EXTRA];
/** Each card's story points, in deck order: a number card its number; a size its mapped points, or null with
 * size_points off; ? null. */
export const deckSp = (o: Pick<Options, "deck" | "size_points">, custom: Custom | null = null): (number | null)[] =>
  custom ? [...custom.sp, ...EXTRA.map(() => null)] : deckCards(o, null).map(c => /^\d/.test(c) ? Number(c) : o.size_points && Object.hasOwn(SIZE_SP, c) ? SIZE_SP[c]! : null);
/** off; same: every number card alike; near: every number card on one card or two side by side in the deck. */
const AUTO_POINT = ["off", "same", "near"] as const;
type AutoPoint = typeof AUTO_POINT[number];
/** Seen in the last 20 seconds is here. */
const HERE_S = 20;
/** Nobody here for 12 hours: the session is deleted. */
const IDLE_S = 12 * 3600;
const MAX_SESSIONS = 100, MAX_STORIES = 200, ARCHIVE_MAX = 50;
/** A vote timer runs from 10 seconds to an hour. */
const TIMER_MIN = 10, TIMER_MAX = 3600;
/** An open round (#404) stays open for up to 14 days. */
const OPEN_MAX_S = 14 * 86400;

interface PlanRef { id: string; name: string; item: string; code: string; feature: string; owner: string; step: string; deps: string[] }
/** Who added each plan story (a person id), for auto-point's field-lock check (#421); kept off the story the API returns. */
const addedBy = new WeakMap<PlanRef, number>();
interface Story { id: string; title: string; key: string; desc: string; sp: number | null; skipped: boolean; plan: PlanRef | null }
interface Seat { id: number; name: string; seen: number; watching: boolean }
/** size_points (#402): T-shirt sizes count as story points (SIZE_SP). reveal_at (#404): the round stays open for votes
 * until then (Unix seconds), whoever is here, and reveals at that time unless someone reveals it first; null for a live
 * round. clock (#819): the round's bar shows how long the round has run; off until someone turns it on. */
interface Options { timer: number; auto_reveal: boolean; deck: DeckId; auto_point: AutoPoint; size_points: boolean; reveal_at: number | null; clock: boolean }
/** The estimate auto-point saved this round, and what the story (and its plan task) had before, for Undo. */
interface Auto { story: string; sp: number; prev: number | null; taskPrev: number | null | undefined }
interface Session {
  id: string; name: string; rev: number; created: number; seen: number;
  stories: Story[]; current: string | null; started: number; revealed: boolean;
  votes: Map<number, string>; people: Map<number, Seat>; hereKey: string;
  opts: Options; ends: number | null; auto: Auto | null;
  /** The team deck picked (#403), as it was when picked; null on a built-in deck. */
  custom: Custom | null;
  /** Who left the round open (#404): a reveal at its time with nobody's request behind it saves under their name. */
  openBy?: string;
  /** Who started the session (#781): in charge of revealing by hand. Missing on a round left open before #781. */
  by?: number;
}
/** A session that ended: what it estimated, read-only. ended and created are Unix seconds. */
interface Archived { id: string; name: string; created: number; ended: number; stories: Story[] }

/** Exported for the unit test, which ages a seat. */
export const sessions = new Map<string, Session>();
/** Ended sessions, newest first, at most ARCHIVE_MAX; a copy of poker_archive. */
const archive: Archived[] = [];

export const POKER_SCHEMA = `
CREATE TABLE IF NOT EXISTS poker_archive(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created REAL NOT NULL, ended REAL NOT NULL, stories TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS poker_open(id TEXT PRIMARY KEY, data TEXT NOT NULL);
` + DECKS_SCHEMA;

/** A session with a round left open (#404) is written to poker_open on every change, so a restart doesn't lose the
 * votes of a round that runs for days; once the round reveals (or the session goes) the row goes. */
function keep(con: Database, s: Session) {
  if (sessions.has(s.id) && s.opts.reveal_at !== null) {
    con.run("INSERT OR REPLACE INTO poker_open(id, data) VALUES (?, ?)", [s.id, JSON.stringify({ ...s, votes: [...s.votes], people: [...s.people.values()] })]);
  } else con.run("DELETE FROM poker_open WHERE id=?", [s.id]);
}

/** Read the archive, and the sessions with a round left open, at start. */
export function loadPokerArchive(con: Database) {
  for (const r of con.query("SELECT data FROM poker_open").all() as { data: string }[]) {
    // A row that isn't a session as keep() writes it is skipped, not fatal at start.
    const s = loads(r.data) as (Omit<Session, "votes" | "people"> & { votes: [number, string][]; people: Seat[] }) | null;
    if (!isDict(s) || typeof s.id !== "string" || !isDict(s.opts) || !Array.isArray(s.votes) || !Array.isArray(s.people) || !Array.isArray(s.stories)) continue;
    // A session kept before the clock option (#819) has none: off.
    // The need-a-break card is gone (#822): someone who had played it in a round kept from before hasn't voted.
    sessions.set(s.id, { ...s, opts: { ...s.opts, clock: s.opts.clock === true }, votes: new Map(s.votes.filter(v => v[1] !== "coffee")), people: new Map(s.people.map(p => [p.id, p])) });
  }
  const rows = con.query("SELECT id, name, created, ended, stories FROM poker_archive ORDER BY ended DESC LIMIT ?").all(ARCHIVE_MAX) as
    { id: string; name: string; created: number; ended: number; stories: string }[];
  archive.length = 0;
  for (const r of rows) {
    const st = loads(r.stories);
    if (Array.isArray(st)) archive.push({ id: r.id, name: r.name, created: r.created, ended: r.ended, stories: st as Story[] });
  }
}
/** The clock poker reads; the unit test swaps it to run a timer out without waiting. */
export const clock = { now };
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** The session is over: it goes, and its chat (#863) with it. */
function drop(s: Session) { sessions.delete(s.id); endRoom(`poker:${s.id}`) }

function close(con: Database, s: Session, t: number) {
  drop(s);
  archive.unshift({ id: s.id, name: s.name, created: s.created, ended: t, stories: s.stories });
  archive.length = Math.min(archive.length, ARCHIVE_MAX);
  con.transaction(() => {
    con.run("INSERT OR REPLACE INTO poker_archive(id, name, created, ended, stories) VALUES (?, ?, ?, ?, ?)",
      [s.id, s.name, s.created, t, JSON.stringify(s.stories)]);
    con.run("DELETE FROM poker_archive WHERE id NOT IN (SELECT id FROM poker_archive ORDER BY ended DESC LIMIT ?)", [ARCHIVE_MAX]);
  })();
}

/** Drop sessions nobody has been in for IDLE_S, keeping the ones with stories in the archive. Runs on every poker
 * request, which is the only way to see them. */
function sweep(con: Database, t: number, changed?: () => void) {
  // An open round's session waits for its reveal time before the idle clock starts.
  for (const s of sessions.values()) {
    // An open round that's due reveals (and auto-points) first, so nobody has to open it, and the lobby never shows
    // a time gone by; the session then stays for the idle span from now, for people to see the result.
    if (s.opts.reveal_at !== null && t >= s.opts.reveal_at) {
      if (s.current && !s.revealed) doReveal(con, s.openBy ?? "", s);
      s.opts.reveal_at = null;
      s.seen = t;
      s.rev++;
      keep(con, s);
      changed?.();
    }
    if (t - Math.max(s.seen, s.opts.reveal_at ?? 0) <= IDLE_S) continue;
    if (s.stories.length) close(con, s, s.seen); else drop(s);
    keep(con, s);
    changed?.();
  }
}

const present = (s: Session, t: number) => [...s.people.values()].filter(p => t - p.seen <= HERE_S);

/** The person in charge (#781), while they're in the session: whoever started it. */
function lead(s: Session, t: number): Seat | null {
  const seat = s.by === undefined ? undefined : s.people.get(s.by);
  return seat && t - seat.seen <= HERE_S ? seat : null;
}
/** Only the person in charge or an admin reveals by hand; with the person in charge gone, anyone does, so a round is
 * never stuck. The timer, auto-reveal and an open round's time reveal by themselves. */
const canReveal = (s: Session, me: Person, t: number) => { const l = lead(s, t); return !l || l.id === me.id || me.role === "admin" };

/** Someone came or went (by the 20-second rule): that is a change too, so pollers see the table update. */
function checkHere(s: Session, t: number) {
  const k = present(s, t).map(p => p.id).sort((a, b) => a - b).join(",");
  if (k !== s.hereKey) { s.hereKey = k; s.rev++ }
}

/** `me` is in the session now. */
function touch(s: Session, me: Person, t: number) {
  const seat = s.people.get(me.id);
  if (seat) { seat.seen = t; seat.name = display(me) }
  else s.people.set(me.id, { id: me.id, name: display(me), seen: t, watching: false });
  s.seen = t;
  checkHere(s, t);
}

/** Stories as `me` may see them (#375): one from a plan they can't view keeps only its vote, never the plan's words. */
function storiesFor(con: Database, me: Person, stories: Story[]): Story[] {
  const seen = new Map<string, boolean>();
  return stories.map(st => {
    if (!st.plan) return st;
    const id = st.plan.id;
    if (!seen.has(id)) seen.set(id, needPlan(con, me, id, "view") === null);
    return seen.get(id) ? st : { ...st, title: "A task in a plan you can't view", key: "", desc: "", plan: null };
  });
}

/** The session as `me` sees it: before the reveal, others' votes are only whether they voted. */
function view(con: Database, s: Session, me: Person, t: number): Dict {
  // Anyone who voted this round keeps their seat while away (another tab, Open in plan), so the reveal counts them.
  const seats = [...s.people.values()].filter(p => t - p.seen <= HERE_S || s.votes.has(p.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  return {
    id: s.id, name: s.name, rev: s.rev, here: present(s, t).length, revealed: s.revealed, current: s.current,
    lead: lead(s, t)?.name ?? null, can_reveal: canReveal(s, me, t),
    started_ago: Math.max(0, Math.round(t - s.started)),
    // Seconds left on the vote timer by the server's clock, so every page counts down to the same reveal.
    ends_in: s.ends === null ? null : Math.max(0, Math.round((s.ends - t) * 10) / 10),
    options: s.opts, deck: deckCards(s.opts, s.custom), deck_sp: deckSp(s.opts, s.custom),
    deck_name: s.custom?.name ?? DECK_NAMES[s.opts.deck as Builtin],
    auto: s.auto && s.auto.story === s.current ? { sp: s.auto.sp } : null,
    stories: storiesFor(con, me, s.stories),
    people: seats.map(p => {
      const card = s.votes.get(p.id);
      const out: Dict = { id: p.id, name: p.name, watching: p.watching, voted: card !== undefined, me: p.id === me.id };
      if (card !== undefined && (s.revealed || p.id === me.id)) out.card = card;
      return out;
    }),
  };
}

const nextStory = (s: Session) => nextOf(s.stories, s.current);

/** A new round on the current story: no votes, cards hidden, the timer (if on) starting now. */
function newRound(s: Session, t: number) {
  s.started = t;
  s.revealed = false;
  s.votes.clear();
  s.auto = null;
  s.ends = s.opts.timer && s.current ? t + s.opts.timer : null;
}

function setCurrent(s: Session, id: string | null, t: number) {
  s.current = id;
  newRound(s, t);
}

/** The value a reveal agrees on under the auto-point rule, or null: no rule, fewer than two value cards, a "not sure",
 * votes too far apart, or an agreed card worth no points (a size with size_points off). Under near, two cards side by
 * side take the more picked, a tie the higher (as the page's preselected final estimate). sp: each card's points, as
 * deckSp; numbers by default. */
export function consensus(cards: string[], deck: readonly string[], rule: AutoPoint, sp: readonly (number | null)[] = deck.map(Number)): number | null {
  if (rule === "off" || cards.includes("?")) return null;
  const vals = cards.filter(c => deck.includes(c)).map(c => sp[deck.indexOf(c)] ?? null);
  if (vals.length < 2 || vals.some(v => v === null)) return null;
  // Side by side means next to each other in points, whatever order the deck lists its cards in (#403).
  const order = [...new Set(sp.filter((v): v is number => v !== null))].sort((a, b) => a - b);
  const at = vals.map(v => order.indexOf(v!)), lo = Math.min(...at), hi = Math.max(...at);
  if (lo === hi) return order[lo]!;
  if (rule !== "near" || hi - lo > 1) return null;
  const nLo = at.filter(i => i === lo).length;
  return order[nLo > vals.length - nLo ? lo : hi]!;
}

/** Turn the cards over; with auto-point on and consensus, save the agreed value (a story whose plan is gone falls back
 * to picking by hand). */
function doReveal(con: Database, user: string, s: Session) {
  s.revealed = true;
  s.ends = null;
  s.opts.reveal_at = null;
  const cur = s.stories.find(x => x.id === s.current);
  const sp = cur ? consensus([...s.votes.values()], values(s.opts, s.custom), s.opts.auto_point, deckSp(s.opts, s.custom)) : null;
  if (!cur || sp === null) return;
  const task = cur.plan ? taskSp(con, cur) : undefined;
  if (cur.plan && (task === undefined || saveToPlan(con, user, s, cur, sp, "auto-point"))) return;
  s.auto = { story: cur.id, sp, prev: cur.sp, taskPrev: task };
  cur.sp = sp;
  cur.skipped = false;
}

/** The timer ran out, or everyone present who isn't watching has voted with auto-reveal on: reveal. True when it did. */
function tick(con: Database, user: string, s: Session, t: number): boolean {
  if (s.revealed || !s.current) return false;
  const voters = present(s, t).filter(p => !p.watching);
  // An open round waits for everyone, not just who is here now: no auto-reveal.
  const all = s.opts.auto_reveal && s.opts.reveal_at === null && voters.length > 0 && voters.every(p => s.votes.has(p.id));
  if (!all && !(s.ends !== null && t >= s.ends) && !(s.opts.reveal_at !== null && t >= s.opts.reveal_at)) return false;
  doReveal(con, user, s);
  s.rev++;
  return true;
}

/** Text from the body, trimmed and cut to n characters; "" when absent. */
const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");

const listJson = (t: number) => {
  const live = [...sessions.values()].sort((a, b) => b.created - a.created);
  return {
    // The badge counts sessions someone is in, not ones left open until the 12-hour sweep.
    live: live.filter(s => present(s, t).length).length,
    sessions: live.map(s => ({ id: s.id, name: s.name, here: present(s, t).length, stories: s.stories.length, done: s.stories.filter(x => x.sp !== null).length,
      reveal_at: s.opts.reveal_at })),
    // Ended sessions (decision 98): points is the sum of the agreed estimates.
    archived: archive.map(a => ({ id: a.id, name: a.name, created: a.created, ended: a.ended, stories: a.stories.length,
      done: a.stories.filter(x => x.sp !== null).length, points: a.stories.reduce((n, x) => n + (x.sp ?? 0), 0) })),
  };
};

/** A task's Notes as its story's description (#809): each `[[…]]` link as the words the page shows for it (an item's
 * key and name, a decision's or RAID entry's type and title), since a round has no plan to look a link up in. */
function notesText(notes: unknown, data: unknown, byId: Map<unknown, Dict>): string {
  if (typeof notes !== "string") return "";
  const entry = (list: unknown, id: string) => (Array.isArray(list) ? list : []).filter(isDict).find(x => x.id === id);
  return notes.replace(LINK_RE, (_, kind: "item" | "dec" | "raid", id: string) => {
    if (kind === "item") {
      const it = byId.get(id);
      if (!it) return `(${GONE.item})`;
      const key = txt(it.type === "ext" ? it.ref : it.key, 40).trim(), name = txt(it.name, 200) || "Untitled";
      return key ? `${key} ${name}` : name;
    }
    const e = entry(get(data, kind === "dec" ? "decisions" : "raid", []), id);
    if (!e) return `(${GONE[kind]})`;
    const type = kind === "dec" ? "Decision" : txt(e.type, 20).replace(/^./, c => c.toUpperCase());
    return `${type}: ${txt(e.title, 200) || (kind === "dec" ? "Untitled decision" : "Untitled")}`;
  });
}

/** A stored plan read once, for the stories copied from it. */
interface PlanItems { name: string; data: unknown; byId: Map<unknown, Dict> }
function planItems(r: { name: string; data: string }): PlanItems {
  const data = loads(r.data), items = (get(data, "items", []) as Dict[]).filter(isDict);
  return { name: r.name, data, byId: new Map<unknown, Dict>(items.map(x => [x.id, x])) };
}

/** What a story keeps of its task: its words, and the plan's name, the feature, owner and links the round shows.
 * null when the plan holds no such task. */
function taskCopy(p: PlanItems, item: unknown) {
  const it = p.byId.get(item);
  if (it?.type !== "task") return null;
  const parent = p.byId.get(it.parent);
  const deps = (Array.isArray(it.deps) ? it.deps : []).filter(isDict).map(d => p.byId.get(d.id))
    .filter((x): x is Dict => !!x).map(x => txt(x.key, 40) || txt(x.name, 80));
  return {
    item: String(it.id), title: txt(it.name, 200) || "Untitled task", key: txt(it.key, 40), desc: txt(notesText(it.notes, p.data, p.byId), STORY_DESC_MAX),
    name: p.name, feature: parent?.type === "feat" ? txt(parent.name, 200) : "", owner: txt(it.owner, 80), deps: deps.slice(0, 20),
  };
}

/** The plan rev each plan story was last copied at; kept off the story the API returns, like addedBy. */
const copiedAt = new WeakMap<PlanRef, number>();

/** Stories follow their tasks (#812): once a plan has been saved since a story was copied from it, the story's words
 * are copied again, so the round shows the task as it is now. A poll costs one look at each plan's rev; a plan or a task
 * that has gone keeps the last copy; the plan's numbering and step stay as the page sent them. */
function refresh(con: Database, s: Session) {
  const revs = new Map<string, number | null>(), plans = new Map<string, PlanItems | null>();
  let changed = false;
  for (const st of s.stories) {
    const ref = st.plan;
    if (!ref) continue;
    if (!revs.has(ref.id)) revs.set(ref.id, (con.query("SELECT rev FROM plans WHERE id=?").get(ref.id) as { rev: number } | null)?.rev ?? null);
    const rev = revs.get(ref.id) ?? null;
    if (rev === null || copiedAt.get(ref) === rev) continue;
    copiedAt.set(ref, rev);
    if (!plans.has(ref.id)) { const r = planById(con, ref.id); plans.set(ref.id, r ? planItems(r) : null) }
    const p = plans.get(ref.id), c = p ? taskCopy(p, ref.item) : null;
    if (!c) continue;
    const words = (a: { title: string; key: string; desc: string }, b: { name: string; feature: string; owner: string; deps: string[] }) => JSON.stringify([a.title, a.key, a.desc, b.name, b.feature, b.owner, b.deps]);
    if (words(c, c) === words(st, ref)) continue;
    st.title = c.title; st.key = c.key; st.desc = c.desc;
    // In place: addedBy and copiedAt know the story by this object.
    ref.name = c.name; ref.feature = c.feature; ref.owner = c.owner; ref.deps = c.deps;
    changed = true;
  }
  if (changed) s.rev++;
}

/** A story from the body: typed (title, description), a Jira key, or a task from a plan the server looks up. */
function storyArg(con: Database, b: unknown, me: Person): Story | Reply {
  if (!isDict(b)) return err(400, "Each story must be an object");
  const base = { id: newId(), sp: null, skipped: false };
  if (b.plan !== undefined) {
    const r = typeof b.plan === "string" ? planById(con, b.plan) : null;
    if (!r) return err(404, "Plan not found");
    // Its points are saved back to the plan, so adding one needs edit access (#375).
    const no = needLevel(me, r, "edit");
    if (no) return no;
    const c = taskCopy(planItems(r), b.item);
    if (!c) return err(404, "Task not found in that plan");
    const out = {
      ...base, title: c.title, key: c.key, desc: c.desc,
      // The plan's numbering and steps are computed by the page, which sends them along to show.
      plan: { id: r.id, name: c.name, item: c.item, code: txt(b.code, 20), feature: c.feature, owner: c.owner, step: txt(b.step, 20), deps: c.deps },
    };
    if (me) addedBy.set(out.plan, me.id);
    copiedAt.set(out.plan, r.rev);
    return out;
  }
  const key = txt(b.key, 40), title = txt(b.title, 200) || key;
  if (!title) return err(400, "A story needs a title or a Jira key");
  return { ...base, title, key, desc: txt(b.desc, STORY_DESC_MAX), plan: null };
}

/** The plan task's Story points now (null when unset); undefined when the plan or the task is gone. */
function taskSp(con: Database, st: Story): number | null | undefined {
  const r = st.plan ? planById(con, st.plan.id) : null;
  const it = r ? (get(loads(r.data), "items", []) as Dict[]).find(x => isDict(x) && x.id === st.plan!.item && x.type === "task") : undefined;
  return it ? (typeof it.sp === "number" ? it.sp : null) : undefined;
}

/** Write points (or null, to clear them) to the plan task, through the normal save: a new revision, a version and the
 * change log, under the saver's name and the session's. */
function saveToPlan(con: Database, user: string, s: Session, st: Story, sp: number | null, how = "", me: Person | null = null): Reply | null {
  const r = st.plan ? planById(con, st.plan.id) : null;
  if (!r || !st.plan) return err(409, "That story's plan is gone");
  // Saving by hand checks who saves (#375); auto-point saves for whoever added the story, who could edit it then.
  const no = me && needLevel(me, r, "edit");
  if (no) return no;
  const data = loads(r.data) as Dict;
  const it = (get(data, "items", []) as Dict[]).find(x => isDict(x) && x.id === st.plan!.item && x.type === "task");
  if (!it) return err(409, "That task is no longer in its plan");
  if ((it.sp ?? null) === sp) return null;
  if (sp === null) delete it.sp;
  else it.sp = sp;
  // Auto-point saves as whoever added the story, so their field locks (#421) apply.
  // Not known (the server restarted since): a locked estimate is left for someone to save by hand.
  const by = addedBy.get(st.plan), who = me ?? (by !== undefined ? personById(con, by) : null);
  const lk = who ? needFields(who, r, loads(r.data), data) : signinOn() && lockedChange(loads(r.data), data, normLocks(loads(r.locks ?? "[]"))) ? err(403, "locked") : null;
  if (lk) return lk;
  const note = `Scrum poker: ${s.name}`;
  // "Mo via Scrum poker": the name the plan's other pages show in their update toast and History.
  savePlan(con, r.id, data, head(`${user} via Scrum poker${how ? " " + how : ""}`, 200), how ? `${note} (${how})` : note, false, me);
  return null;
}

/** Options from the body, over the current ones, with the team deck picked; a Reply when one is wrong. */
function optionsArg(con: Database, me: Person, b: Dict, o: Options, custom: Custom | null, t: number): { o: Options; custom: Custom | null } | Reply {
  const n = { ...o };
  if (b.timer !== undefined) {
    if (b.timer !== 0 && (typeof b.timer !== "number" || !Number.isInteger(b.timer) || b.timer < TIMER_MIN || b.timer > TIMER_MAX)) {
      return err(400, `timer must be 0 (off) or whole seconds from ${TIMER_MIN} to ${TIMER_MAX}`);
    }
    n.timer = b.timer;
  }
  if (b.auto_reveal !== undefined) {
    if (typeof b.auto_reveal !== "boolean") return err(400, "auto_reveal must be true or false");
    n.auto_reveal = b.auto_reveal;
  }
  if (b.deck !== undefined) {
    const own = typeof b.deck === "string" && !Object.hasOwn(DECKS, b.deck) ? teamDeck(con, me, b.deck) : null;
    if (typeof b.deck !== "string" || (!own && !Object.hasOwn(DECKS, b.deck))) return err(400, `deck must be one of ${Object.keys(DECKS).join(", ")}, or a team deck's id`);
    // The same team deck again takes its cards as they are now.
    n.deck = b.deck;
    custom = own;
  }
  if (b.auto_point !== undefined) {
    if (!AUTO_POINT.includes(b.auto_point as AutoPoint)) return err(400, `auto_point must be one of ${AUTO_POINT.join(", ")}`);
    n.auto_point = b.auto_point as AutoPoint;
  }
  if (b.size_points !== undefined) {
    if (typeof b.size_points !== "boolean") return err(400, "size_points must be true or false");
    n.size_points = b.size_points;
  }
  if (b.clock !== undefined) {
    if (typeof b.clock !== "boolean") return err(400, "clock must be true or false");
    n.clock = b.clock;
  }
  if (b.reveal_at !== undefined) {
    const v = b.reveal_at;
    if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v <= t || v > t + OPEN_MAX_S)) return err(400, "reveal_at must be null or a time within the next 14 days");
    n.reveal_at = v;
  }
  return { o: n, custom };
}

/** The live session `id`, or the answer for one that isn't there: the session's own routes and its chat (#863) ask here.
 * changed: called when a session was due to reveal or end, and did. */
export function openSession(con: Database, id: string, changed?: () => void): Session | Reply {
  sweep(con, clock.now(), changed);
  return sessions.get(id) ?? err(404, "Session not found");
}

/** /api/poker…: null for other paths. The caller has checked the module is on. */
export function routePoker(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "poker") return null;
  if (!me) return err(404, "Scrum poker needs a sign-in proxy (--trust-user-header)");
  const t = clock.now();
  sweep(con, t);
  if (p.length === 1 && method === "GET") return [listJson(t), 200];
  if (p[1] === "decks" && p.length <= 3) return routeDecks(method, p[2], b, con, me);
  if (p.length === 1 && method === "POST") {
    const name = txt(b.name, 120);
    if (!name) return err(400, "Name the session");
    if (sessions.size >= MAX_SESSIONS) return err(409, "Too many sessions are running; end one first");
    const s: Session = { id: newId(), name, rev: 1, created: t, seen: t, stories: [], current: null, started: t, revealed: false, votes: new Map(), people: new Map(), hereKey: "",
      opts: { timer: 0, auto_reveal: false, deck: "fib", auto_point: "off", size_points: true, reveal_at: null, clock: false }, ends: null, auto: null, custom: null, by: me.id };
    sessions.set(s.id, s);
    touch(s, me, t);
    return [view(con, s, me, t), 201];
  }
  if (p.length === 3 && p[1] === "archive" && method === "GET") {
    const a = archive.find(x => x.id === p[2]);
    return a ? [{ ...a, stories: storiesFor(con, me, a.stories) }, 200] : err(404, "Session not found");
  }
  const s = openSession(con, p[1] ?? "");
  if (Array.isArray(s)) return s;
  const rev = s.rev, open = s.opts.reveal_at !== null;
  const out = sessionAct(method, p, q, b, con, me, user, s, t);
  if (open || s.opts.reveal_at !== null) { if (s.rev !== rev || !sessions.has(s.id)) keep(con, s) }
  return out;
}

/** /api/poker/<id>…, on a session that exists. */
function sessionAct(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person, user: string, s: Session, t: number): Reply {
  const act = p.slice(2).join("/");
  if (act === "" && method === "GET") {
    touch(s, me, t);
    tick(con, user, s, t);
    refresh(con, s);
    if (q.get("rev") === String(s.rev)) return [{ rev: s.rev, unchanged: true }, 200];
    return [view(con, s, me, t), 200];
  }
  if (act === "leave" && method === "POST") {
    s.people.delete(me.id);
    s.votes.delete(me.id);
    s.rev++;
    checkHere(s, t);
    return [{ left: s.id }, 200];
  }
  if (act === "end" && method === "POST") {
    // An empty session has nothing to look back at: it isn't archived.
    if (s.stories.length) close(con, s, t);
    else drop(s);
    return [{ ended: s.id }, 200];
  }
  touch(s, me, t);
  // A timer that ran out reveals before anything else, so a vote after it is refused like any vote after a reveal.
  tick(con, user, s, t);
  const changed = (): Reply => { s.rev++; tick(con, user, s, t); return [view(con, s, me, t), 200] };
  const story = (id: unknown) => s.stories.find(x => x.id === id);
  if (act === "join" && method === "POST") return [view(con, s, me, t), 200];
  if (act === "watch" && method === "POST") {
    if (typeof b.on !== "boolean") return err(400, "on must be true or false");
    s.people.get(me.id)!.watching = b.on;
    if (b.on) s.votes.delete(me.id);
    return changed();
  }
  if (act === "options" && method === "POST") {
    const oc = optionsArg(con, me, b, s.opts, s.custom, t);
    if (Array.isArray(oc)) return oc;
    const { o, custom } = oc;
    // reveal_at belongs to a round still being voted on; setting it stops the vote timer, which it replaces.
    if (b.reveal_at !== undefined && b.reveal_at !== null) {
      if (s.revealed || !s.current) return err(409, "Leave a round open while it's being voted on");
      s.ends = null;
      s.openBy = user;
    }
    const deck = o.deck !== s.opts.deck || JSON.stringify(custom) !== JSON.stringify(s.custom), timer = o.timer !== s.opts.timer;
    s.opts = o;
    s.custom = custom;
    // Another deck's cards don't match the votes: the round starts over. A timer set mid-round runs from now.
    // After a reveal too, unless auto-point saved from it (Undo needs that round).
    if (deck && !s.auto) newRound(s, t);
    else if (timer && !s.revealed && o.reveal_at === null) s.ends = o.timer && s.current ? t + o.timer : null;
    return changed();
  }
  if (act === "stories" && method === "POST") {
    if (!Array.isArray(b.stories) || !b.stories.length) return err(400, "stories must be a list of stories");
    if (s.stories.length + b.stories.length > MAX_STORIES) return err(400, `A session holds up to ${MAX_STORIES} stories`);
    const add: Story[] = [];
    for (const x of b.stories) {
      const st = storyArg(con, x, me);
      if (Array.isArray(st)) return st;
      add.push(st);
    }
    s.stories.push(...add);
    if (s.current === null) setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (act === "stories" && method === "PUT") {
    const order = b.order;
    if (!Array.isArray(order) || order.length !== s.stories.length || new Set(order).size !== order.length || !order.every(id => story(id))) {
      return err(400, "order must list every story id once");
    }
    s.stories = order.map(id => story(id)!);
    return changed();
  }
  if (act === "stories/remove" && method === "POST") {
    const ids = b.ids;
    if (!Array.isArray(ids) || !ids.length || !ids.every(id => story(id))) return err(400, "ids must list story ids in this session");
    const gone = new Set(ids);
    s.stories = s.stories.filter(x => !gone.has(x.id));
    if (s.current !== null && gone.has(s.current)) setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (p.length === 4 && p[2] === "stories" && method === "DELETE") {
    if (!story(p[3])) return err(404, "Story not found");
    s.stories = s.stories.filter(x => x.id !== p[3]);
    if (s.current === p[3]) setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (act === "current" && method === "POST") {
    if (!story(b.story)) return err(404, "Story not found");
    if (s.current !== b.story) setCurrent(s, b.story as string, t);
    return changed();
  }
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (!s.current) return err(409, "No story to estimate; add one first");
  const cur = story(s.current)!;
  // Votes and moves name the story they're for, so two Skips at once skip one story, and a vote never lands on a story
  // its voter didn't see.
  if (["vote", "reveal", "countdown", "revote", "skip", "save", "next", "undo"].includes(act) && b.story !== s.current) {
    return err(409, "Someone moved on; here's the current story", { session: view(con, s, me, t) });
  }
  if (act === "vote") {
    if (s.revealed) return err(409, "The cards are already revealed", { session: view(con, s, me, t) });
    const deck = deckCards(s.opts, s.custom);
    if (b.card === null) s.votes.delete(me.id);
    else if (typeof b.card === "string" && deck.includes(b.card)) {
      s.votes.set(me.id, b.card);
      s.people.get(me.id)!.watching = false;
    } else return err(400, `card must be one of ${deck.join(", ")}, or null`);
    return changed();
  }
  if (act === "reveal") {
    if (s.revealed) return changed();
    if (!canReveal(s, me, t)) return err(403, `Only ${lead(s, t)!.name} or an admin can reveal the cards`, { session: view(con, s, me, t) });
    doReveal(con, user, s);
    return changed();
  }
  if (act === "countdown") {
    // 3, 2, 1 on every page, then the cards turn over as at a vote timer's end (#819). Anyone starts it: the owner's
    // call, knowing it lets anyone reveal three seconds on. Started again, or with a timer nearly out, the end never
    // moves back.
    if (!s.revealed) s.ends = Math.min(s.ends ?? Infinity, t + COUNTDOWN_S);
    return changed();
  }
  if (act === "revote") {
    if (s.auto?.story === cur.id) return err(409, "Undo the saved estimate first");
    newRound(s, t);
    return changed();
  }
  if (act === "skip") {
    cur.skipped = true;
    setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (act === "next") {
    setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (act === "undo") {
    const a = s.auto;
    if (!a || a.story !== cur.id) return err(409, "Nothing to undo");
    // A task deleted since has nothing to put back; one edited since keeps the newer points.
    const task = cur.plan ? taskSp(con, cur) : undefined;
    if (task !== undefined && task !== a.sp) {
      s.auto = null;
      s.rev++;
      return err(409, "The task changed since; nothing undone", { session: view(con, s, me, t) });
    }
    if (task !== undefined && a.taskPrev !== undefined) {
      const bad = saveToPlan(con, user, s, cur, a.taskPrev, "undo", me);
      if (bad) return bad;
    }
    cur.sp = a.prev;
    s.auto = null;
    return changed();
  }
  if (act === "save") {
    if (!s.revealed) return err(409, "Reveal the cards first");
    const sp = spArg(b.sp, "sp", false);
    if (Array.isArray(sp)) return sp;
    if (cur.plan) {
      const bad = saveToPlan(con, user, s, cur, sp, "", me);
      if (bad) return bad;
    }
    cur.sp = sp;
    cur.skipped = false;
    setCurrent(s, nextStory(s), t);
    return changed();
  }
  return err(404, "Unknown endpoint");
}
