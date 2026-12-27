// Meeting chat's routes (#863): /api/chat/<kind>:<id>. A room opens to whoever may open its meeting right now, by the
// meeting's own check, and answers anyone else as the meeting does (decision 243). With the module off, locked off, or
// its "Chat in the meeting" option off, the routes answer as if they weren't there.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { deleteMessage, postMessage, react, readRoom, sweep } from "./chat";
import type { Dict } from "./compat";
import { optionOn, refused } from "./modules";
import { signed } from "./people";
import { openSession } from "./poker";
import { err, type Reply } from "./routes";

/** A meeting `me` may be in: its room, and whether they are in charge of it. */
interface Meeting { key: string; lead: boolean }
interface Kind { module: string; boss: string; open(con: Database, me: Person, id: string): Meeting | Reply }

const KINDS: Record<string, Kind> = {
  poker: { module: "poker", boss: "whoever started the session",
    open(con, me, id) { const s = openSession(con, id); return Array.isArray(s) ? s : { key: `poker:${s.id}`, lead: s.by === me.id } } },
};

/** /api/chat/…: null for other paths. */
export function routeChat(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "chat") return null;
  const m = /^([a-z]+):(.+)$/.exec(p[1] ?? ""), kind = m && Object.hasOwn(KINDS, m[1]!) ? KINDS[m[1]!]! : null;
  if (!m || !kind || !optionOn(con, kind.module, "chat")) return err(404, "Unknown endpoint");
  if (!me) return err(404, "Chat needs a sign-in proxy (--trust-user-header)");
  const no = refused(con, me, kind.module, method);
  if (no) return no;
  sweep();
  const at = kind.open(con, me, m[2]!);
  if (Array.isArray(at)) return at;
  const who = { id: me.id, name: signed(me), lead: at.lead || me.role === "admin" };
  if (p.length === 2 && method === "GET") return readRoom(at.key, q.get("rev"), who);
  if (p.length === 2 && method === "POST") return postMessage(at.key, b.text, who);
  if (p.length === 3 && method === "DELETE") return deleteMessage(at.key, p[2]!, who, kind.boss);
  if (p.length === 4 && method === "POST" && p[3] === "reactions") return react(at.key, p[2]!, b, who);
  return err(404, "Unknown endpoint");
}
