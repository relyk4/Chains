// Scrum poker (#157): live estimating sessions anyone signed in can join, from any team (decision 91). Sessions live
// only in this process's memory: nothing about them, votes included, is ever written to the database. A session goes
// when someone ends it or after 12 hours with nobody in it. Only a saved estimate for a story from a plan lasts: it is
// written to that task's Story points through the normal plan save, so History shows who saved it.
// Live updates are polling (decision 92): each session has a revision, and GET /api/poker/<id>?rev=N answers
// {rev, unchanged: true} until something changed, so the page can ask about once a second for almost nothing.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { display } from "./people";
import { planById, savePlan } from "./plans";
import { err, type Reply } from "./routes";
import { spArg } from "./sprints";

/** The only deck: Fibonacci, plus not sure and need a break. */
export const DECK = ["0", "0.5", "1", "2", "3", "5", "8", "13", "21", "?", "coffee"];
/** Seen in the last 20 seconds is here. */
const HERE_S = 20;
/** Nobody here for 12 hours: the session is deleted. */
const IDLE_S = 12 * 3600;
const MAX_SESSIONS = 100, MAX_STORIES = 200;

interface PlanRef { id: string; name: string; item: string; code: string; feature: string; owner: string; step: string; deps: string[] }
interface Story { id: string; title: string; key: string; desc: string; sp: number | null; skipped: boolean; plan: PlanRef | null }
interface Seat { id: number; name: string; seen: number; watching: boolean }
interface Session {
  id: string; name: string; rev: number; created: number; seen: number;
  stories: Story[]; current: string | null; started: number; revealed: boolean;
  votes: Map<number, string>; people: Map<number, Seat>; hereKey: string;
}

/** Exported for the unit test, which ages a seat. */
export const sessions = new Map<string, Session>();
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** Drop sessions nobody has been in for IDLE_S. Runs on every poker request, which is the only way to see them. */
function sweep(t: number) {
  for (const [id, s] of sessions) if (t - s.seen > IDLE_S) sessions.delete(id);
}

const present = (s: Session, t: number) => [...s.people.values()].filter(p => t - p.seen <= HERE_S);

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

/** The session as `me` sees it: before the reveal, others' votes are only whether they voted. */
function view(s: Session, me: Person, t: number): Dict {
  // Anyone who voted this round keeps their seat while away (another tab, Open in plan), so the reveal counts them.
  const seats = [...s.people.values()].filter(p => t - p.seen <= HERE_S || s.votes.has(p.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  return {
    id: s.id, name: s.name, rev: s.rev, here: present(s, t).length, revealed: s.revealed, current: s.current,
    started_ago: Math.max(0, Math.round(t - s.started)),
    stories: s.stories,
    people: seats.map(p => {
      const card = s.votes.get(p.id);
      const out: Dict = { id: p.id, name: p.name, watching: p.watching, voted: card !== undefined, me: p.id === me.id };
      if (card !== undefined && (s.revealed || p.id === me.id)) out.card = card;
      return out;
    }),
  };
}

/** The next story to estimate after the current one: not estimated, not skipped; then from the top; else none. */
function nextStory(s: Session): string | null {
  const open = (x: Story) => x.sp === null && !x.skipped && x.id !== s.current;
  const i = s.stories.findIndex(x => x.id === s.current);
  return (s.stories.slice(i + 1).find(open) ?? s.stories.find(open))?.id ?? null;
}

function setCurrent(s: Session, id: string | null, t: number) {
  s.current = id;
  s.started = t;
  s.revealed = false;
  s.votes.clear();
}

/** Text from the body, trimmed and cut to n characters; "" when absent. */
const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");

const listJson = (t: number) => {
  const live = [...sessions.values()].sort((a, b) => b.created - a.created);
  return {
    // The badge counts sessions someone is in, not ones left open until the 12-hour sweep.
    live: live.filter(s => present(s, t).length).length,
    sessions: live.map(s => ({ id: s.id, name: s.name, here: present(s, t).length, stories: s.stories.length, done: s.stories.filter(x => x.sp !== null).length })),
  };
};

/** A story from the body: typed (title, description), a Jira key, or a task from a plan the server looks up. */
function storyArg(con: Database, b: unknown): Story | Reply {
  if (!isDict(b)) return err(400, "Each story must be an object");
  const base = { id: newId(), sp: null, skipped: false };
  if (b.plan !== undefined) {
    const r = typeof b.plan === "string" ? planById(con, b.plan) : null;
    if (!r) return err(404, "Plan not found");
    const items = (get(loads(r.data), "items", []) as Dict[]).filter(isDict);
    const it = items.find(x => x.id === b.item && x.type === "task");
    if (!it) return err(404, "Task not found in that plan");
    const byId = new Map(items.map(x => [x.id, x]));
    const parent = byId.get(it.parent);
    const deps = (Array.isArray(it.deps) ? it.deps : []).filter(isDict).map(d => byId.get(d.id))
      .filter((x): x is Dict => !!x).map(x => txt(x.key, 40) || txt(x.name, 80));
    return {
      ...base, title: txt(it.name, 200) || "Untitled task", key: txt(it.key, 40), desc: txt(it.notes, 2000),
      // The plan's numbering and steps are computed by the page, which sends them along to show.
      plan: { id: r.id, name: r.name, item: String(it.id), code: txt(b.code, 20), feature: parent?.type === "feat" ? txt(parent.name, 200) : "",
        owner: txt(it.owner, 80), step: txt(b.step, 20), deps: deps.slice(0, 20) },
    };
  }
  const key = txt(b.key, 40), title = txt(b.title, 200) || key;
  if (!title) return err(400, "A story needs a title or a Jira key");
  return { ...base, title, key, desc: txt(b.desc, 2000), plan: null };
}

/** Write the agreed points to the plan task, through the normal save: a new revision, a version and the change log,
 * under the saver's name and the session's. */
function saveToPlan(con: Database, user: string, s: Session, st: Story, sp: number): Reply | null {
  const r = st.plan ? planById(con, st.plan.id) : null;
  if (!r || !st.plan) return err(409, "That story's plan is gone");
  const data = loads(r.data) as Dict;
  const it = (get(data, "items", []) as Dict[]).find(x => isDict(x) && x.id === st.plan!.item && x.type === "task");
  if (!it) return err(409, "That task is no longer in its plan");
  if (it.sp === sp) return null;
  it.sp = sp;
  const note = `Scrum poker: ${s.name}`;
  savePlan(con, r.id, data, head(`${user} (${note})`, 200), note);
  return null;
}

/** /api/poker…: null for other paths. The caller has checked the module is on. */
export function routePoker(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "poker") return null;
  if (!me) return err(404, "Scrum poker needs a sign-in proxy (--trust-user-header)");
  const t = now();
  sweep(t);
  if (p.length === 1 && method === "GET") return [listJson(t), 200];
  if (p.length === 1 && method === "POST") {
    const name = txt(b.name, 120);
    if (!name) return err(400, "Name the session");
    if (sessions.size >= MAX_SESSIONS) return err(409, "Too many sessions are running; end one first");
    const s: Session = { id: newId(), name, rev: 1, created: t, seen: t, stories: [], current: null, started: t, revealed: false, votes: new Map(), people: new Map(), hereKey: "" };
    sessions.set(s.id, s);
    touch(s, me, t);
    return [view(s, me, t), 201];
  }
  const s = sessions.get(p[1] ?? "");
  if (!s) return err(404, "Session not found");
  const act = p.slice(2).join("/");
  if (act === "" && method === "GET") {
    touch(s, me, t);
    if (q.get("rev") === String(s.rev)) return [{ rev: s.rev, unchanged: true }, 200];
    return [view(s, me, t), 200];
  }
  if (act === "leave" && method === "POST") {
    s.people.delete(me.id);
    s.votes.delete(me.id);
    s.rev++;
    checkHere(s, t);
    return [{ left: s.id }, 200];
  }
  if (act === "end" && method === "POST") {
    sessions.delete(s.id);
    return [{ ended: s.id }, 200];
  }
  touch(s, me, t);
  const changed = (): Reply => { s.rev++; return [view(s, me, t), 200] };
  const story = (id: unknown) => s.stories.find(x => x.id === id);
  if (act === "join" && method === "POST") return [view(s, me, t), 200];
  if (act === "watch" && method === "POST") {
    if (typeof b.on !== "boolean") return err(400, "on must be true or false");
    s.people.get(me.id)!.watching = b.on;
    if (b.on) s.votes.delete(me.id);
    return changed();
  }
  if (act === "stories" && method === "POST") {
    if (!Array.isArray(b.stories) || !b.stories.length) return err(400, "stories must be a list of stories");
    if (s.stories.length + b.stories.length > MAX_STORIES) return err(400, `A session holds up to ${MAX_STORIES} stories`);
    const add: Story[] = [];
    for (const x of b.stories) {
      const st = storyArg(con, x);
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
  if (["vote", "reveal", "revote", "skip", "save"].includes(act) && b.story !== s.current) {
    return err(409, "Someone moved on; here's the current story", { session: view(s, me, t) });
  }
  if (act === "vote") {
    if (s.revealed) return err(409, "The cards are already revealed");
    if (b.card === null) s.votes.delete(me.id);
    else if (typeof b.card === "string" && DECK.includes(b.card)) {
      s.votes.set(me.id, b.card);
      s.people.get(me.id)!.watching = false;
    } else return err(400, `card must be one of ${DECK.join(", ")}, or null`);
    return changed();
  }
  if (act === "reveal") { s.revealed = true; return changed() }
  if (act === "revote") { s.revealed = false; s.votes.clear(); return changed() }
  if (act === "skip") {
    cur.skipped = true;
    setCurrent(s, nextStory(s), t);
    return changed();
  }
  if (act === "save") {
    if (!s.revealed) return err(409, "Reveal the cards first");
    const sp = spArg(b.sp, "sp", false);
    if (Array.isArray(sp)) return sp;
    if (cur.plan) {
      const bad = saveToPlan(con, user, s, cur, sp!);
      if (bad) return bad;
    }
    cur.sp = sp;
    cur.skipped = false;
    setCurrent(s, nextStory(s), t);
    return changed();
  }
  return err(404, "Unknown endpoint");
}
