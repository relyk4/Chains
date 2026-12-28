// People and teams (#102): who is signed in, which team they are in and their role. Only used behind a sign-in proxy
// (--trust-user-header), built-in accounts (--local-accounts) or demo sign-in; without one the tables stay empty and the endpoints answer 404. They are the
// first shared team data (#135): each row has a rev, a stale update gets 409 with the current row, and every change
// is logged in team_changes in the request's transaction.
import type { Database } from "bun:sqlite";
import { byline, can, canSetPlanTeam, isListedAdmin, ROLES, type Grant, type Person, type Role } from "./access";
import { audit } from "./audit";
import { lastChangedBy, logTeamChange, routeChanges } from "./changes";
import { modulesJson } from "./modules";
import { CFG, signinOn } from "./config";
import { NAME_MAX } from "../shared/plan";
import { dumps, head, lower, now, strip, toInt, type Dict } from "./compat";
import { groupArg, groupsOn, listedFilter, routeListSettings, type Source } from "./groups";
import { dropGrants, grantsOf, grantsText, privsArg, sameGrants, setGrants } from "./privs";
import { err, type Reply } from "./routes";
import { keepEndedCounted } from "./sprints";

// ids are AUTOINCREMENT so a deleted team's id is never reused; ext_id matches a tracker's user or team later.
export const PEOPLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS teams(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created REAL NOT NULL, ext_id TEXT);
CREATE TABLE IF NOT EXISTS people(
  id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '',
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL, role TEXT NOT NULL DEFAULT 'member', created REAL NOT NULL,
  ext_id TEXT);
`;

interface TeamRow { id: number; name: string; created: number; ext_id: string | null; rev: number; grp: string | null; pm_grp: string | null; source: Source }

/** The name shown for a person: the one set in People & teams, else --users', else the proxy's (--name-header), else
 * the sign-in id. */
export const display = (p: Pick<Person, "login"> & { name: string | null; proxy_name: string | null }) => p.name || CFG.users.get(lower(p.login)) || p.proxy_name || p.login;
/** The name something `p` makes is recorded under: their display name, with the token's when one made it (#708). */
export const signed = (p: Person) => byline(display(p), p.via_token);
/** SQL ordering people by name, roughly as shown (--users isn't in the database). */
export const BY_NAME = "COALESCE(NULLIF(name,''), NULLIF(proxy_name,''), login) COLLATE NOCASE";

export const personById = (con: Database, id: number) => con.query("SELECT * FROM people WHERE id=?").get(id) as Person | null;
/** Whether this person has had their starter plan (#836): one each, remembered whatever becomes of the plan. */
export const hadStarter = (con: Database, id: number) => !!con.query("SELECT 1 FROM person_prefs WHERE person_id=? AND key='starter'").get(id);
const teamById = (con: Database, id: number) => con.query("SELECT * FROM teams WHERE id=?").get(id) as TeamRow | null;

// What the change log keeps of each record: enough to say what changed, with the name as it was shown then.
// privs (#748) only when the change is about them, or may be.
const personRec = (p: Person, privs?: Grant[]): Dict => ({ id: p.id, login: p.login, name: display(p), team_id: p.team_id, role: p.role, capacity_pct: p.capacity_pct ?? 100, cap_counted: p.cap_counted === 1, rev: p.rev, ...(privs ? { privs } : {}) });
const teamRec = (t: TeamRow): Dict => ({ id: t.id, name: t.name, rev: t.rev, group: t.grp, pm_group: t.pm_grp, source: t.source });

/** The teams whose members follow their group right now (#212): none while the server reads no groups header. */
function followingTeams(con: Database): Set<number> {
  if (!groupsOn()) return new Set();
  return new Set((con.query("SELECT id FROM teams WHERE source='group'").all() as { id: number }[]).map(r => r.id));
}

/** Put someone on the team their groups say (#212): the first following team (by id) whose PM group they are in, as
 * its PM, else the first whose group they are in, else no team. People on a team managed in Chains are left alone, and
 * admins stay admins. Logged as the server's change. */
function followGroups(con: Database, p: Person, groups: string[], ts: number): void {
  const cur = p.team_id === null ? null : teamById(con, p.team_id);
  if (cur && cur.source !== "group") return;
  const has = new Set(groups);
  const teams = con.query("SELECT * FROM teams WHERE source='group' AND grp IS NOT NULL ORDER BY id").all() as TeamRow[];
  const hit = teams.find(t => t.pm_grp !== null && has.has(t.pm_grp)) ?? teams.find(t => has.has(t.grp!));
  const team = hit?.id ?? null, pm = hit?.pm_grp != null && has.has(hit.pm_grp);
  // The PM role on a following team comes from its PM group, so it goes when they leave that group.
  const role: Role = p.role === "admin" ? "admin" : pm ? "pm" : p.role === "pm" && (cur || hit) ? "member" : p.role;
  if (team === p.team_id && role === p.role) return;
  const had = grantsOf(con, p.id), before = personRec(p, had), was = { role: p.role, team: p.team_id };
  con.query("UPDATE people SET team_id=?, role=?, rev=rev+1 WHERE id=?").run(team, role, p.id);
  if (team !== was.team) dropGrants(con, p.id, was.team);
  Object.assign(p, { team_id: team, role, rev: p.rev + 1 });
  const left = grantsOf(con, p.id);
  logTeamChange(con, null, "person", p.id, team ?? cur?.id ?? null, before, personRec(p, left), ts);
  // Made by the sign-in proxy's groups, not a person: the audit names the groups as who.
  const who = display(p), tn = (id: number | null) => (id === null ? "No team" : teamById(con, id)?.name ?? "Deleted team");
  if (was.role !== role) audit(con, "Sign-in groups", "role", who, was.role, role);
  if (!sameGrants(had, left)) audit(con, "Sign-in groups", "privs", who, grantsText(con, had), grantsText(con, left));
  if (was.team !== team) audit(con, "Sign-in groups", "person_team", who, tn(was.team), tn(team));
}

/** The person behind a sign-in id, added with no team on their first request. --admins are made admins here, and the
 * name from --name-header is kept when it changed; it shows while nobody has set one in People & teams. */
export function signIn(con: Database, login: string, proxyName = "", groups: string[] | null = null, via: "proxy" | "local" | null = null): Person {
  const role: Role = isListedAdmin(login) ? "admin" : "member";
  const ts = now();
  const added = con.query("INSERT INTO people(login, role, created, proxy_name) VALUES (?, ?, ?, ?) ON CONFLICT(login) DO NOTHING")
    .run(login, role, ts, proxyName).changes;
  const p = con.query("SELECT * FROM people WHERE login=?").get(login) as Person;
  if (added) logTeamChange(con, p, "person", p.id, null, null, personRec(p), ts);
  if (via === "proxy" && p.signin_via !== "proxy") {
    // The proxy claims an account first made with a password: that password and its sessions end, so whoever set it
    // can't keep a way in beside the proxy.
    if (p.pw_hash !== null) {
      con.query("UPDATE people SET pw_hash=NULL, pw_temp=0 WHERE id=?").run(p.id);
      con.query("DELETE FROM sessions WHERE person_id=?").run(p.id);
      Object.assign(p, { pw_hash: null, pw_temp: 0 });
    }
    con.query("UPDATE people SET signin_via='proxy' WHERE id=?").run(p.id);
    p.signin_via = "proxy";
  } else if (via === "local" && p.signin_via == null) {
    con.query("UPDATE people SET signin_via='local' WHERE id=?").run(p.id);
    p.signin_via = "local";
  }
  if (proxyName && proxyName !== p.proxy_name) {
    const before = personRec(p);
    con.query("UPDATE people SET proxy_name=?, rev=rev+1 WHERE id=?").run(proxyName, p.id);
    Object.assign(p, { proxy_name: proxyName, rev: p.rev + 1 });
    // Logged only when the name shown changes, not while a name set in People & teams hides it.
    if (display(p) !== before.name) logTeamChange(con, null, "person", p.id, p.team_id, before, personRec(p), ts);
  }
  if (role === "admin" && p.role !== "admin") {
    const before = personRec(p);
    con.query("UPDATE people SET role='admin', rev=rev+1 WHERE id=?").run(p.id);
    Object.assign(p, { role: "admin", rev: p.rev + 1 });
    logTeamChange(con, null, "person", p.id, p.team_id, before, personRec(p), ts);
  }
  // When they last signed in, for the inactive filter, at most once an hour so reads don't each write; and the groups
  // sent, for "only people in a mapped group". Neither is an edit: no rev, no change logged.
  const g = groups === null ? p.groups : dumps([...groups].sort(), { compact: true });
  if (p.last_seen === null || ts - p.last_seen > 3600 || g !== p.groups) {
    con.query("UPDATE people SET last_seen=?, groups=? WHERE id=?").run(ts, g, p.id);
    Object.assign(p, { last_seen: ts, groups: g });
  }
  if (groups !== null) followGroups(con, p, groups, ts);
  return p;
}

/** 409 with the record as it is now, when the body's rev is not the stored one. A body without rev is not checked. */
export function stale(con: Database, b: Dict, kind: string, rev: number, id: number | string, current: () => Dict): Reply | null {
  if (!Object.hasOwn(b, "rev")) return null;
  if (typeof b.rev !== "number" || !Number.isInteger(b.rev)) return err(400, "rev must be a whole number");
  if (b.rev === rev) return null;
  const by = lastChangedBy(con, kind, id, pid => { const x = personById(con, pid); return x ? display(x) : "someone"; });
  return [{ error: "conflict", rev, updated_by: by, current: current() }, 409];
}

// What `me` may change on a person: their display name, team, role and default capacity (#204: the team's PM or an admin;
// with it, whether they count toward the team's capacity, #556). Admins can only be changed by an admin. On a
// team that follows its group (#212), the team and role come from the groups, so neither can be changed here.
function personCan(me: Person, p: Person, follow: Set<number>): string[] {
  if (p.role === "admin" && me.role !== "admin") return [];
  const out: string[] = [];
  const followed = p.team_id !== null && follow.has(p.team_id);
  // Someone with no team can be added by any PM, to the PM's own team (and named while at it).
  const teamOk = p.team_id === null ? me.role === "admin" || (me.role === "pm" && me.team_id !== null) : can(me, "team", { team_id: p.team_id });
  if (teamOk || can(me, "self", { team_id: p.team_id, person_id: p.id })) out.push("name");
  const into = p.team_id !== null || me.role === "admin" || !follow.has(me.team_id ?? -1);
  if (teamOk && !followed && into) out.push("team");
  if ((!followed || me.role === "admin") && !isListedAdmin(p.login) && (me.role === "admin" || (p.team_id !== null && can(me, "team", { team_id: p.team_id })))) out.push("role");
  if (me.role === "admin" || (p.team_id !== null && can(me, "team", { team_id: p.team_id }))) out.push("capacity", ...(p.id === me.id ? [] : ["privs"]));
  // Built-in accounts (#395): an admin sets anyone's temporary password; a PM only a member's on their team, never an
  // admin's, a PM's, someone --admins lists or someone who signs in through the proxy (any of those would hand the PM
  // their account).
  if (CFG.local && (me.role === "admin" || (p.role === "member" && !isListedAdmin(p.login) && p.signin_via !== "proxy"
    && p.team_id !== null && can(me, "team", { team_id: p.team_id })))) out.push("password");
  return out;
}

/** privs (#748): what they may do on a team beyond their role, for themselves and whoever may change it. */
function personJson(con: Database, me: Person, p: Person, follow: Set<number>): Dict {
  const may = personCan(me, p, follow), j = { id: p.id, login: p.login, name: display(p), team_id: p.team_id, role: p.role, ext_id: p.ext_id, created: p.created, rev: p.rev,
    last_seen: p.last_seen, can: may, ...(may.includes("privs") || p.id === me.id ? { privs: grantsOf(con, p.id) } : {}), ...(CFG.local ? { has_password: p.pw_hash !== null } : {}) };
  // Default capacity (#204) and whether they count toward the team's capacity (#556) are for the PM and admins only.
  return may.includes("capacity") ? { ...j, capacity_pct: p.capacity_pct ?? 100, cap_counted: p.cap_counted === 1 } : j;
}

function teamJson(con: Database, me: Person, t: TeamRow): Dict {
  const size = (con.query("SELECT COUNT(*) n FROM people WHERE team_id=?").get(t.id) as { n: number }).n;
  const c: string[] = [];
  if (can(me, "team", { team_id: t.id })) c.push("rename");
  if (can(me, "admin", { team_id: t.id })) c.push("delete", "map");
  // follows: the team's members come from its group now (its mode is "group" and the server reads groups).
  const j: Dict = { id: t.id, name: t.name, size, ext_id: t.ext_id, created: t.created, rev: t.rev, group: t.grp, pm_group: t.pm_grp, source: t.source,
    follows: t.source === "group" && groupsOn(), can: c };
  // holds: for whoever may delete the team, what deleting it deletes (sprints, PIs, objectives at every level) and the
  // plans it leaves with no team (#581).
  if (c.includes("delete")) {
    const n = (sql: string) => (con.query(sql).get(t.id) as { n: number }).n;
    j.holds = { sprints: n("SELECT COUNT(*) n FROM sprints WHERE team_id=?"), pis: n("SELECT COUNT(*) n FROM pis WHERE team_id=?"),
      objectives: n("SELECT (SELECT COUNT(*) FROM pi_objectives WHERE team_id=?1) + (SELECT COUNT(*) FROM period_objectives WHERE team_id=?1) n"),
      plans: n("SELECT COUNT(*) n FROM plans WHERE team_id=?") };
  }
  return j;
}

/** A team or person name from the body: text, trimmed, at most NAME_MAX characters. */
function nameArg(v: unknown, what: string, blank: boolean): string | Reply {
  if (typeof v !== "string") return err(400, `${what} must be text`);
  const s = head(strip(v), NAME_MAX);
  if (!s && !blank) return err(400, `${what} can't be blank`);
  return s;
}

const NOT_ALLOWED = "Only an admin or the team's PM can do that";

/** The team id from the body: null, or a team that exists. */
function teamArg(con: Database, v: unknown): number | null | Reply {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v)) return err(400, "team_id must be a team id or null");
  return teamById(con, v) ? v : err(404, "Team not found");
}

/** Set a plan's optional team (PATCH /api/plans/<id> {"team": id or null}), now `from`. Returns an error reply or the
 * team's name. */
export function planTeamArg(con: Database, v: unknown, me: Person | null, from: number | null): { team: number | null; name: string } | Reply {
  if (!signinOn() || !me) return err(400, "Plan teams need a sign-in proxy (--trust-user-header)");
  const t = teamArg(con, v);
  if (Array.isArray(t)) return t;
  if (t !== from && !canSetPlanTeam(me, from, t)) return err(403, "Only an admin, or the PM of both teams, can move a plan to another team");
  return { team: t, name: t === null ? "" : teamById(con, t)!.name };
}

/** /api/me, /api/people, /api/teams and the change log under /api/team. null for any other path. */
export function routePeople(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (!["me", "people", "teams", "team"].includes(p[0] ?? "")) return null;
  if (p[0] === "me" && p.length === 1 && method === "GET") {
    // locked: modules --modules-off turns off, which apply to plan data without a sign-in too (the Decision log, #330).
    if (!me) return [{ signin: false, person: null, team: null, locked: [...CFG.modules_off] }, 200];
    const t = me.team_id === null ? null : teamById(con, me.team_id);
    return [{ signin: true, person: personJson(con, me, me, followingTeams(con)), team: t && teamJson(con, me, t), can_create_team: me.role === "admin", had_starter: hadStarter(con, me.id),
      ...(CFG.local ? { can_add_person: canAddPerson(me) } : {}), modules: modulesJson(con, me) }, 200];
  }
  if (!me) return err(404, "People and teams need a sign-in proxy (--trust-user-header)");
  const changes = routeChanges(method, p, q, con, me, pid => { const x = personById(con, pid); return x ? display(x) : "someone"; });
  if (changes) return changes;
  if (p[0] === "people" && p.length === 1 && method === "GET") {
    const follow = followingTeams(con);
    const rows = (con.query(`SELECT * FROM people ORDER BY ${BY_NAME}`).all() as Person[]).filter(listedFilter(con, me));
    // With limit, one page of a search (#212); without, everyone listed, as before.
    if (!q.has("limit")) return [rows.map(x => personJson(con, me, x, follow)), 200];
    return pagePeople(con, q, rows, me, follow);
  }
  if (p[0] === "teams" && p.length === 1 && method === "GET") {
    const rows = con.query("SELECT * FROM teams ORDER BY name COLLATE NOCASE").all() as TeamRow[];
    return [rows.map(t => teamJson(con, me, t)), 200];
  }
  if (p[0] === "teams" && p.length === 1 && method === "POST") {
    if (!can(me, "admin", { team_id: null })) return err(403, "Only an admin can add a team");
    const name = nameArg(b.name, "Team name", false);
    if (typeof name !== "string") return name;
    if (con.query("SELECT 1 FROM teams WHERE name=?").get(name)) return err(400, "A team with that name already exists");
    const ts = now();
    const id = Number(con.query("INSERT INTO teams(name, created, ext_id, sprint_mode) VALUES (?, ?, ?, 'hand')").run(name, ts, null).lastInsertRowid);
    const t = teamById(con, id)!;
    logTeamChange(con, me, "team", id, id, null, teamRec(t), ts);
    audit(con, me, "team_add", name, "", name);
    return [teamJson(con, me, t), 201];
  }
  if (p[0] === "teams" && p[1] === "settings" && p.length === 2) return routeListSettings(method, b, con, me);
  if (p.length !== 2) return err(404, "Unknown endpoint");
  const id = Number(p[1]);
  if (p[0] === "teams") {
    const t = Number.isInteger(id) ? teamById(con, id) : null;
    if (!t) return err(404, "Team not found");
    if (method === "PATCH") {
      if (!can(me, "team", { team_id: t.id })) return err(403, NOT_ALLOWED);
      if (["group", "pm_group", "source"].some(k => Object.hasOwn(b, k)) && me.role !== "admin") return err(403, "Only an admin can map a team to sign-in groups");
      const conflict = stale(con, b, "team", t.rev, t.id, () => teamJson(con, me, t));
      if (conflict) return conflict;
      const next = { name: t.name, grp: t.grp, pm_grp: t.pm_grp, source: t.source };
      if (Object.hasOwn(b, "name")) {
        const name = nameArg(b.name, "Team name", false);
        if (typeof name !== "string") return name;
        if (con.query("SELECT 1 FROM teams WHERE name=? AND id!=?").get(name, t.id)) return err(400, "A team with that name already exists");
        next.name = name;
      }
      const bad = mapArgs(con, b, t.id, next);
      if (bad) return bad;
      if (next.name !== t.name || next.grp !== t.grp || next.pm_grp !== t.pm_grp || next.source !== t.source) {
        con.query("UPDATE teams SET name=?, grp=?, pm_grp=?, source=?, rev=rev+1 WHERE id=?").run(next.name, next.grp, next.pm_grp, next.source, t.id);
        logTeamChange(con, me, "team", t.id, t.id, teamRec(t), teamRec(teamById(con, t.id)!), now());
        if (next.name !== t.name) audit(con, me, "team_rename", next.name, t.name, next.name);
        const map = (x: { grp: string | null; pm_grp: string | null; source: Source }) => [x.source, x.grp, x.pm_grp].filter(Boolean).join(", ") || "None";
        if (next.grp !== t.grp || next.pm_grp !== t.pm_grp || next.source !== t.source) audit(con, me, "team_map", next.name, map(t), map(next));
      }
      return [teamJson(con, me, teamById(con, t.id)!), 200];
    }
    if (method === "DELETE") {
      if (!can(me, "admin", { team_id: t.id })) return err(403, "Only an admin can delete a team");
      const conflict = stale(con, b, "team", t.rev, t.id, () => teamJson(con, me, t));
      if (conflict) return conflict;
      // Its people are left with no team, each logged as a change of their own; its plans too (ON DELETE SET NULL).
      const ts = now();
      for (const x of con.query("SELECT * FROM people WHERE team_id=?").all(t.id) as Person[]) {
        con.query("UPDATE people SET team_id=NULL, rev=rev+1 WHERE id=?").run(x.id);
        logTeamChange(con, me, "person", x.id, t.id, personRec(x), personRec(personById(con, x.id)!), ts);
      }
      con.query("DELETE FROM retro_templates WHERE team_id=?").run(t.id);
      con.query("DELETE FROM dashboards WHERE team_id=?").run(t.id);
      con.query("DELETE FROM person_prefs WHERE key=?").run(`dash:${t.id}`);
      con.query("DELETE FROM teams WHERE id=?").run(t.id);
      logTeamChange(con, me, "team", t.id, t.id, teamRec(t), null, ts);
      audit(con, me, "team_delete", t.name, t.name, "");
      return [{ deleted: t.id }, 200];
    }
  }
  if (p[0] === "people" && method === "PATCH") {
    const x = Number.isInteger(id) ? personById(con, id) : null;
    if (!x) return err(404, "Person not found");
    // Permission first, then the revision: someone who may not change this gets 403, never someone else's record.
    const follow = followingTeams(con);
    const allowed = personCan(me, x, follow);
    if (!allowed.length) return err(403, NOT_ALLOWED);
    const set: Dict = {};
    if (Object.hasOwn(b, "name")) {
      if (!allowed.includes("name")) return err(403, "Only an admin, the team's PM or the person themselves can change a name");
      const name = nameArg(b.name, "Name", true);
      if (typeof name !== "string") return name;
      set.name = name;
    }
    if (Object.hasOwn(b, "team_id")) {
      const team = teamArg(con, b.team_id);
      if (Array.isArray(team)) return team;
      // A team that follows its group gets its people from the group alone (#212).
      const fixed = team === x.team_id ? undefined : [x.team_id, team].find(id => id !== null && follow.has(id));
      if (fixed != null) return err(403, `${teamById(con, fixed)!.name} follows its sign-in group: change the group instead`);
      // Moving someone needs the say of both teams: the one they leave and the one they join.
      if (team !== x.team_id && (!allowed.includes("team") || (team !== null && !can(me, "team", { team_id: team })))) return err(403, NOT_ALLOWED);
      set.team_id = team;
      // A PM's role belongs to the team they lead (as followGroups does): leaving it makes them a member, unless the
      // same request names their role.
      if (team !== x.team_id && x.team_id !== null && x.role === "pm" && !Object.hasOwn(b, "role")) set.role = "member";
    }
    if (Object.hasOwn(b, "role")) {
      const role = b.role as Role;
      if (!ROLES.includes(role)) return err(400, "role must be admin, pm or member");
      if (isListedAdmin(x.login) && role !== "admin") return err(400, "This person is an admin from --admins; take them off that list first");
      // An admin may still make someone on it an admin, or take that away; PM and member come from the groups.
      if (role !== x.role && role !== "admin" && x.role !== "admin" && x.team_id !== null && follow.has(x.team_id)) return err(403, `${teamById(con, x.team_id)!.name} follows its sign-in group: its PMs come from its PM group`);
      if (role !== x.role && (!allowed.includes("role") || (role === "admin" && me.role !== "admin"))) {
        return err(403, role === "admin" ? "Only an admin can make someone an admin" : NOT_ALLOWED);
      }
      // Taking the role from the only admin who can sign in would leave a server nobody can administer (#771).
      if (x.role === "admin" && role !== "admin" && !otherAdmin(con, x.id)) return err(400, lastAdmin("Make another admin"));
      set.role = role;
    }
    if (Object.hasOwn(b, "capacity_pct")) {
      if (!allowed.includes("capacity")) return err(403, "Only an admin or the team's PM can change someone's capacity");
      const v = b.capacity_pct;
      if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 100)) return err(400, "capacity_pct must be a whole percent from 1 to 100");
      set.capacity_pct = v === 100 ? null : v;
    }
    if (Object.hasOwn(b, "cap_counted")) {
      if (!allowed.includes("capacity")) return err(403, "Only an admin or the team's PM can change someone's capacity");
      if (typeof b.cap_counted !== "boolean") return err(400, "cap_counted must be true or false");
      set.cap_counted = b.cap_counted ? 1 : 0;
    }
    // What they may do on a team (#748) ends as they leave it, whatever the request lists.
    const had = grantsOf(con, x.id), leaves = Object.hasOwn(set, "team_id") && set.team_id !== x.team_id ? x.team_id : null;
    let privs = had;
    if (Object.hasOwn(b, "privs")) {
      if (!allowed.includes("privs") && x.id !== me.id) return err(403, NOT_ALLOWED);
      const r = privsArg(con, b.privs, me, x.id, Object.hasOwn(set, "team_id") ? set.team_id as number | null : x.team_id, had);
      if (Array.isArray(r)) return r;
      privs = r.privs;
    }
    if (leaves !== null) privs = privs.filter(g => g.team_id !== leaves);
    const regrant = !sameGrants(had, privs);
    const conflict = stale(con, b, "person", x.rev, x.id, () => personJson(con, me, x, follow));
    if (conflict) return conflict;
    const keys = Object.keys(set).filter(k => set[k] !== x[k as keyof Person]);
    if (keys.length || regrant) {
      // Ended sprints keep counting them as they did (#556).
      if (keys.includes("cap_counted")) keepEndedCounted(con, x.id, x.cap_counted === 1);
      const ts = now();
      if (regrant) setGrants(con, x.id, privs, me.id, ts);
      con.query(`UPDATE people SET ${keys.map(k => k + "=?,").join("")} rev=rev+1 WHERE id=?`).run(...keys.map(k => set[k] as string | number | null), x.id);
      const moved = personById(con, x.id)!;
      logTeamChange(con, me, "person", x.id, moved.team_id ?? x.team_id, regrant ? personRec(x, had) : personRec(x), regrant ? personRec(moved, privs) : personRec(moved), ts);
      const who = moved.name || moved.login, tn = (id: number | null) => id === null ? "No team" : teamById(con, id)?.name ?? "";
      if (keys.includes("role")) audit(con, me, "role", who, x.role, moved.role);
      if (regrant) audit(con, me, "privs", who, grantsText(con, had), grantsText(con, privs));
      if (keys.includes("team_id")) audit(con, me, "person_team", who, tn(x.team_id), tn(moved.team_id));
    }
    const after = personById(con, x.id)!;
    // Their own changes take effect for the rest of this request too.
    return [personJson(con, after.id === me.id ? after : me, after, follow), 200];
  }
  return err(404, "Unknown endpoint");
}

// ------------------------------------------------------------------ built-in accounts (#395)

/** An admin adds anyone; a PM with a team adds people to it. */
export const canAddPerson = (me: Person) => me.role === "admin" || (me.role === "pm" && me.team_id !== null);

/** Why `me` may not add an account named `login`, or null: checked before the password is hashed, and again after. */
export function addDenied(con: Database, me: Person, login: string): Reply | null {
  if (!canAddPerson(me)) return err(403, "Only an admin or a team's PM can add people");
  // --admins makes that login an admin at its first sign-in: a PM creating it would create an admin.
  if (isListedAdmin(login) && me.role !== "admin") return err(403, "Only an admin can add someone --admins lists");
  if (con.query("SELECT 1 FROM people WHERE lower(login)=lower(?)").get(login)) return err(400, "Someone with that username already exists");
  return null;
}

/** Add someone with a temporary password (POST /api/people), or with none (hash null: password sign-in off until one is
 * set). login and the password's hash are already checked. A PM's new person joins the PM's team as a member; an admin
 * may give a team (or none) and a role. */
export function addPerson(con: Database, me: Person, b: Dict, login: string, hash: string | null): Reply {
  const denied = addDenied(con, me, login);
  if (denied) return denied;
  const name = b.name === undefined || b.name === null ? "" : nameArg(b.name, "Name", true);
  if (typeof name !== "string") return name;
  let team = me.role === "admin" ? null : me.team_id, role: Role = "member";
  if (me.role === "admin" && b.team_id !== undefined) {
    const t = teamArg(con, b.team_id);
    if (Array.isArray(t)) return t;
    team = t;
  }
  if (me.role === "admin" && b.role !== undefined) {
    if (!ROLES.includes(b.role as Role)) return err(400, "role must be admin, pm or member");
    role = b.role as Role;
  }
  if (isListedAdmin(login)) role = "admin";
  const follow = followingTeams(con);
  if (team !== null && follow.has(team)) return err(403, `${teamById(con, team)!.name} follows its sign-in group: change the group instead`);
  const ts = now();
  const id = Number(con.query("INSERT INTO people(login, name, team_id, role, created, pw_hash, pw_temp, signin_via) VALUES (?, ?, ?, ?, ?, ?, ?, 'local')")
    .run(login, name, team, role, ts, hash, hash === null ? 0 : 1).lastInsertRowid);
  const p = personById(con, id)!;
  logTeamChange(con, me, "person", id, team, null, personRec(p), ts);
  audit(con, me, "person_add", display(p), "", `${role}${team === null ? "" : ", " + teamById(con, team)!.name}`);
  return [personJson(con, me, p, follow), 201];
}

/** 404 or 403 when `me` may not set this person's password, else null. */
export function passwordDenied(con: Database, me: Person, id: number): Reply | null {
  const x = Number.isInteger(id) ? personById(con, id) : null;
  if (!x) return err(404, "Person not found");
  return personCan(me, x, followingTeams(con)).includes("password") ? null : err(403, "Only an admin or the person's PM can set their password");
}

/** Why the only admin who can sign in keeps their password (#691) and their role (#771); `first` is the way out. */
const lastAdmin = (first: string) => `This is the only admin who can sign in. ${first} first: without one, nobody can manage people, modules or access`;

/** Could an admin other than person `id` still sign in (#691)? With a password, or through a sign-in proxy: as an
 * admin it signed in before, or as anyone --admins lists. With --demo-users, as any sample person who is an admin. */
function otherAdmin(con: Database, id: number): boolean {
  const proxy = !!CFG.user_header;
  if (proxy && CFG.admins.size) return true;
  const rows = con.query("SELECT login, pw_hash, signin_via FROM people WHERE role='admin' AND id!=?").all(id) as Pick<Person, "login" | "pw_hash" | "signin_via">[];
  return rows.some(r => r.pw_hash !== null || (proxy && (r.signin_via === "proxy" || (CFG.demo && CFG.users.has(lower(r.login))))));
}

/** Turning off this person's password would leave no admin who can sign in. */
const keepsPassword = (con: Database, x: Person) => CFG.local && x.role === "admin" && x.pw_hash !== null && !otherAdmin(con, x.id);

/** Set a temporary password (hash) or turn password sign-in off (null) for someone; their sessions end either way. */
export function setPassword(con: Database, me: Person, id: number, hash: string | null): Reply {
  const denied = passwordDenied(con, me, id);
  if (denied) return denied;
  const x = personById(con, id)!;
  // Turning off the last admin's password would leave a server nobody can administer.
  if (hash === null && keepsPassword(con, x)) return err(400, lastAdmin("Give another admin a password"));
  con.query("UPDATE people SET pw_hash=?, pw_temp=? WHERE id=?").run(hash, hash === null ? 0 : 1, id);
  con.query("DELETE FROM sessions WHERE person_id=?").run(id);
  // The password itself is never logged, only that one was set or turned off.
  audit(con, me, "password", display(x), x.pw_hash === null ? "No password" : "", hash === null ? "Password sign-in off" : "Temporary password set");
  return [personJson(con, me, personById(con, id)!, followingTeams(con)), 200];
}

/** One page of the people list (#212): ?filter=team|none|all (team: ?team=<id>, else your own), ?q= matching a name
 * or sign-in id (by=name: only the name shown), ?limit= and ?offset=. counts are before the search, for the filter's labels. */
function pagePeople(con: Database, q: Map<string, string>, rows: Person[], me: Person, follow: Set<number>): Reply {
  const f = q.get("filter") ?? "all";
  if (!["team", "none", "all"].includes(f)) return err(400, "filter must be team, none or all");
  const t = q.get("team");
  const team = t ? toInt(t) : me.team_id;
  const inTeam = (x: Person) => team !== null && x.team_id === team;
  const counts = { team: rows.filter(inTeam).length, none: rows.filter(x => x.team_id === null).length, all: rows.length };
  let out = f === "team" ? rows.filter(inTeam) : f === "none" ? rows.filter(x => x.team_id === null) : rows;
  const s = lower(strip(q.get("q") ?? ""));
  if (s) out = out.filter(x => lower(display(x)).includes(s) || (q.get("by") !== "name" && lower(x.login).includes(s)));
  const limit = Math.max(1, Math.min(toInt(q.get("limit")), 200)), offset = Math.max(0, toInt(q.get("offset") ?? 0));
  return [{ people: out.slice(offset, offset + limit).map(x => ({ ...personJson(con, me, x, follow), ...(personCan(me, x, follow).includes("password") && keepsPassword(con, x) ? { only_admin: true } : {}) })), total: out.length, offset, limit, team, counts }, 200];
}

/** A team's group fields from a PATCH body (#212), into next; an error reply when they don't fit together. */
function mapArgs(con: Database, b: Dict, id: number, next: { grp: string | null; pm_grp: string | null; source: Source }): Reply | null {
  for (const [k, key, what] of [["group", "grp", "The group"], ["pm_group", "pm_grp", "The PM group"]] as const) {
    if (!Object.hasOwn(b, k)) continue;
    const g = groupArg(b[k], what);
    if (Array.isArray(g)) return g;
    next[key] = g;
  }
  if (Object.hasOwn(b, "source")) {
    if (b.source !== "chains" && b.source !== "group") return err(400, "source must be chains or group");
    next.source = b.source;
  }
  // Only turning group mode on needs the header: a team left in it on a server without one stays renameable.
  if (b.source === "group" && !groupsOn()) return err(400, "Teams from sign-in groups need the server's --groups-header setting");
  if (next.source === "group" && !next.grp) return err(400, "Name the team's group before it can follow it");
  if (next.grp && next.grp === next.pm_grp) return err(400, "The PM group must be another group than the team's");
  for (const g of [next.grp, next.pm_grp]) {
    const other = g && con.query("SELECT name FROM teams WHERE id!=? AND (grp=? OR pm_grp=?)").get(id, g, g) as { name: string } | null;
    if (other) return err(400, `${g} is already mapped to ${other.name}`);
  }
  return null;
}
