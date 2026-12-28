// Sprints for the Calendar from GitLab iterations (#539), the way jirasprints.ts reads Jira boards: an admin picks, per
// team, the GitLab group (optionally one iteration cadence) its sprints come from; a sync reads the group's iterations
// and, for current and closed ones, the summed weight of their closed issues per assignee, matched to the team's people
// by user name (their sign-in id) or display name. Iterations are Premium and Ultimate only: a 403 or 404 for the list
// means the group has none, said once in the sync's note, not an error to retry.
import type { Database } from "bun:sqlite";
import type { Person } from "../access";
import type { Reply } from "../routes";
import { MAX_DAYS } from "../sprints";
import { dayNum } from "../../shared/dates";
import type { SprintState } from "../../shared/sprintstate";
import { isDict, lower, stripChars, urlencode, BadValue, type Dict, type JsonVal } from "../compat";
import { allow, day, gitKeyOk, iterName, needAllow, pages } from "./common";
import { call, keyOf } from "./gitlab";
import { IntError, type IntCfg } from "./http";
import { KEEP, routeSprintSync, setTeamLink, syncAll, teamLinks, type Done, type ExtSprint, type SprintSrc } from "./sprintsync";

/** "group/sub" or "group/sub cadence:12". */
const SCOPE_RE = /^([\w.-]{1,100}(?:\/[\w.-]{1,100}){0,19})(?:\s+cadence:\s*(\d{1,18}))?$/;
const ID_RE = /^\d{1,18}$/;
const SCOPE = "The GitLab token needs the read_api scope to read iterations.";

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The group path and cadence id ("" for every cadence), or null for anything else ("." and ".." segments included). */
function parseScope(s: string): [string, string] | null {
  const m = SCOPE_RE.exec(s.trim());
  return m && !m[1]!.split("/").some(x => x === "." || x === "..") ? [m[1]!, m[2] ?? ""] : null;
}

/** The group is one the admin allows, inside one, or holds an allowed project or group (its iterations are theirs). */
function groupAllowed(cfg: IntCfg, group: string): void {
  needAllow(cfg, "GitLab");
  const g = group.toLowerCase();
  if (!allow(cfg).some(a => {
    const x = stripChars(a.toLowerCase(), "/");
    return g === x || g.startsWith(x + "/") || x.startsWith(g + "/");
  })) throw new IntError(`${group} is not in the projects an admin allowed for GitLab`);
}


/** GitLab's REST sends an iteration's state as 1 (upcoming), 2 (current) or 3 (closed); newer ones may send the word. */
const stateOf = (v: unknown): SprintState | undefined => v === 1 || v === "upcoming" ? "planned" : v === 2 || v === "current" || v === "started" ? "active" : v === 3 || v === "closed" ? "closed" : undefined;

async function fetchIterations(cfg: IntCfg, scope: string): Promise<ExtSprint[] | string> {
  const parsed = parseScope(scope);
  if (!parsed) throw new IntError("Enter a GitLab group path, like acme/web, optionally followed by cadence:12");
  const [group, cadence] = parsed;
  groupAllowed(cfg, group);
  const gid = encodeURIComponent(group);
  let raw: JsonVal[];
  try {
    raw = await pages(page => call(cfg, "GET", `groups/${gid}/iterations?` + urlencode([["per_page", 100], ["page", page]])),
      "GitLab answered the iteration list with something other than a list", isDict);
  } catch (e) {
    if (!(e instanceof IntError) || (e.status !== 403 && e.status !== 404)) throw e;
    // Free answers 403 or 404 for iterations; so do a wrong group and a token without access. Only a group the token
    // can read makes it "no iterations".
    if (e.message.includes("insufficient_scope")) throw new IntError(SCOPE);
    try {
      await call(cfg, "GET", `groups/${gid}`);
    } catch (p) {
      if (p instanceof IntError && p.message.includes("insufficient_scope")) throw new IntError(SCOPE);
      if (p instanceof IntError && (p.status === 403 || p.status === 404)) throw new IntError(`GitLab can't see the group ${group} with this token. Check the group path and the token's access.`);
      throw p;
    }
    return `GitLab has no iterations for ${group}. Iterations need GitLab Premium or Ultimate.`;
  }
  const its = raw.filter(isDict);
  if (cadence && its.some(it => !Object.hasOwn(it, "iteration_cadence_id"))) {
    throw new IntError("This GitLab doesn't say which cadence an iteration is in. Leave cadence: out to use the group's iterations.");
  }
  const list = its.filter(it => !cadence || String(it.iteration_cadence_id) === cadence)
    .map(it => {
      const start = day(it.start_date), end = day(it.due_date);
      return { id: "gl:" + String(it.id), raw: String(it.id), name: iterName(it), state: stateOf(it.state), start, end, done: null as Map<string, Done> | null };
    })
    .filter(s => ID_RE.test(s.raw) && s.start && s.end && s.end >= s.start && dayNum(s.end)! - dayNum(s.start)! < MAX_DAYS)
    .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0)).slice(-KEEP);
  for (const s of list) {
    if (s.state !== "active" && s.state !== "closed") continue;
    const issues = await pages(page => call(cfg, "GET", `groups/${gid}/issues?` + urlencode([["iteration_id", s.raw], ["state", "closed"],
      ["scope", "all"], ["per_page", 100], ["page", page]])), "GitLab answered an iteration's issues with something other than a list", isDict);
    const done = new Map<string, Done>();
    for (const i of issues) {
      if (!isDict(i) || typeof i.weight !== "number" || !(i.weight > 0) || !gitKeyOk(cfg, keyOf(cfg, i))) continue;
      const a = Array.isArray(i.assignees) && isDict(i.assignees[0]) ? i.assignees[0] : isDict(i.assignee) ? i.assignee : {};
      const email = text(a.public_email) || text(a.username), name = text(a.name), k = lower(email || name);
      const d = done.get(k) ?? { email, name: name || email || "Unassigned", sp: 0 };
      d.sp += i.weight;
      done.set(k, d);
    }
    s.done = done;
  }
  return list;
}

const GITLAB: SprintSrc = {
  kind: "gitlab", label: "GitLab", table: "gitlab_iterations", col: "scope", key: "gitlab", fetch: fetchIterations,
  none: "No GitLab group is set for this team's iterations. An admin sets one in Settings > Integrations > GitLab.",
};

/** Every team and its group, for the GitLab card in Settings. */
export const gitlabIterations = (con: Database): Dict[] => teamLinks(con, GITLAB);

/** Set groups from the admin's PUT: {team_id: "group[ cadence:N]", or "" for none}. A changed one forgets its last sync. */
export function setGitlabIterations(con: Database, v: unknown): void {
  if (!isDict(v)) throw new BadValue("iterations must map team ids to GitLab group paths");
  for (const [k, raw] of Object.entries(v)) {
    const team = Number(k), scope = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : null;
    if (!Number.isInteger(team) || !con.query("SELECT 1 FROM teams WHERE id=?").get(team)) throw new BadValue(`No team ${k}`);
    if (scope === null || (scope && !parseScope(scope))) throw new BadValue("Enter a GitLab group path, like acme/web, optionally followed by cadence:12", `iterations.${team}`);
    if (scope && con.query("SELECT 1 FROM jira_boards WHERE team_id=?").get(team)) {
      throw new BadValue("This team's sprints come from a Jira board. Clear its board on the Jira card first.", `iterations.${team}`);
    }
    setTeamLink(con, GITLAB, team, scope);
  }
}

/** Background sync for every team with a group (the poll calls it on GitLab's interval). */
export const syncAllIterations = (): Promise<void> => syncAll(GITLAB);

/** /api/integrations/gitlab/sprints?team=N, like Jira's. */
export const routeGitlabSprints = (method: string, p: string[], q: Map<string, string>, b: Dict, me: Person | null): Promise<Reply> =>
  routeSprintSync(GITLAB, method, p, q, b, me);
