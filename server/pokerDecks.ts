// Scrum poker's team decks (#403): a team's own card values, next to the built-in decks (decision 96). Stored in the
// poker_decks table; a session that picks one keeps a copy of its cards, so editing or deleting the deck later never
// changes a round in progress. A deck is the team's: anyone who can see the team adds, edits and deletes it (like
// poker's options, there is no facilitator); one with no team is for anyone signed in.
import type { Database } from "bun:sqlite";
import { canSee, type Person } from "./access";
import { head, loads, now, strip, type Dict } from "./compat";
import { err, type Reply } from "./routes";
import { spArg } from "./sprints";

export const DECKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS poker_decks(
  id TEXT PRIMARY KEY, team_id INTEGER, name TEXT NOT NULL, cards TEXT NOT NULL, sp TEXT NOT NULL, created REAL NOT NULL, created_by INTEGER NOT NULL);
`;
/** A deck's value cards in order, and the story points each stands for (null: none, so auto-point doesn't save it). */
export interface Custom { name: string; cards: string[]; sp: (number | null)[] }
interface Row { id: string; team_id: number | null; name: string; cards: string; sp: string }

const MAX_DECKS = 50, MIN_CARDS = 2, MAX_CARDS = 20, LABEL = 8, NAME = 60;
/** Cards every deck has already. */
const RESERVED = ["?", "coffee"];

const sees = (me: Person, team: number | null) => team === null || canSee(me, { team_id: team });
const fromRow = (r: Row): Custom => ({ name: r.name, cards: loads(r.cards) as string[], sp: loads(r.sp) as (number | null)[] });
const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;
const json = (con: Database, r: Row) => ({ id: r.id, ...fromRow(r), team_id: r.team_id, team: teamName(con, r.team_id) });

/** The team deck `id` as `me` may pick it; null when there's none they can see. */
export function teamDeck(con: Database, me: Person, id: string): Custom | null {
  const r = con.query("SELECT * FROM poker_decks WHERE id=?").get(id) as Row | null;
  return r && sees(me, r.team_id) ? fromRow(r) : null;
}

/** The cards and their points from the body: labels in order, and optionally the points of each (a number label
 * stands for itself by default). */
function cardsArg(b: Dict): Pick<Custom, "cards" | "sp"> | Reply {
  const raw = b.cards;
  if (!Array.isArray(raw) || raw.length < MIN_CARDS || raw.length > MAX_CARDS) return err(400, `cards must list ${MIN_CARDS} to ${MAX_CARDS} values`);
  const cards = raw.map(c => (typeof c === "string" ? strip(c) : ""));
  if (cards.some(c => !c || c.length > LABEL)) return err(400, `Each card is 1 to ${LABEL} characters`);
  if (cards.some(c => RESERVED.includes(c))) return err(400, "? and coffee are on every deck already");
  if (new Set(cards).size !== cards.length) return err(400, "Each card appears once");
  if (b.sp !== undefined && (!Array.isArray(b.sp) || b.sp.length !== cards.length)) return err(400, "sp must list one value (or null) per card");
  const sp: (number | null)[] = [];
  for (const [i, c] of cards.entries()) {
    const v = Array.isArray(b.sp) ? spArg(b.sp[i], "Each card's points", true) : /^\d+(\.\d+)?$/.test(c) ? spArg(Number(c), "A number card", false) : null;
    if (Array.isArray(v)) return v;
    sp.push(v);
  }
  return { cards, sp };
}

/** /api/poker/decks[/<id>]: the team decks `me` can see (GET), add one (POST), change one (PUT) or delete it. */
export function routeDecks(method: string, id: string | undefined, b: Dict, con: Database, me: Person): Reply {
  if (id === undefined && method === "GET") {
    const rows = (con.query("SELECT * FROM poker_decks ORDER BY name COLLATE NOCASE, id").all() as Row[]).filter(r => sees(me, r.team_id));
    return [{ decks: rows.map(r => json(con, r)) }, 200];
  }
  if (id === undefined && method === "POST") {
    let team = me.team_id;
    if (b.team_id !== undefined) {
      if (b.team_id !== null && (typeof b.team_id !== "number" || !teamName(con, b.team_id))) return err(404, "Team not found");
      team = b.team_id;
    }
    if (!sees(me, team)) return err(403, "You can only add a deck for a team you can see");
    const name = typeof b.name === "string" ? head(strip(b.name), NAME) : "";
    if (!name) return err(400, "Name the deck");
    const c = cardsArg(b);
    if (Array.isArray(c)) return c;
    if ((con.query("SELECT COUNT(*) n FROM poker_decks WHERE team_id IS ?").get(team) as { n: number }).n >= MAX_DECKS) return err(409, `A team holds up to ${MAX_DECKS} decks`);
    const nid = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    con.query("INSERT INTO poker_decks(id, team_id, name, cards, sp, created, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(nid, team, name, JSON.stringify(c.cards), JSON.stringify(c.sp), now(), me.id);
    return [json(con, con.query("SELECT * FROM poker_decks WHERE id=?").get(nid) as Row), 201];
  }
  const r = id === undefined ? null : con.query("SELECT * FROM poker_decks WHERE id=?").get(id) as Row | null;
  if (!r || !sees(me, r.team_id)) return id === undefined ? err(404, "Unknown endpoint") : err(404, "Deck not found");
  if (method === "DELETE") {
    con.query("DELETE FROM poker_decks WHERE id=?").run(r.id);
    return [{ deleted: r.id }, 200];
  }
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (b.name !== undefined) {
    const name = typeof b.name === "string" ? head(strip(b.name), NAME) : "";
    if (!name) return err(400, "Name the deck");
    r.name = name;
  }
  if (b.cards !== undefined) {
    const c = cardsArg(b);
    if (Array.isArray(c)) return c;
    r.cards = JSON.stringify(c.cards);
    r.sp = JSON.stringify(c.sp);
  }
  con.query("UPDATE poker_decks SET name=?, cards=?, sp=? WHERE id=?").run(r.name, r.cards, r.sp, r.id);
  return [json(con, r), 200];
}
