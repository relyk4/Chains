// Standup (#386, decision 137): one check-in per person per day (yesterday, today, blockers, an optional mood 1–5),
// seen by their team, done live in a meeting or on your own beforehand. A blocker's text may link items of one plan
// (`#`, decision 114), kept with the chip texts it had when saved, like a Status report; anyone who sees a blocker can
// raise it as an issue in a plan's Risks & issues they can edit, through the normal plan save. Live like Retrospectives
// (decision 92): GET /api/standups?rev=N answers {rev, unchanged: true} until any check-in changed.
import type { Database } from "bun:sqlite";
import { dayNum, isoDay, today } from "../shared/dates";
import { BACK_DAYS } from "../shared/standup";
import { canSee, type Person } from "./access";
import { latest } from "./changes";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { CFG } from "./config";
import { moduleOn } from "./modules";
import { BY_NAME, display } from "./people";
import { needPlan } from "./planaccess";
import { planById, savePlan } from "./plans";
import { err, type Reply } from "./routes";

export const STANDUP_SCHEMA = `
CREATE TABLE IF NOT EXISTS standups(
  id TEXT PRIMARY KEY, person_id INTEGER NOT NULL, team_id INTEGER, day TEXT NOT NULL, created REAL NOT NULL,
  updated REAL NOT NULL, data TEXT NOT NULL, UNIQUE(person_id, day));
CREATE INDEX IF NOT EXISTS ix_standups_team ON standups(team_id, day);
`;

/** Longest answer; most blockers per check-in; how many days of check-ins can be read in one go. */
export const TEXT_MAX = 2000, BLOCKERS_MAX = 10, HISTORY_MAX = 90;
/** The most entries a plan's Risks & issues keeps: norm() drops any past it (MAX_DEC in web/src/model/core.ts). */
const RAID_MAX = 1000;
const ID = /^[\w-]{1,64}$/;
const LINK = /^(item|dec|raid):[\w-]{1,64}$/;

/** raid: the issue the blocker became. links: the chip texts of its `[[item:…]]` links when saved. */
export interface RaidRef { plan: string; plan_name: string; id: string }
export interface Blocker { id: string; text: string; plan: string | null; links: Record<string, string>; raid: RaidRef | null }
export interface Data { name: string; yesterday: string; today: string; mood: number | null; blockers: Blocker[] }
interface Row { id: string; person_id: number; team_id: number | null; day: string; created: number; updated: number; data: string }

/** Every write moves this on, and so does every change to the people and teams, as they decide what each person sees
 * (#985); pollers compare it. Starts at the boot time so a restart never repeats a value. */
const START = Math.floor(now() * 1000);
let bumps = 0;
const rev = (con: Database) => START + bumps + latest(con);

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");
export const mood = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
/** A blocker's frozen link texts: only well-formed keys, short strings. */
export const links = (v: unknown): Record<string, string> =>
  isDict(v) ? Object.fromEntries(Object.entries(v).filter(([k, s]) => LINK.test(k) && typeof s === "string").slice(0, 50).map(([k, s]) => [k, head(s as string, 200)])) : {};
export const raidRef = (v: unknown): RaidRef | null =>
  isDict(v) && typeof v.plan === "string" && ID.test(v.plan) && typeof v.id === "string" && ID.test(v.id) ? { plan: v.plan, plan_name: txt(v.plan_name, 200), id: v.id } : null;

const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;

/** What one request reads of plans, each plan once (#386 review): whether `me` can view it, and its RAID entries. */
interface PlanView { seen(pid: string | null): boolean; raid(ref: RaidRef): Dict | undefined }
function planView(con: Database, me: Person): PlanView {
  const seen = new Map<string, boolean>(), raids = new Map<string, Dict[] | null>();
  return {
    seen(pid) {
      if (pid === null) return false;
      let s = seen.get(pid);
      if (s === undefined) { s = !needPlan(con, me, pid, "view"); seen.set(pid, s) }
      return s;
    },
    /** The RAID entry a blocker became, as it is now: undefined when its plan or entry is gone. */
    raid(ref) {
      let rs = raids.get(ref.plan);
      if (rs === undefined) { const r = planById(con, ref.plan); rs = r ? get(loads(r.data), "raid", []) as Dict[] : null; raids.set(ref.plan, rs) }
      return rs?.find(x => isDict(x) && x.id === ref.id);
    },
  };
}

function json(r: Row, me: Person, pv: PlanView): Dict {
  const d = loads(r.data) as Data;
  return {
    id: r.id, day: r.day, person_id: r.person_id, name: d.name, team_id: r.team_id, mine: r.person_id === me.id, updated: r.updated,
    yesterday: d.yesterday, today: d.today, mood: d.mood,
    blockers: d.blockers.map(b => {
      // A plan `me` can't view (#375): nothing of it, not even its id; its links show as gone, the issue only as raised.
      const ok = pv.seen(b.plan), rok = !!b.raid && pv.seen(b.raid.plan), ri = b.raid && rok ? pv.raid(b.raid) : undefined;
      return { id: b.id, text: b.text, plan: ok ? b.plan : null, links: ok ? b.links : {},
        raid: b.raid ? { plan: rok ? b.raid.plan : null, plan_name: rok ? b.raid.plan_name : null, id: b.raid.id, gone: rok && !ri, status: ri ? txt(ri.status, 20) || "open" : null } : null };
    }),
  };
}

const load = (con: Database, person: number, day: string) =>
  con.query("SELECT * FROM standups WHERE person_id=? AND day=?").get(person, day) as Row | null;

/** Check-ins of people on no team are for people on no team and admins; a team's for whoever can see the team. */
const seesTeam = (me: Person, team: number | null) => (team === null ? me.team_id === null || me.role === "admin" : canSee(me, { team_id: team }));

/** ?team=<id>|none, else your own team; someone who can't see the team gets 404, as for a team that isn't there. */
export function teamArg(con: Database, me: Person, v: string | undefined): number | null | Reply {
  if (v === undefined || v === "") return me.team_id;
  if (v === "none") return seesTeam(me, null) ? null : err(404, "Team not found");
  const id = Number(v);
  if (!Number.isInteger(id) || !teamName(con, id) || !seesTeam(me, id)) return err(404, "Team not found");
  return id;
}
function dayArg(v: string | undefined, t: string): string | Reply {
  if (v === undefined) return t;
  const n = dayNum(v), tn = dayNum(t)!;
  if (n === null) return err(400, "day must be a date, YYYY-MM-DD");
  if (n > tn) return err(400, "That day hasn't come yet");
  return v;
}

/** A day's check-ins of one team (or of people on no team), and who on the team hasn't checked in. */
function dayJson(con: Database, me: Person, team: number | null, day: string): Dict {
  const pv = planView(con, me);
  const rows = con.query("SELECT * FROM standups WHERE team_id IS ? AND day=? ORDER BY created").all(team, day) as Row[];
  const done = new Set(rows.map(r => r.person_id));
  const members = team === null ? [] : con.query(`SELECT id, login, name, proxy_name FROM people WHERE team_id=? ORDER BY ${BY_NAME}`).all(team) as
    { id: number; login: string; name: string | null; proxy_name: string | null }[];
  return { rev: rev(con), day, today: today(CFG.timezone), team_id: team, team: teamName(con, team),
    entries: rows.map(r => json(r, me, pv)), waiting: members.filter(p => !done.has(p.id)).map(p => ({ id: p.id, name: display(p) })) };
}

/** A person's (?person=) or a team's check-ins over the last ?days= (at most HISTORY_MAX), newest first. */
function history(con: Database, me: Person, q: Map<string, string>, t: string): Reply {
  const days = Math.max(1, Math.min(Number(q.get("days")) || 30, HISTORY_MAX)), from = isoDay(dayNum(t)! - days + 1);
  const pv = planView(con, me);
  if (q.has("person")) {
    const pid = Number(q.get("person"));
    const p = Number.isInteger(pid) ? con.query("SELECT id, team_id FROM people WHERE id=?").get(pid) as { id: number; team_id: number | null } | null : null;
    if (!p || (p.id !== me.id && !seesTeam(me, p.team_id))) return err(404, "Person not found");
    const rows = con.query("SELECT * FROM standups WHERE person_id=? AND day>=? ORDER BY day DESC").all(p.id, from) as Row[];
    // Only the check-ins written while on a team `me` sees: someone who moved teams keeps their old team's days to it.
    return [{ from, entries: rows.filter(r => r.person_id === me.id || seesTeam(me, r.team_id)).map(r => json(r, me, pv)) }, 200];
  }
  const team = teamArg(con, me, q.get("team"));
  if (Array.isArray(team)) return team;
  const rows = con.query("SELECT * FROM standups WHERE team_id IS ? AND day>=? ORDER BY day DESC, created").all(team, from) as Row[];
  return [{ from, entries: rows.map(r => json(r, me, pv)) }, 200];
}

/** PUT /api/standups/<day>: write (or rewrite) your check-in. A blocker sent with the id of one it had keeps its issue. */
function put(con: Database, me: Person, day: string, b: Dict, t: number): Reply {
  const yesterday = txt(b.yesterday, TEXT_MAX), td = txt(b.today, TEXT_MAX);
  if (b.mood !== undefined && b.mood !== null && mood(b.mood) === null) return err(400, "mood must be 1 to 5, or null");
  if (b.blockers !== undefined && !Array.isArray(b.blockers)) return err(400, "blockers must be a list");
  const sent = (b.blockers as unknown[] | undefined ?? []).filter(isDict);
  if (sent.length > BLOCKERS_MAX) return err(400, `A check-in holds up to ${BLOCKERS_MAX} blockers`);
  const was = load(con, me.id, day), old = was ? (loads(was.data) as Data).blockers : [];
  const blockers: Blocker[] = [];
  for (const x of sent) {
    const text = txt(x.text, 500);
    if (!text) continue;
    const keep = typeof x.id === "string" ? old.find(o => o.id === x.id) : undefined;
    // Unchanged words keep the plan their links point into, even one `me` can no longer view (the page gets null).
    if (keep && keep.text === text) { blockers.push(keep); continue }
    const plan = typeof x.plan === "string" && ID.test(x.plan) ? x.plan : null;
    if (plan && needPlan(con, me, plan, "view")) return err(404, "Plan not found");
    blockers.push({ id: keep?.id ?? newId(), text, plan, links: plan ? links(x.links) : {}, raid: keep?.raid ?? null });
  }
  if (!yesterday && !td && !blockers.length) return err(400, "Say what you did, what you'll do or what's in your way");
  const data: Data = { name: display(me), yesterday, today: td, mood: mood(b.mood), blockers };
  if (was) con.query("UPDATE standups SET team_id=?, updated=?, data=? WHERE id=?").run(me.team_id, t, JSON.stringify(data), was.id);
  else con.query("INSERT INTO standups(id, person_id, team_id, day, created, updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)").run(newId(), me.id, me.team_id, day, t, t, JSON.stringify(data));
  bumps++;
  return [json(load(con, me.id, day)!, me, planView(con, me)), was ? 200 : 201];
}

/** POST /api/standups/<id>/blockers/<bid>/raid {plan}: the blocker becomes an open issue in the plan's Risks & issues,
 * linked to the items the blocker links when it's the same plan. */
function toRaid(con: Database, me: Person, user: string, r: Row, bid: string, b: Dict): Reply {
  if (!moduleOn(con, "raid")) return err(409, "Risks & issues is turned off");
  const d = loads(r.data) as Data, bl = d.blockers.find(x => x.id === bid);
  if (!bl) return err(404, "Blocker not found");
  const pv = planView(con, me);
  if (bl.raid && pv.raid(bl.raid)) return err(409, "That blocker is already an issue");
  const pid = typeof b.plan === "string" ? b.plan : "";
  const no = needPlan(con, me, pid, "edit");
  if (no) return no;
  const p = planById(con, pid)!, data = loads(p.data) as Dict, items = get(data, "items", []) as Dict[], raid = get(data, "raid", []) as Dict[];
  if (raid.length >= RAID_MAX) return err(409, `That plan holds the most Risks & issues entries, ${RAID_MAX}`);
  const has = new Set(items.filter(isDict).map(x => x.id));
  const linked = bl.plan === pid ? [...bl.text.matchAll(/\[\[item:([\w-]{1,64})\]\]/g)].map(m => m[1]!).filter(id => has.has(id)) : [];
  // The title is the blocker's words; its links become the entry's items rather than raw tokens.
  const title = head(strip(bl.text.replace(/\[\[(item|dec|raid):([\w-]{1,64})\]\]/g, (_, k: string, id: string) => bl.links[`${k}:${id}`] ?? "")).replace(/\s+/g, " "), 200) || "Blocker";
  const id = "standup-" + newId();
  raid.push({ id, type: "issue", title, owner: d.name, due: "", impact: "", likelihood: "", status: "open",
    notes: `Raised from ${d.name}'s standup on ${r.day}.`, items: [...new Set(linked)] });
  data.raid = raid;
  savePlan(con, pid, data, head(`${user} via Standup`, 200), `Standup: ${d.name}, ${r.day}`, false, me);
  bl.raid = { plan: pid, plan_name: p.name, id };
  const next = { ...r, data: JSON.stringify(d) };
  con.query("UPDATE standups SET data=? WHERE id=?").run(next.data, r.id);
  bumps++;
  return [json(next, me, planView(con, me)), 200];
}

/** /api/standups…: null for other paths. The caller has checked the module is on. */
export function routeStandups(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "standups") return null;
  if (!me) return err(404, "Standup needs a sign-in proxy (--trust-user-header)");
  const t = now(), td = today(CFG.timezone);
  if (p.length === 1 && method === "GET") {
    if (q.get("rev") === String(rev(con))) return [{ rev: rev(con), unchanged: true }, 200];
    const team = teamArg(con, me, q.get("team"));
    if (Array.isArray(team)) return team;
    const day = dayArg(q.get("day"), td);
    return typeof day === "string" ? [dayJson(con, me, team, day), 200] : day;
  }
  if (p.length === 2 && p[1] === "history" && method === "GET") return history(con, me, q, td);
  if (p.length === 2 && (method === "PUT" || method === "DELETE") && dayNum(p[1] ?? "") !== null) {
    const day = dayArg(p[1], td);
    if (typeof day !== "string") return day;
    if (dayNum(day)! < dayNum(td)! - BACK_DAYS) return err(400, `Check-ins can be written up to ${BACK_DAYS} days back`);
    if (method === "PUT") return put(con, me, day, b, t);
    const was = load(con, me.id, day);
    if (!was) return err(404, "No check-in that day");
    con.query("DELETE FROM standups WHERE id=?").run(was.id);
    bumps++;
    return [{ deleted: was.id }, 200];
  }
  if (p.length === 5 && p[2] === "blockers" && p[4] === "raid" && method === "POST") {
    const r = con.query("SELECT * FROM standups WHERE id=?").get(p[1] ?? "") as Row | null;
    if (!r || !(r.person_id === me.id || seesTeam(me, r.team_id))) return err(404, "Check-in not found");
    return toRaid(con, me, user, r, p[3]!, b);
  }
  return err(404, "Unknown endpoint");
}

/** Every check-in for the admin's team-data backup: its team by name, its person by sign-in id. */
export function exportStandups(con: Database): Dict[] {
  return (con.query("SELECT s.*, p.login, t.name team FROM standups s JOIN people p ON p.id=s.person_id LEFT JOIN teams t ON t.id=s.team_id ORDER BY s.day, s.created").all() as (Row & { login: string; team: string | null })[])
    .map(r => ({ id: r.id, person: r.login, team: r.team, day: r.day, created: r.created, updated: r.updated, ...(loads(r.data) as Data) }));
}

/** Add the file's check-ins that aren't here (by id, or by person and day); returns how many. One whose person or team
 * isn't here is skipped. */
export function restoreStandups(con: Database, items: unknown, ctx: { teamId(name: unknown): number | null; personId(login: unknown): number | null; skip(): void }): number {
  let added = 0;
  for (const x of Array.isArray(items) ? items.filter(isDict) : []) {
    const pid = ctx.personId(x.person), team = x.team === null ? null : ctx.teamId(x.team), day = typeof x.day === "string" && dayNum(x.day) !== null ? x.day : null;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null), created = num(x.created);
    if (typeof x.id !== "string" || !ID.test(x.id) || pid === null || (x.team !== null && team === null) || !day || created === null) { ctx.skip(); continue }
    if (con.query("SELECT 1 FROM standups WHERE id=? OR (person_id=? AND day=?)").get(x.id, pid, day)) continue;
    const blockers: Blocker[] = (Array.isArray(x.blockers) ? x.blockers.filter(isDict) : []).filter(k => typeof k.id === "string" && ID.test(k.id) && txt(k.text, 500))
      .slice(0, BLOCKERS_MAX).map(k => ({ id: k.id as string, text: txt(k.text, 500), plan: typeof k.plan === "string" && ID.test(k.plan) ? k.plan : null, links: links(k.links), raid: raidRef(k.raid) }));
    const data: Data = { name: txt(x.name, 200), yesterday: txt(x.yesterday, TEXT_MAX), today: txt(x.today, TEXT_MAX), mood: mood(x.mood), blockers };
    con.query("INSERT INTO standups(id, person_id, team_id, day, created, updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)").run(x.id, pid, team, day, created, num(x.updated) ?? created, JSON.stringify(data));
    added++;
  }
  if (added) bumps++;
  return added;
}
