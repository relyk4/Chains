// Modules (#181): team tools a server can do without. Each is on unless an admin turned it off in Settings (a row in
// team_settings, so turning it back on finds its data as it was) or the operator locked it off with --modules-off.
// While a module is off its API answers as if it weren't there and its changes leave the live-update feed; its data
// stays, and an admin's backup still includes it. A new module is one entry in MODULES; one marked `off` starts off.
// Access (#429): who may use each module, as an admin sets it, among the levels the server can enforce for it.
import type { Database } from "bun:sqlite";
import { audit } from "./audit";
import { logTeamChange } from "./changes";
import { endRooms } from "./chat";
import { now, type Dict } from "./compat";
import { CFG } from "./config";
import { setting } from "./groups";
import type { Person } from "./access";
import { err, type Reply } from "./routes";

/** Meeting chat (#863): on each module that holds a meeting, on until an admin turns it off. */
const CHAT = { id: "chat", name: "Chat in the meeting", on: true };

/** Who may use a module (#429). all: everyone; view: everyone sees it, only PMs and admins change it; pm: only PMs
 * and admins see it. */
export type Access = "all" | "view" | "pm";

interface Module {
  id: string;
  name: string;
  description: string;
  /** The first segment of every /api path the module owns. */
  paths: string[];
  /** The team_changes kinds its records log. */
  kinds: string[];
  /** Settings an admin switches within the module. on: its value until an admin sets one; legacy: the team_settings
   * key an older version stored it under, read while it has no value of its own. */
  options: { id: string; name: string; on: boolean; legacy?: string }[];
  /** The module it builds on: off while that one is. */
  needs?: string;
  /** The access levels an admin may pick; one: no choice. */
  levels: Access[];
  /** The default level, when not the first. */
  access?: Access;
  /** Its own routes already keep its changes to PMs and admins, with their own texts, so `view` refuses nothing more. */
  guarded?: true;
  /** Off until an admin turns it on (#405), instead of on until turned off. */
  off?: boolean;
}

export const MODULES: Module[] = [
  { id: "calendar", name: "Calendar", description: "OOO, holidays, sprints and capacity, velocity and floating holidays.",
    paths: ["ooo", "holidays", "sprints", "pis", "capacity", "velocity", "floating", "timeoff", "feed"],
    kinds: ["ooo", "holiday", "sprint", "capacity", "capacity_ack", "cadence", "sprint_mode", "pi", "floating", "holiday_worked", "pto", "pto_settings"],
    options: [
      { id: "half_day_pto", name: "Allow half-day PTO", on: false, legacy: "half_day_pto" },
      { id: "owner_out", name: "Flag tasks whose owner is out", on: true },
      // The Week, Month and Year views' first day (#530); off is Sunday. Sprints keep their Monday-to-Friday work weeks.
      { id: "week_monday", name: "Start weeks on Monday", on: false },
    ],
    // Fixed (#429): members see the Team, Week, Month and Year tabs; Time off and velocity refuse them per endpoint.
    levels: ["all"] },
  { id: "poker", name: "Scrum poker", description: "Live estimating sessions anyone signed in can join; agreed points land on plan tasks.",
    paths: ["poker"], kinds: [], options: [CHAT], levels: ["all", "pm"] },
  { id: "retros", name: "Retrospectives", description: "Live retro boards per team and sprint; actions become plan tasks and finished retros are kept.",
    paths: ["retros"], kinds: [], options: [CHAT], levels: ["all", "pm"] },
  // Its changes were always the team's PM's and admins' (objectives.ts), so `view` is how it always was: members read
  // and cast their confidence votes, the team's own. No `all`: members editing objectives was never allowed.
  { id: "objectives", name: "Objectives", description: "Each team's objectives for a PI, sprint, quarter or year, with business value and predictability, and a live confidence vote.",
    paths: ["objectives"], kinds: ["objective", "objective_vote", "objective_level"], options: [CHAT], needs: "calendar",
    levels: ["view", "pm"], guarded: true },
  // Plan data (#330): no paths of its own. Off, the page hides the log and Search leaves decisions out; plans keep them.
  // pm hides it from members in the page and Search, but the plan JSON still carries it, so `view` isn't offered.
  { id: "decisions", name: "Decision log", description: "Each plan's decisions: what was decided, by whom and why, linked to the items it concerns.",
    paths: [], kinds: [], options: [], levels: ["all", "pm"] },
  // Plan data (#328), like the Decision log: off, the page hides the log and the flags and Search leaves entries out; plans keep them.
  { id: "raid", name: "Risks & issues", description: "Each plan's risks, assumptions, issues and dependencies, with owners and due dates, flagged on the items they concern.",
    paths: [], kinds: [], options: [], levels: ["all", "pm"] },
  // Plan data (#332) with its own table: off, the page hides the report and /api/plans/<id>/reports answers 404; the saved reports stay.
  { id: "reports", name: "Status report", description: "A one-page report per plan of what finished, slipped and is at risk since an earlier version, to save, print or send.",
    paths: [], kinds: [], options: [], levels: ["all", "view", "pm"], access: "view" },
  // Plan data (#397), like the Decision log: off, the page hides the roadmap and the Status report leaves it out; plans keep it.
  { id: "roadmap", name: "High-level roadmap", description: "Each plan's roadmap for stakeholders: swimlanes of phase bars and markers on a time axis, linked to the plan or typed in.",
    paths: [], kinds: [], options: [], levels: ["all", "pm"] },
  { id: "standup", name: "Standup", description: "A daily check-in per person: yesterday, today, blockers and mood, seen by the team; blockers can become issues.",
    paths: ["standups"], kinds: [], options: [CHAT], levels: ["all", "pm"] },
  // Off until an admin turns it on (#405): a survey of how people feel is the team's choice to make.
  { id: "health", name: "Health check", description: "A recurring pulse survey per team, a few questions scored 1 to 5, with the trend per sprint.",
    paths: ["pulse"], kinds: [], options: [], off: true, levels: ["all", "pm"] },
  { id: "ideas", name: "Ideas", description: "A team's ideas with who asked, votes and a status; promoting one makes it a task or feature on a plan.",
    paths: ["ideas"], kinds: [], options: [], levels: ["all", "pm"] },
  // Off until an admin turns it on (#707): a token lets a program act as its owner. Off stops every token at once and
  // keeps them; tokens.ts refuses /ext/ while it is.
  { id: "tokens", name: "Access tokens", description: "Secrets people make so a script or an AI assistant can act as them through the API, with an expiry they pick; revoking one stops it at once.",
    paths: ["tokens"], kinds: [], options: [], off: true, levels: ["all", "pm"] },
];

const key = (id: string) => "module." + id;
const put = (con: Database, k: string, on: boolean) =>
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(key(k), on ? "on" : "off");

/** Was the module turned off in Settings, or never turned on when it starts off? (Not the lock.) */
const switchedOff = (con: Database, id: string) =>
  (setting(con, key(id)) ?? (MODULES.find(m => m.id === id)?.off ? "off" : "on")) === "off";

const optionOf = (id: string, opt: string) => MODULES.find(m => m.id === id)!.options.find(o => o.id === opt)!;
/** Option `opt` of module `id` as set, or its legacy key, or its default; whether or not the module is on. */
export function optionValue(con: Database, id: string, opt: string): boolean {
  const o = optionOf(id, opt), v = setting(con, key(`${id}.${opt}`)) ?? (o.legacy ? setting(con, o.legacy) : undefined);
  return v === undefined ? o.on : v === "on";
}
/** Is option `opt` of module `id` on? Off with its module. */
export const optionOn = (con: Database, id: string, opt: string) => moduleOn(con, id) && optionValue(con, id, opt);

/** Set an option (an admin's change, or a restore), logged; returns whether it changed. */
export function setOption(con: Database, me: Person, id: string, opt: string, on: boolean, ts: number): boolean {
  if (optionValue(con, id, opt) === on) return false;
  const m = MODULES.find(x => x.id === id)!, o = optionOf(id, opt);
  put(con, `${id}.${opt}`, on);
  logTeamChange(con, me, "module_option", `${id}.${opt}`, null, { name: o.name, module: m.name, on: !on }, { name: o.name, module: m.name, on }, ts);
  audit(con, me, "module_option", `${m.name}: ${o.name}`, on ? "Off" : "On", on ? "On" : "Off");
  endChats(con);
  return true;
}

/** A kind of chat room (chatRoutes.ts) and the module it belongs to. */
const CHAT_ROOMS: Record<string, string> = { poker: "poker", retro: "retros", standup: "standup", objectives: "objectives" };
/** End the chats of every module that is off, or whose chat is (#863): what was said goes, rather than wait for it to be
 * turned on again. */
function endChats(con: Database) { for (const [kind, id] of Object.entries(CHAT_ROOMS)) if (!optionOn(con, id, "chat")) endRooms(kind) }

export function moduleOn(con: Database, id: string): boolean {
  const needs = MODULES.find(m => m.id === id)?.needs;
  return !CFG.modules_off.has(id) && !switchedOff(con, id) && (!needs || moduleOn(con, needs));
}

/** The module's access level as an admin set it, or its default; a stored level it no longer offers counts as default. */
export function accessOf(con: Database, id: string): Access {
  const m = MODULES.find(x => x.id === id)!, v = setting(con, `module.${id}.access`) as Access | undefined;
  return v && m.levels.includes(v) ? v : m.access ?? m.levels[0]!;
}

/** May `me` see module `id` (on or not)? Without a person (no sign-in) roles don't apply. */
export const mayView = (con: Database, me: Person | null, id: string) => !me || me.role !== "member" || accessOf(con, id) !== "pm";
/** May `me` change module `id`'s data? */
export const mayChange = (con: Database, me: Person | null, id: string) => !me || me.role !== "member" || accessOf(con, id) === "all";

/** A member's 403 when the module owning /api/<p[0]> doesn't let them do `method` there; null when allowed (or no
 * module owns the path). */
export function refusedPath(con: Database, me: Person | null, method: string, p: string[]): Reply | null {
  const m = MODULES.find(x => x.paths.includes(p[0] ?? ""));
  return m && me ? refused(con, me, m.id, method) : null;
}

/** Each module as a refusal names it: "Only PMs and admins can use Scrum poker", "… the Status report". */
const SAY: Record<string, string> = { calendar: "the Calendar", poker: "Scrum poker", retros: "Retrospectives", objectives: "Objectives",
  decisions: "the Decision log", raid: "Risks & issues", reports: "the Status report", roadmap: "the High-level roadmap", standup: "Standup", health: "the Health check", ideas: "Ideas",
  tokens: "Access tokens" };
/** A level as the audit log shows it, in the Settings choice's words. */
const LEVEL_SAY: Record<Access, string> = { all: "Everyone", view: "Members view only", pm: "PMs and admins only" };

/** 403 when `me` may not do `method` in module `id`; null when allowed. */
export function refused(con: Database, me: Person, id: string, method: string): Reply | null {
  const m = MODULES.find(x => x.id === id)!;
  if (!mayView(con, me, id)) return err(403, `Only PMs and admins can use ${SAY[id] ?? m.name}`);
  if (method === "GET" || m.guarded || mayChange(con, me, id)) return null;
  return err(403, `Only PMs and admins can change ${SAY[id] ?? m.name}`);
}

/** The module that owns /api/<first>, when it is off; null when it's on or no module owns the path. */
export const offPath = (con: Database, first: string | undefined) =>
  MODULES.find(m => m.paths.includes(first ?? "") && !moduleOn(con, m.id)) ?? null;

/** The team_changes kinds of every module that is off, which the live-update feed leaves out. */
export const offKinds = (con: Database) => new Set(MODULES.filter(m => !moduleOn(con, m.id)).flatMap(m => m.kinds));

/** Half-day PTO (#202): a PTO day may be a morning or an afternoon. Off until an admin turns it on. */
export const halfDays = (con: Database) => optionOn(con, "calendar", "half_day_pto");

/** Every module as `me` sees it. on: in use now; locked: --modules-off, so Settings can't turn it on; options:
 * its settings, each as set; needs (#331): the module it builds on, only on one that has one; access (#429): who may
 * use it; levels: the ones an admin may pick; can: what `me` may do with it ("view", "change"). */
export const modulesJson = (con: Database, me: Person) => MODULES.map(m => ({
  id: m.id, name: m.name, description: m.description, on: moduleOn(con, m.id), locked: CFG.modules_off.has(m.id),
  options: m.options.map(o => ({ id: o.id, name: o.name, on: optionValue(con, m.id, o.id) })),
  ...(m.needs ? { needs: m.needs } : {}),
  access: accessOf(con, m.id), levels: m.levels,
  can: [...(mayView(con, me, m.id) ? ["view"] : []), ...(mayChange(con, me, m.id) ? ["change"] : [])],
}));

/** PATCH /api/modules/<id> {"on": bool}: an admin turns a module on or off; PATCH /api/modules/calendar
 * {"options": {"<option>": bool}} switches its options (#200, #202); {"access": level} sets who may use it (#429).
 * null for any other path. */
export function routeModules(method: string, p: string[], b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "modules") return null;
  if (!me) return err(404, "Modules need a sign-in proxy (--trust-user-header)");
  if (p.length === 1 && method === "GET") return [modulesJson(con, me), 200];
  if (p.length !== 2 || method !== "PATCH") return null;
  const m = MODULES.find(x => x.id === p[1]);
  if (!m) return err(404, "Module not found");
  if (me.role !== "admin") return err(403, "Only an admin can change modules");
  if (Object.hasOwn(b, "options")) return setOptions(con, me, m, b.options);
  if (Object.hasOwn(b, "access")) return setAccess(con, me, m, b.access);
  if (typeof b.on !== "boolean") return err(400, "on must be true or false");
  if (CFG.modules_off.has(m.id)) return err(409, `${m.name} is turned off on this server`);
  const was = !switchedOff(con, m.id);
  if (was !== b.on) {
    put(con, m.id, b.on);
    endChats(con);
    logTeamChange(con, me, "module", m.id, null, { name: m.name, on: was }, { name: m.name, on: b.on }, now());
    audit(con, me, "module", m.name, was ? "On" : "Off", b.on ? "On" : "Off");
  }
  return [modulesJson(con, me).find(x => x.id === m.id), 200];
}

/** PATCH /api/modules/<id> {"access": level}: an admin sets who may use the module (#429), logged. Works while it is off. */
function setAccess(con: Database, me: Person, m: Module, a: unknown): Reply {
  if (!m.levels.includes(a as Access)) return err(400, `${m.name} access must be one of: ${m.levels.join(", ")}`);
  const was = accessOf(con, m.id);
  if (was !== a) {
    con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1")
      .run(`module.${m.id}.access`, a as string);
    logTeamChange(con, me, "module_access", m.id, null, { name: m.name, access: was }, { name: m.name, access: a }, now());
    audit(con, me, "module_access", m.name, LEVEL_SAY[was], LEVEL_SAY[a as Access]);
  }
  return [modulesJson(con, me).find(x => x.id === m.id), 200];
}

/** PATCH /api/modules/<id> {"options": {"<option>": bool}}: an admin switches a module's options (#200). Works while the
 * module is off, so it is set before turning it on. */
function setOptions(con: Database, me: Person, m: Module, o: unknown): Reply {
  if (!o || typeof o !== "object" || Array.isArray(o)) return err(400, "options must be an object");
  const set = Object.entries(o as Dict);
  for (const [k, v] of set) {
    if (!m.options.some(x => x.id === k)) return err(400, `${m.name} has no option ${k}`);
    if (typeof v !== "boolean") return err(400, `${k} must be true or false`);
  }
  const ts = now();
  for (const [k, v] of set) setOption(con, me, m.id, k, v as boolean, ts);
  return [modulesJson(con, me).find(x => x.id === m.id), 200];
}
