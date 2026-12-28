// What's new (#988, decision 279): which entries the signed-in person has read, so it follows them to any computer. The
// page owns the entries; the server keeps only ids, one row a person, and only ever adds to it.
import type { Database } from "bun:sqlite";
import { MAX_NEWS, mergeNews, newsSeen, type NewsSeen } from "../shared/news";
import type { Person } from "./access";
import { loads, now, type Dict } from "./compat";
import { err, type Reply } from "./routes";

/** Makes the table. Whoever had signed in before it existed starts at the first entry, so they hear of the updates that
 * came with it; anyone later has no row, and their first visit sets their start. */
export function initNews(con: Database): void {
  if (con.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='whats_new'").get()) return;
  con.run("CREATE TABLE whats_new(person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE, start INTEGER, seen TEXT NOT NULL DEFAULT '[]', updated REAL NOT NULL)");
  con.query("INSERT INTO whats_new(person_id, start, updated) SELECT id, 0, ? FROM people WHERE last_seen IS NOT NULL").run(now());
}

function mine(con: Database, me: Person): NewsSeen {
  const r = con.query("SELECT start, seen FROM whats_new WHERE person_id=?").get(me.id) as { start: number | null; seen: string } | null;
  return r ? { start: r.start, seen: loads(r.seen) as string[] } : { start: null, seen: [] };
}

/** /api/whatsnew: GET what you have read, {start, seen}; POST {start?, seen?} adds to it. Only ever your own. */
export function routeNews(method: string, p: string[], b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "whatsnew") return null;
  if (!me) return err(404, "What's new is kept per person behind a sign-in (--trust-user-header)");
  if (p.length !== 1 || (method !== "GET" && method !== "POST")) return err(404, "Unknown endpoint");
  if (method === "GET") return [mine(con, me), 200];
  const more = newsSeen(b);
  if (!more) return err(400, `start must be a whole number up to ${MAX_NEWS} and seen a list of entry ids`);
  const all = mergeNews(mine(con, me), more);
  con.query("INSERT INTO whats_new(person_id, start, seen, updated) VALUES(?,?,?,?) ON CONFLICT(person_id) DO UPDATE SET start=excluded.start, seen=excluded.seen, updated=excluded.updated")
    .run(me.id, all.start, JSON.stringify(all.seen), now());
  return [all, 200];
}
