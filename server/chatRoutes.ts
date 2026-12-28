// Meeting chat's routes (#863): /api/chat/<kind>:<id>. A room opens to whoever may open its meeting right now, by the
// meeting's own check, and answers anyone else as the meeting does (decision 243). With the module off, locked off, or
// its "Chat in the meeting" option off, the routes answer as if they weren't there.
import type { Database } from "bun:sqlite";
import { today } from "../shared/dates";
import { can, type Person } from "./access";
import { deleteMessage, endOtherDays, postMessage, react, readRoom, sweep } from "./chat";
import type { Dict } from "./compat";
import { CFG } from "./config";
import { optionOn, refused } from "./modules";
import { onPage, setArg } from "./objectives";
import { signed } from "./people";
import { openSession } from "./poker";
import { openRetro } from "./retro";
import { err, notable, type Reply } from "./routes";
import { teamArg } from "./standup";

/** A meeting `me` may be in: its room, and whether they are in charge of it. */
interface Meeting { key: string; lead: boolean }
/** changed: called when asking for the meeting changed it (an open poker round that was due reveals). */
interface Kind { module: string; boss: string; open(con: Database, me: Person, id: string, changed: () => void): Meeting | Reply }

const KINDS: Record<string, Kind> = {
  poker: { module: "poker", boss: "whoever started the session",
    open(con, me, id, changed) { const s = openSession(con, id, changed); return Array.isArray(s) ? s : { key: `poker:${s.id}`, lead: s.by === me.id } } },
  retro: { module: "retros", boss: "the facilitator",
    open(con, me, id) {
      const b = openRetro(con, me, id);
      if (Array.isArray(b)) return b;
      return b.finished === null ? { key: `retro:${b.id}`, lead: b.by === me.id } : err(404, "This retro is finished, and its chat with it");
    } },
  // <team id> or none; the room is today's, so yesterday's goes the first time someone asks on a new day.
  standup: { module: "standup", boss: "the team's PM",
    open(con, me, id) {
      const team = teamArg(con, me, id), day = today(CFG.timezone);
      if (Array.isArray(team)) return team;
      endOtherDays("standup", day);
      return { key: `standup:${team ?? "none"}:${day}`, lead: can(me, "team", { team_id: team }) };
    } },
  // <team id>:<period key>, as in objectives:3:pi:4.
  objectives: { module: "objectives", boss: "the team's PM",
    open(con, me, id) {
      const [team = "", ...period] = id.split(":"), a = setArg(con, me, undefined, team, period.join(":"));
      if (Array.isArray(a)) return a;
      // The page opens only these; a chat for every quarter there could be would be rooms nobody meets in.
      if (!onPage(con, a.set)) return err(404, "The Objectives page has no such period");
      return { key: `objectives:${a.set.team_id}:${a.set.period}`, lead: can(me, "team", { team_id: a.set.team_id }) };
    } },
};

/** /api/chat/…: null for other paths. */
export function routeChat(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "chat") return null;
  sweep();
  const m = /^([a-z]+):(.+)$/.exec(p[1] ?? ""), kind = m && Object.hasOwn(KINDS, m[1]!) ? KINDS[m[1]!]! : null;
  if (!m || !kind || !optionOn(con, kind.module, "chat")) return err(404, "Unknown endpoint");
  if (!me) return err(404, "Chat needs a sign-in proxy (--trust-user-header)");
  const no = refused(con, me, kind.module, method);
  if (no) return no;
  let changed = false;
  const at = kind.open(con, me, m[2]!, () => { changed = true });
  const out = Array.isArray(at) ? at : act(method, p, q, b, me, kind, at);
  // Chat isn't logged, but a request that changed the meeting is, as the meeting's own polls are.
  if (changed) notable.add(out);
  return out;
}

function act(method: string, p: string[], q: Map<string, string>, b: Dict, me: Person, kind: Kind, at: Meeting): Reply {
  const rev = q.get("rev"), who = { id: me.id, name: signed(me), lead: at.lead || me.role === "admin" };
  if (p.length === 2 && method === "GET") return readRoom(at.key, rev, who);
  if (p.length === 2 && method === "POST") return postMessage(at.key, b.text, who, rev);
  if (p.length === 3 && method === "DELETE") return deleteMessage(at.key, p[2]!, who, kind.boss, rev);
  if (p.length === 4 && method === "POST" && p[3] === "reactions") return react(at.key, p[2]!, b, who, rev);
  return err(404, "Unknown endpoint");
}
