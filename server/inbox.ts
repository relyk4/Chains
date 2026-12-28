// Watching and the inbox (#384, decision 152). A person watches a plan or an item of it; a save that changes what they
// watch, a comment on it, an @mention of them in a comment, or a task made theirs (its owner linked to them) puts an
// entry in their inbox. Server-side, per person, behind a sign-in; nothing is sent anywhere, the page polls the count.
// An entry holds ids, not plan text: item names and the plan's name are read when the inbox is, and entries of a plan
// the person can no longer view are left out (and of a deleted plan, gone with it).
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import type { Person } from "./access";
import { isDict, loads, lower, now, type Dict } from "./compat";
import { listedFilter } from "./groups";
import { linkWords } from "./linktext";
import { BY_NAME, display } from "./people";
import { planLevel, type AccessRow } from "./planaccess";
import { err, type Reply } from "./routes";

export const INBOX_SCHEMA = `
CREATE TABLE IF NOT EXISTS watches(
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, item_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(person_id, plan_id, item_id));
CREATE INDEX IF NOT EXISTS ix_watches_plan ON watches(plan_id, item_id);
CREATE TABLE IF NOT EXISTS inbox(
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  at REAL NOT NULL, kind TEXT NOT NULL, plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  items TEXT NOT NULL DEFAULT '[]', n INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '', comment_id INTEGER, read REAL);
CREATE INDEX IF NOT EXISTS ix_inbox_person ON inbox(person_id, id);
`;

/** Entries kept per person, and for how long; watches per person. */
export const INBOX_MAX = 200, INBOX_DAYS = 90, WATCH_MAX = 1000;
/** Saves by the same person within this many seconds add to one unread change entry instead of a new one. */
const MERGE_S = 600;
/** Item ids an entry keeps. */
const ITEMS_MAX = 20;

type Kind = "change" | "comment" | "mention" | "assign";
interface Row { id: number; person_id: number; at: number; kind: Kind; plan_id: string; items: string; n: number; by_name: string; comment_id: number | null; read: number | null }
type PlanAcc = AccessRow & { id: string; name: string; data: string };
type PlanSeen = AccessRow & { id: string; name: string };

const people = (con: Database, ids: Iterable<number>) => {
  const list = [...new Set(ids)];
  return list.length ? con.query(`SELECT * FROM people WHERE id IN (${list.map(() => "?").join(",")})`).all(...list) as Person[] : [];
};
const canView = (p: Person, plan: AccessRow) => planLevel(p, plan) !== "none";

function put(con: Database, to: number, kind: Kind, pid: string, items: string[], byName: string, comment: number | null = null) {
  const at = now(), ids = [...new Set(items)].slice(0, ITEMS_MAX);
  // An entry is per plan: a change to the plan itself names no item.
  // Autosave saves every few seconds: one person's run of edits is one entry until it is read.
  if (kind === "change") {
    const last = con.query("SELECT * FROM inbox WHERE person_id=? AND kind='change' AND plan_id=? AND by_name=? AND read IS NULL AND at>? ORDER BY id DESC LIMIT 1")
      .get(to, pid, byName, at - MERGE_S) as Row | null;
    if (last) {
      const all = [...new Set([...(loads(last.items) as string[]), ...items])];
      con.query("UPDATE inbox SET at=?, items=?, n=? WHERE id=?").run(at, JSON.stringify(all.slice(0, ITEMS_MAX)), all.length, last.id);
      return;
    }
  }
  con.query("INSERT INTO inbox(person_id, at, kind, plan_id, items, n, by_name, comment_id) VALUES (?,?,?,?,?,?,?,?)")
    .run(to, at, kind, pid, JSON.stringify(ids), new Set(items).size, byName, comment);
  // Mentions are kept out of the cap, so a busy plan's changes can't push out someone asking you directly; age still ends them.
  con.query("DELETE FROM inbox WHERE person_id=? AND (at < ? OR (kind<>'mention' AND id <= (SELECT id FROM inbox WHERE person_id=? AND kind<>'mention' ORDER BY id DESC LIMIT 1 OFFSET ?)))")
    .run(to, at - INBOX_DAYS * 86400, to, INBOX_MAX);
}

/** Who watches the plan or any of `items`, but not `by`; with `other` (a change to the plan itself, such as its
 * releases or settings), everyone watching the whole plan, even with no item named. */
function watchers(con: Database, pid: string, items: string[], by: number | null, other = false): Map<number, string[]> {
  const rows = con.query("SELECT person_id, item_id FROM watches WHERE plan_id=?").all(pid) as { person_id: number; item_id: string }[];
  const set = new Set(items), out = new Map<number, Set<string>>();
  for (const r of rows) {
    if (r.person_id === by || (r.item_id && !set.has(r.item_id)) || (!r.item_id && !items.length && !other)) continue;
    const s = out.get(r.person_id) ?? new Set<string>();
    for (const i of r.item_id ? [r.item_id] : items) s.add(i);
    out.set(r.person_id, s);
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/** After a save (savePlan): watchers of what changed hear of it, and a task whose owner is newly linked to someone is
 * theirs. changed: the item ids the change log names; old and data: the plan before and after. */
export function notifySave(con: Database, plan: PlanAcc, changed: string[], other: boolean, old: Dict, data: Dict, byName: string, by: number | null) {
  const itemsOf = (d: Dict) => (Array.isArray(d.items) ? d.items : []).filter(isDict);
  const was = new Map(itemsOf(old).map(i => [String(i.id), i.ownerId]));
  const assigned = new Map<number, string[]>();
  for (const i of itemsOf(data)) {
    const o = i.ownerId, id = String(i.id);
    if (typeof o === "number" && o !== by && was.get(id) !== o && i.type === "task") assigned.set(o, [...assigned.get(o) ?? [], id]);
  }
  const w = changed.length || other ? watchers(con, plan.id, changed, by, other) : new Map<number, string[]>();
  const ps = new Map(people(con, [...w.keys(), ...assigned.keys()]).map(p => [p.id, p]));
  for (const [id, items] of assigned) { const p = ps.get(id); if (p && canView(p, plan)) put(con, id, "assign", plan.id, items, byName) }
  for (const [id, items] of w) {
    // A task made yours is said once, as an assignment, not also as a change.
    const mine = new Set(assigned.get(id) ?? []), rest = items.filter(i => !mine.has(i)), p = ps.get(id);
    if (p && canView(p, plan) && (rest.length || !mine.size)) put(con, id, "change", plan.id, rest, byName);
  }
}

/** Finds the people a text @mentions, by the name shown for them or their sign-in id (#693), among those who can view
 * the plan (someone who can't, with the same name, doesn't use the name up): each with the words that matched, in lower case. The people are read once, on the first text with an @. */
export function mentionsOf(con: Database, plan: AccessRow): (body: string) => { p: Person; n: string }[] {
  let all: { p: Person; n: string }[] | null = null;
  return body => {
    if (!body.includes("@")) return [];
    // Longest name first, each match used up, so "@Pat Manager" doesn't also mention a "Pat".
    all ??= (con.query("SELECT * FROM people").all() as Person[]).filter(p => canView(p, plan)).flatMap(p => [...new Set([p.login, display(p)].map(n => n.toLowerCase()))].map(n => ({ p, n }))).sort((a, b) => b.n.length - a.n.length);
    let low = body.toLowerCase();
    const out: { p: Person; n: string }[] = [];
    for (const { p, n } of all) {
      if (!low.includes("@" + n)) continue;
      const m = new RegExp(`(^|[^\\w@])@${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).exec(low);
      if (!m) continue;
      low = low.slice(0, m.index) + " ".repeat(m[0].length) + low.slice(m.index + m[0].length);
      out.push({ p, n });
    }
    return out;
  };
}

/** GET /api/plans/<pid>/mentions?q=: up to 8 listed people who can view the plan and whose shown name has q in it, names
 * starting with it first. `mention` is what to type after the @: the name, or the sign-in id when two who can view the plan share the name,
 * the hidden ones counted. */
export function mentionable(con: Database, plan: AccessRow, me: Person, q: string): Dict[] {
  const s = lower(q.trim()), listed = listedFilter(con, me);
  const all = (con.query(`SELECT * FROM people ORDER BY ${BY_NAME}`).all() as Person[]).filter(p => canView(p, plan)).map(p => ({ p, name: display(p) }));
  const n = new Map<string, number>();
  for (const x of all) n.set(lower(x.name), (n.get(lower(x.name)) ?? 0) + 1);
  const rank = (name: string) => (lower(name).startsWith(s) ? 0 : 1);
  return all.filter(x => listed(x.p) && lower(x.name).includes(s)).sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 8)
    .map(({ p, name }) => ({ id: p.id, name, mention: n.get(lower(name))! > 1 ? p.login : name }));
}

/** An edit that adds a mention tells who it names, once; everyone else has heard of the comment already. */
export function notifyEdit(con: Database, plan: PlanAcc, item: string, comment: number, was: string, body: string, me: Person, byName: string) {
  const find = mentionsOf(con, plan), before = new Set(find(was).map(x => x.p.id));
  for (const id of new Set(find(body).map(x => x.p.id))) if (id !== me.id && !before.has(id)) put(con, id, "mention", plan.id, [item], byName, comment);
}

/** After a comment: who is @mentioned (by name or sign-in id) hears of it as a mention, other watchers as a comment. */
export function notifyComment(con: Database, plan: PlanAcc, item: string, comment: number, body: string, me: Person, byName: string) {
  const mentioned = new Set(mentionsOf(con, plan)(body).map(x => x.p.id).filter(id => id !== me.id));
  for (const id of mentioned) put(con, id, "mention", plan.id, [item], byName, comment);
  const w = watchers(con, plan.id, [item], me.id), ps = new Map(people(con, w.keys()).map(p => [p.id, p]));
  for (const id of w.keys()) { const p = ps.get(id); if (p && !mentioned.has(id) && canView(p, plan)) put(con, id, "comment", plan.id, [item], byName, comment) }
}

/** /api/plans/<pid>/watch: GET what you watch in the plan; PUT {item?, on} to watch it or one of its items, or stop. */
export function routeWatch(method: string, rest: string[], plan: PlanAcc, b: Dict, con: Database, me: Person | null): Reply | null {
  if (rest[0] !== "watch" || rest.length !== 1) return null;
  if (!me) return err(404, "Watching needs a sign-in proxy (--trust-user-header)");
  const mine = () => {
    const rows = con.query("SELECT item_id FROM watches WHERE person_id=? AND plan_id=?").all(me.id, plan.id) as { item_id: string }[];
    return { plan: rows.some(r => !r.item_id), items: rows.filter(r => r.item_id).map(r => r.item_id) };
  };
  if (method === "GET") return [mine(), 200];
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (typeof b.on !== "boolean") return err(400, "on must be true or false");
  const item = b.item ?? "";
  if (typeof item !== "string" || (item && !ID.test(item))) return err(400, "Item id must be 1 to 64 letters, digits, - or _");
  if (b.on && item) {
    const d = loads(plan.data) as Dict;
    if (!(Array.isArray(d.items) ? d.items : []).some(i => isDict(i) && i.id === item)) return err(404, "Item not found");
  }
  if (b.on) {
    const n = (con.query("SELECT COUNT(*) n FROM watches WHERE person_id=?").get(me.id) as { n: number }).n;
    if (n >= WATCH_MAX) return err(409, `You can watch up to ${WATCH_MAX} plans and items`);
    con.query("INSERT OR IGNORE INTO watches(person_id, plan_id, item_id) VALUES (?,?,?)").run(me.id, plan.id, item);
  } else con.query("DELETE FROM watches WHERE person_id=? AND plan_id=? AND item_id=?").run(me.id, plan.id, item);
  return [mine(), 200];
}

/** The rows of plans `me` can view, each plan read once. */
function visible(con: Database, me: Person, rows: Row[]) {
  const plans = new Map<string, PlanSeen | null>();
  for (const r of rows) if (!plans.has(r.plan_id)) {
    const p = con.query("SELECT id, name, access, creator_id, team_id FROM plans WHERE id=?").get(r.plan_id) as PlanSeen | null;
    plans.set(r.plan_id, p && canView(me, p) ? p : null);
  }
  return { rows: rows.filter(r => plans.get(r.plan_id)), plans };
}
const unread = (con: Database, me: Person) =>
  visible(con, me, con.query("SELECT id, plan_id FROM inbox WHERE person_id=? AND read IS NULL").all(me.id) as Row[]).rows.length;

/** /api/inbox (GET ?limit=), /api/inbox/count (GET), /api/inbox/read (POST {ids} or {all: true}). null for other paths. */
export function routeInbox(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "inbox") return null;
  if (!me) return err(404, "The inbox needs a sign-in proxy (--trust-user-header)");
  if (p.length === 2 && p[1] === "count" && method === "GET") return [{ unread: unread(con, me) }, 200];
  if (p.length === 2 && p[1] === "read" && method === "POST") {
    if (b.all === true) con.query("UPDATE inbox SET read=? WHERE person_id=? AND read IS NULL").run(now(), me.id);
    else {
      if (!Array.isArray(b.ids) || !b.ids.every(x => Number.isInteger(x))) return err(400, "ids must be a list of entry ids, or all: true");
      const st = con.query("UPDATE inbox SET read=? WHERE person_id=? AND id=? AND read IS NULL");
      for (const id of b.ids as number[]) st.run(now(), me.id, id);
    }
    return [{ unread: unread(con, me) }, 200];
  }
  if (p.length !== 1 || method !== "GET") return err(404, "Unknown endpoint");
  const limit = Math.min(INBOX_MAX, Math.max(1, Number.parseInt(q.get("limit") ?? "50", 10) || 50));
  const all = con.query("SELECT * FROM inbox WHERE person_id=? ORDER BY id DESC").all(me.id) as Row[];
  const { rows, plans } = visible(con, me, all);
  // Each plan read once: its data, and its items by id.
  const read = new Map<string, { d: Dict; items: Map<string, Dict> }>();
  const planOf = (pid: string) => {
    let m = read.get(pid);
    if (!m) {
      const d = loads((con.query("SELECT data FROM plans WHERE id=?").get(pid) as { data: string }).data) as Dict;
      read.set(pid, m = { d, items: new Map((Array.isArray(d.items) ? d.items : []).filter(isDict).map(i => [String(i.id), i])) });
    }
    return m;
  };
  const nameOf = (pid: string, id: string) => { const i = planOf(pid).items.get(id); return i && (typeof i.name === "string" ? i.name : "") };
  // A link in the comment reads as what it points at, and is written out before the cut, which could split it.
  const excerpt = (pid: string, body: string) => linkWords(body, planOf(pid).d, id => planOf(pid).items.get(id)).slice(0, 200);
  const entries = rows.slice(0, limit).map(r => {
    const c = r.comment_id === null ? null : con.query("SELECT body FROM item_comments WHERE id=? AND deleted IS NULL").get(r.comment_id) as { body: string } | null;
    return { id: r.id, at: r.at, kind: r.kind, by: r.by_name, read: r.read !== null, plan: { id: r.plan_id, name: plans.get(r.plan_id)!.name },
      items: (loads(r.items) as string[]).map(id => ({ id, name: nameOf(r.plan_id, id) ?? null })), n: r.n,
      ...(c ? { comment: excerpt(r.plan_id, c.body) } : {}) };
  });
  return [{ entries, unread: rows.filter(r => r.read === null).length }, 200];
}
