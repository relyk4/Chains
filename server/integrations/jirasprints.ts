// Sprints for the Calendar from Jira (#201): an admin picks the Jira board each team's sprints come from; a sync reads
// the board's sprints (name, start, end) and, per active or closed sprint, the story points of its done issues, summed
// per assignee and matched to the team's people by Jira email (their sign-in id) or display name. Read only toward Jira,
// on the integration's own site, token and project allow-list. What a sync does with them is in sprintsync.ts.
import type { Database } from "bun:sqlite";
import type { Person } from "../access";
import type { Reply } from "../routes";
import { MAX_DAYS } from "../sprints";
import { dayNum } from "../../shared/dates";
import type { SprintState } from "../../shared/sprintstate";
import { isDict, lower, urlencode, BadValue, type Dict } from "../compat";
import { allow, day, INT_PAGES, needAllow } from "./common";
import { IntError, type IntCfg } from "./http";
import { agile, spField } from "./jira";
import { KEEP, routeSprintSync, setTeamLink, syncAll, teamLinks, type Done, type ExtSprint, type SprintSrc } from "./sprintsync";

const BOARD_RE = /^\d{1,18}$/;

const STATES: Record<string, SprintState> = { future: "planned", active: "active", closed: "closed" };

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The board's newest sprints from Jira, each active or closed one with its done SP per assignee. The board must be in
 * a project the admin allows, and only issues from allowed projects count. */
async function fetchBoard(cfg: IntCfg, board: string): Promise<ExtSprint[]> {
  needAllow(cfg, "Jira");
  const keys = new Set(allow(cfg).map(a => a.toUpperCase()));
  const field = spField(cfg);
  if (!field) throw new IntError("The story points field must be a field id, like customfield_10016");
  const b = await agile(cfg, `board/${board}`);
  const loc = isDict(b) && isDict(b.location) ? b.location : null;
  if (!keys.has(text(loc?.projectKey).toUpperCase())) throw new IntError(`Board ${board} is not in a project an admin allows for Jira`);
  const raw: Dict[] = [];
  for (let p = 0; p < INT_PAGES; p++) {
    const page = await agile(cfg, `board/${board}/sprint?` + urlencode([["startAt", raw.length], ["maxResults", 50]]));
    if (!isDict(page) || !Array.isArray(page.values)) throw new IntError("Jira answered the sprint list with something other than a page");
    raw.push(...page.values.filter(isDict));
    if (page.isLast !== false || !page.values.length) break;
  }
  const list = raw.map(s => ({ id: String(s.id), name: Array.from(text(s.name).trim()).slice(0, 80).join(""), state: text(s.state),
    start: day(s.startDate), end: day(s.endDate), complete: day(s.completeDate), done: null as Map<string, Done> | null }))
    .filter(s => BOARD_RE.test(s.id) && s.name && s.start && s.end && s.end >= s.start && dayNum(s.end)! - dayNum(s.start)! < MAX_DAYS)
    .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0)).slice(-KEEP);
  const out: ExtSprint[] = list.map(s => {
    // Completed before its end (#745): it ended that day, as closing early does here, and its end was only planned.
    const closed = s.state === "closed" && s.complete ? s.complete : null, early = closed !== null && closed >= s.start && closed < s.end;
    return { id: s.id, name: s.name, start: s.start, end: early ? closed : s.end, done: null, closed, planned_end: early ? s.end : null, state: STATES[s.state] };
  });
  for (const s of out) {
    if (s.state !== "active" && s.state !== "closed") continue;
    const done = new Map<string, Done>();
    let seen = 0;
    for (let p = 0; p < INT_PAGES; p++) {
      const page = await agile(cfg, `board/${board}/sprint/${s.id}/issue?` + urlencode([["fields", `assignee,status,${field}`], ["startAt", seen], ["maxResults", 100]]));
      if (!isDict(page) || !Array.isArray(page.issues)) throw new IntError("Jira answered a sprint's issues with something other than a page");
      for (const i of page.issues) {
        if (!isDict(i) || !keys.has(text(i.key).split("-")[0]!.toUpperCase())) continue;
        const f = isDict(i.fields) ? i.fields : {};
        const cat = isDict(f.status) && isDict(f.status.statusCategory) ? f.status.statusCategory.key : null;
        const v = f[field];
        if (cat !== "done" || typeof v !== "number" || !(v > 0)) continue;
        const a = isDict(f.assignee) ? f.assignee : {};
        const email = text(a.emailAddress), name = text(a.displayName), k = lower(email || name);
        const d = done.get(k) ?? { email, name: name || email || "Unassigned", sp: 0 };
        d.sp += v;
        done.set(k, d);
      }
      seen += page.issues.length;
      if (!page.issues.length || seen >= (typeof page.total === "number" ? page.total : 0)) break;
    }
    s.done = done;
  }
  return out;
}

const JIRA: SprintSrc = {
  kind: "jira", label: "Jira", table: "jira_boards", col: "board_id", key: "jira", fetch: fetchBoard,
  none: "No Jira board is set for this team. An admin sets one in Settings > Integrations > Jira.",
};

/** Every team and its board, for the Jira card in Settings. */
export const jiraBoards = (con: Database): Dict[] => teamLinks(con, JIRA);

/** Set boards from the admin's PUT: {team_id: board id, or "" for none}. A changed board forgets its last sync. */
export function setJiraBoards(con: Database, v: unknown): void {
  if (!isDict(v)) throw new BadValue("boards must map team ids to Jira board ids");
  for (const [k, raw] of Object.entries(v)) {
    const team = Number(k), board = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : null;
    if (!Number.isInteger(team) || !con.query("SELECT 1 FROM teams WHERE id=?").get(team)) throw new BadValue(`No team ${k}`);
    if (board === null || (board && !BOARD_RE.test(board))) throw new BadValue("A Jira board id is a number, like 12", `boards.${team}`);
    if (board && con.query("SELECT 1 FROM gitlab_iterations WHERE team_id=?").get(team)) {
      throw new BadValue("This team's sprints come from GitLab iterations. Clear its group on the GitLab card first.", `boards.${team}`);
    }
    setTeamLink(con, JIRA, team, board);
  }
}

/** Background sync for every team with a board (the poll calls it on Jira's interval). */
export const syncAllTeams = (): Promise<void> => syncAll(JIRA);

/** /api/integrations/jira/sprints?team=N: GET the sync's state, POST to sync now; …/sprints/accept takes one value. */
export const routeJiraSprints = (method: string, p: string[], q: Map<string, string>, b: Dict, me: Person | null): Promise<Reply> =>
  routeSprintSync(JIRA, method, p, q, b, me);
