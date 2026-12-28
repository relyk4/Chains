// Comments on plan items (#376, decision 121): a thread per item, kept in their own table rather than the plan JSON, so
// posting one makes no rev, no version, no change-log row and no conflict. A comment is keyed by plan and item id; an
// item deleted from the plan keeps its comments (hidden, since the page only asks for items it has), so Undo brings
// them back. Deleting a comment only marks it, which the poll revision sees. They need a sign-in, like retros.
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import { can, type Person } from "./access";
import { loads, now, type Dict } from "./compat";
import type { PlanRow } from "./plans";
import { signed } from "./people";
import { mentionable, mentionsOf, notifyComment, notifyEdit } from "./inbox";
import { err, type Reply } from "./routes";

export const COMMENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS item_comments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, item_id TEXT NOT NULL,
  by INTEGER NOT NULL, by_name TEXT NOT NULL, body TEXT NOT NULL, created REAL NOT NULL, edited REAL, deleted REAL);
CREATE INDEX IF NOT EXISTS ix_item_comments ON item_comments(plan_id, item_id, id);
`;

/** Longest comment, in characters; most comments on one item. */
export const COMMENT_MAX = 2000, COMMENTS_PER_ITEM = 500;


interface Row { id: number; item_id: string; by: number; by_name: string; body: string; created: number; edited: number | null }

/** The plan's (or one item's) comment revision: changes with every add, edit and delete. */
function revOf(con: Database, pid: string, item: string | null): string {
  const r = con.query(`SELECT MAX(id) AS a, MAX(COALESCE(edited,0)) AS e, MAX(COALESCE(deleted,0)) AS d FROM item_comments
    WHERE plan_id=?${item === null ? "" : " AND item_id=?"}`).get(...(item === null ? [pid] : [pid, item])) as { a: number | null; e: number; d: number };
  return `${r.a ?? 0}-${r.e ?? 0}-${r.d ?? 0}`;
}

/** Everyone deletes their own comments; the PM of the plan's team, or an admin, anyone's. Nobody edits someone else's words. */
const canDelete = (me: Person, c: Pick<Row, "by">, team: number | null) => c.by === me.id || can(me, "team", { team_id: team });

/** mentions: the people the text reaches, as written after the @ (in lower case), so the page can mark them (#693). */
const view = (c: Row, me: Person, team: number | null, find: ReturnType<typeof mentionsOf>) => ({ mentions: find(c.body).map(x => x.n), id: c.id, item: c.item_id, by_name: c.by_name, body: c.body, created: c.created, edited: c.edited,
  mine: c.by === me.id, can_delete: canDelete(me, c, team) });

function bodyArg(v: unknown): string | Reply {
  if (typeof v !== "string" || !v.trim()) return err(400, "A comment needs some words");
  const s = v.trim();
  if (s.length > COMMENT_MAX) return err(400, `A comment is up to ${COMMENT_MAX} characters`);
  return s;
}

/** /api/plans/<pid>/comments…, /api/plans/<pid>/mentions and /api/plans/<pid>/items/<item>/comments: null for other paths. */
export function routeComments(method: string, rest: string[], plan: PlanRow, q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  const who = rest[0] === "mentions" && rest.length === 1 && method === "GET", own = rest[0] === "comments", thread = rest[0] === "items" && rest[2] === "comments" && rest.length === 3;
  if (!own && !thread && !who) return null;
  if (!me) return err(404, "Comments need a sign-in proxy (--trust-user-header)");
  const pid = plan.id, team = plan.team_id, find = mentionsOf(con, plan);
  if (who) return [{ people: mentionable(con, plan, me, q.get("q") ?? "") }, 200];
  if (own && rest.length === 1 && method === "GET") {
    const rev = revOf(con, pid, null);
    if (q.get("rev") === rev) return [{ rev, unchanged: true }, 200];
    const rows = con.query("SELECT item_id, COUNT(*) AS n FROM item_comments WHERE plan_id=? AND deleted IS NULL GROUP BY item_id").all(pid) as { item_id: string; n: number }[];
    return [{ rev, counts: Object.fromEntries(rows.map(r => [r.item_id, r.n])) }, 200];
  }
  if (thread) {
    const item = rest[1]!;
    if (!ID.test(item)) return err(400, "Item id must be 1 to 64 letters, digits, - or _");
    if (method === "GET") {
      const rev = revOf(con, pid, item);
      if (q.get("rev") === rev) return [{ rev, unchanged: true }, 200];
      const rows = con.query("SELECT * FROM item_comments WHERE plan_id=? AND item_id=? AND deleted IS NULL ORDER BY id").all(pid, item) as Row[];
      return [{ rev, comments: rows.map(c => view(c, me, team, find)) }, 200];
    }
    if (method === "POST") {
      const items: unknown = (loads(plan.data) as Dict).items;
      if (!Array.isArray(items) || !items.some(x => (x as Dict | null)?.id === item)) return err(404, "Item not found");
      const body = bodyArg(b.body);
      if (typeof body !== "string") return body;
      const n = (con.query("SELECT COUNT(*) AS n FROM item_comments WHERE plan_id=? AND item_id=? AND deleted IS NULL").get(pid, item) as { n: number }).n;
      if (n >= COMMENTS_PER_ITEM) return err(409, `An item holds up to ${COMMENTS_PER_ITEM} comments`);
      const id = con.query("INSERT INTO item_comments(plan_id, item_id, by, by_name, body, created) VALUES (?,?,?,?,?,?)")
        .run(pid, item, me.id, signed(me), body, now()).lastInsertRowid;
      notifyComment(con, plan, item, Number(id), body, me, signed(me));
      return [view(con.query("SELECT * FROM item_comments WHERE id=?").get(id) as Row, me, team, find), 201];
    }
    return err(404, "Unknown endpoint");
  }
  if (rest.length !== 2 || (method !== "PATCH" && method !== "DELETE")) return err(404, "Unknown endpoint");
  const c = con.query("SELECT * FROM item_comments WHERE plan_id=? AND id=? AND deleted IS NULL").get(pid, Number(rest[1]) || 0) as Row | null;
  if (!c) return err(404, "Comment not found");
  if (method === "PATCH") {
    if (c.by !== me.id) return err(403, "You can only edit your own comments");
    const body = bodyArg(b.body);
    if (typeof body !== "string") return body;
    if (body !== c.body) {
      con.query("UPDATE item_comments SET body=?, edited=? WHERE id=?").run(body, now(), c.id);
      notifyEdit(con, plan, c.item_id, c.id, c.body, body, me, signed(me));
    }
    return [view(con.query("SELECT * FROM item_comments WHERE id=?").get(c.id) as Row, me, team, find), 200];
  }
  if (!canDelete(me, c, team)) return err(403, "Only who wrote a comment, the plan team's PM or an admin can delete it");
  con.query("UPDATE item_comments SET deleted=? WHERE id=?").run(now(), c.id);
  return [{ deleted: c.id }, 200];
}
