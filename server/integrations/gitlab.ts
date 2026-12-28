// GitLab self-managed or gitlab.com, REST v4 with a PRIVATE-TOKEN. Scope: group/project, optionally milestone:Title.
// Epics (Premium) become features over their issues; "blocks" issue links become links. Epics come from the REST epics
// API, deprecated since GitLab 17.0; only when it answers 404 or 410 is the epic read as a work item through GraphQL (#540).
// Keys are group/project#iid; epics are group&iid.
import { get, isDict, or, quote, str, strip, truthy, urlencode, urlparse, type Dict, type JsonVal } from "../compat";
import {
  at, day, gitAllowed, findProject, gitCat, gitEntry, gitKeyOk, INT_MAX, iter, iterName, num, og, pages, rec, refKey, refScope, spOf, step,
  type Provider, type Rec, type StepResult,
} from "./common";
import { db } from "../db";
import { http, IntError, type IntCfg } from "./http";

/** Some team takes its Calendar sprints from GitLab iterations (#539). */
const iterLinked = () => !!db().query("SELECT 1 FROM gitlab_iterations LIMIT 1").get();

export const call = (cfg: IntCfg, method: string, path: string, body?: unknown) =>
  http(cfg, method, String(cfg.base_url).replace(/\/+$/, "") + "/api/v4/" + path, { "PRIVATE-TOKEN": str(or(cfg.token, "")) }, body);

/** group/project#iid from an issue's web_url, below the base URL's own path (GitLab under https://host/gitlab). */
export function keyOf(cfg: IntCfg, i: JsonVal): string {
  let path = urlparse(str(or(get(i, "web_url"), ""))).path;
  const pre = urlparse(str(or(cfg.base_url, ""))).path.replace(/\/+$/, "");
  if (pre && path.startsWith(pre + "/")) path = path.slice(pre.length);
  const m = /^\/([^/]+(?:\/[^/]+)*)\/-\/(?:issues|work_items)\/(\p{Nd}+)/u.exec(path);
  return m ? `${m[1]}#${m[2]}` : "";
}

async function user(cfg: IntCfg, who: string): Promise<unknown> {
  const found = iter(or(await call(cfg, "GET", "users?" + urlencode([["search", who]])), []));
  const w = who.toLowerCase();
  const exact = found.filter(u => [str(get(u, "name", "")).toLowerCase(), str(get(u, "username", "")).toLowerCase()].includes(w));
  const pick = exact.length ? exact : found.length === 1 ? found : [];
  if (!pick.length) throw new IntError(`No single GitLab user matches "${who}"`);
  return at(pick[0], "id");
}

const EPIC_Q = `query($path: ID!, $iid: String!) { group(fullPath: $path) { workItems(iid: $iid, types: [EPIC]) { nodes {
  title state webUrl widgets { ... on WorkItemWidgetStartAndDueDate { startDate dueDate } } } } } }`;

/** An epic key, group&iid: [group path, iid]. */
const EPIC_RE = /^([\w.-]+(?:\/[\w.-]+)*)&(\d{1,9})$/;
function epicKey(key: unknown): [string, string] | null {
  const m = EPIC_RE.exec(typeof key === "string" ? key : "");
  return m && !m[1]!.split("/").some(s => s === "." || s === "..") ? [m[1]!, m[2]!] : null;
}

/** An epic as a work item (GitLab 17.2+, GA in 18.1), in the REST epic's shape: {title, state, web_url, due_date}.
 * Empty when GraphQL has no such epic or answers with errors; the same token, cap and deadline as every read.
 * start_date too (#557). */
async function workItemEpic(cfg: IntCfg, path: string, iid: string): Promise<JsonVal> {
  const r = await http(cfg, "POST", String(cfg.base_url).replace(/\/+$/, "") + "/api/graphql",
    { "PRIVATE-TOKEN": str(or(cfg.token, "")) }, { query: EPIC_Q, variables: { path, iid } });
  const n = iter(or(og(og(og(og(r, "data"), "group"), "workItems"), "nodes"), []))[0];
  if (!isDict(n)) return {};
  const ws = iter(or(get(n, "widgets"), []));
  const due = ws.map(w => og(w, "dueDate")).find(d => typeof d === "string");
  const start = ws.map(w => og(w, "startDate")).find(d => typeof d === "string");
  return { title: or(get(n, "title"), ""), state: str(or(get(n, "state"), "")).toUpperCase() === "CLOSED" ? "closed" : "opened",
    web_url: or(get(n, "webUrl"), ""), due_date: due ?? null, start_date: start ?? null };
}

/** The epic's group path from the issue's epic.url (/groups/acme/sub/-/epics/2), else the project's group. */
function epicGroup(ep: JsonVal, proj: string): string {
  const m = /\/groups\/(.+?)\/-\/epics\//.exec(str(or(get(ep, "url"), "")));
  return m ? m[1]! : proj.replace(/\/[^/]+$/, "");
}

/** Send changes to an epic (#557): its fixed Start and Due (a blank one goes back to following its issues); nothing else. */
async function pushEpic(cfg: IntCfg, ch: Dict, [group, iid]: [string, string]): Promise<StepResult[]> {
  const path = `groups/${quote(group, "")}/epics/${iid}`, out: StepResult[] = [];
  for (const [k, f] of [["start", "start_date"], ["due", "due_date"]] as const) {
    if (!Object.hasOwn(ch, k)) continue;
    const v = day(ch[k]) || null;
    await step(out, "GitLab", k, () => call(cfg, "PUT", path, { [`${f}_is_fixed`]: !!v, [`${f}_fixed`]: v }));
  }
  for (const k of ["status", "assignee", "blocks"]) if (Object.hasOwn(ch, k)) out.push([k, false, `Only an epic's dates are sent to GitLab`]);
  return out;
}

export const GitLab: Provider = {
  kind: "gitlab", label: "GitLab",
  scope_hint: "group/project, optionally milestone:Title",
  deployments: [["cloud", "GitLab.com"], ["server", "Self-managed"]],
  cloud_base: "https://gitlab.com",
  cloud_hosts: ["gitlab.com"],
  fields: ["base_url", "project", "ca_file", "insecure", "allow", "allow_http"],
  hints: {
    cloud_say: "Fixed for GitLab.com. The server only calls it because it was started with --integrations.",
    cloud_token_label: "Access token",
    cloud_token: "A GitLab.com personal, group or project access token with the api scope (read_api is enough to read).",
    base_url: "https://gitlab.example.mil", base_say: "Your GitLab's own https:// address, without /api/v4.",
    token_label: "Access token",
    token: "A personal, group or project access token with the api scope (read_api is enough to read).",
    project: "group/project", allow_label: "Projects plans may follow", allow: "acme/shop, acme",
    allow_say: "group/project entries, or a group to allow all its projects, separated by commas.",
  },

  // An epic (group&iid, #557) while the admin allows its group.
  key_ok: (cfg, key) => {
    const ep = epicKey(key);
    if (!ep) return gitKeyOk(cfg, key);
    try {
      return !!gitAllowed(cfg, ep[0], "GitLab");
    } catch (e) {
      if (e instanceof IntError) return false;
      throw e;
    }
  },
  entry_ok: a => gitEntry(a),
  // Labels (#382, #396) and weight as story points (#538) follow GitLab on pull; neither is written back. The sprint
  // follows the issue's iteration only once a team takes its sprints from GitLab (#539), so Free never blanks them.
  owns: () => ["name", "status", "owner", "due", "labels", "sp", ...(iterLinked() ? ["sprint"] : [])],

  async test(cfg) {
    const me = or(await call(cfg, "GET", "user"), {});
    return `Connected as ${str(or(get(me, "name"), or(get(me, "username"), "unknown user")))}`;
  },

  async pull(cfg, scope) {
    const [proj, ms] = refScope(scope, ["project", "group/project"]);
    gitAllowed(cfg, proj, "GitLab");
    const pq = quote(proj, "");
    const q: [string, unknown][] = [["scope", "all"], ["per_page", 100]];
    if (ms) q.push(["milestone", ms]);
    const issues = await findProject("GitLab", "project", proj, pages(page => call(cfg, "GET", `projects/${pq}/issues?${urlencode([...q, ["page", page]])}`),
      "GitLab answered with something other than a list of issues", isDict));
    const recs: Rec[] = [], linked = iterLinked();
    const epics = new Map<string, JsonVal>();
    for (const i of issues.slice(0, INT_MAX)) {
      const key = keyOf(cfg, i);
      if (!key) continue;
      const labels = iter(or(get(i, "labels"), [])).map(l => str(l));
      const ep = or(get(i, "epic"), {});
      const ek = truthy(get(ep, "iid")) ? `${proj.replace(/\/[^/]+$/, "")}&${num(ep.iid)}` : "";
      if (ek) epics.set(ek, ep);
      const blocks: string[] = [];
      for (const l of iter(or(await call(cfg, "GET", `projects/${pq}/issues/${num(get(i, "iid"))}/links`), []))) {
        if (isDict(l) && get(l, "link_type") === "blocks" && keyOf(cfg, l)) blocks.push(keyOf(cfg, l));
      }
      const a = iter(or(get(i, "assignees"), truthy(get(i, "assignee")) ? [i.assignee] : []));
      recs.push(rec({
        key, url: or(get(i, "web_url"), ""), title: or(get(i, "title"), ""), type: or(get(i, "issue_type"), "issue"),
        status: get(i, "state", ""), status_category: gitCat(get(i, "state"), labels),
        assignee: a.length ? get(or(a[0], {}), "name", "") : "", due: day(get(i, "due_date")),
        done: day(get(i, "closed_at")), parent_key: ek, blocks, labels,
        release: truthy(get(i, "milestone")) ? og(get(i, "milestone"), "title", "") : "",
        sp: spOf(get(i, "weight")), // Premium; Free sends none
        ...(linked && isDict(get(i, "iteration")) ? { sprint: iterName(get(i, "iteration") as Dict), sprint_id: "gl:" + String(get(get(i, "iteration") as Dict, "id")) } : {}),
      }));
    }
    for (const [ek, ep] of epics) {
      let full: JsonVal = {};
      const gid = get(ep, "group_id");
      if (typeof gid === "number" && Number.isInteger(gid)) {
        try {
          full = or(await call(cfg, "GET", `groups/${gid}/epics/${str(at(ep, "iid"))}`), {});
        } catch (e) {
          if (!(e instanceof IntError)) throw e;
          full = {}; // epics need Premium; without them the issues still come in, ungrouped
          if (e.status === 404 || e.status === 410) {
            try {
              full = await workItemEpic(cfg, epicGroup(ep, proj), str(at(ep, "iid")));
            } catch (e2) {
              if (!(e2 instanceof IntError)) throw e2;
            }
          }
        }
      }
      recs.push(rec({
        key: ek, url: or(get(full, "web_url"), or(get(ep, "url"), "")), title: or(get(full, "title"), or(get(ep, "title"), ek)),
        type: "Epic", status: get(full, "state", ""), status_category: gitCat(get(full, "state"), []), due: day(get(full, "due_date")),
        start: day(get(full, "start_date")),
      }));
    }
    return { records: recs };
  },

  async push(cfg, ch) {
    const ep = epicKey(ch.key);
    if (ep) return pushEpic(cfg, ch, ep);
    const ref = refKey(ch.key);
    if (!ref) return [["key", false, `${str(ch.key)} is not a GitLab issue reference`]];
    const path = `projects/${quote(ref[0], "")}/issues/${ref[1]}`;
    const out: StepResult[] = [];
    if (Object.hasOwn(ch, "status")) {
      await step(out, "GitLab", "status", async () => {
        if (!["todo", "doing", "done"].includes(ch.status as string)) throw new IntError("GitLab issues are only open or closed");
        await call(cfg, "PUT", path, { state_event: ch.status === "done" ? "close" : "reopen" });
      });
    }
    if (Object.hasOwn(ch, "assignee")) {
      const who = strip(str(or(ch.assignee, "")));
      await step(out, "GitLab", "assignee", async () => call(cfg, "PUT", path, { assignee_ids: who ? [await user(cfg, who)] : [] }));
    }
    if (Object.hasOwn(ch, "due")) await step(out, "GitLab", "due", () => call(cfg, "PUT", path, { due_date: or(ch.due, null) }));
    if (Object.hasOwn(ch, "start")) out.push(["start", false, "GitLab issues have no start date"]);
    for (const other of iter(or(ch.blocks, []))) {
      const o = refKey(other);
      if (!o) {
        out.push([`blocks ${str(other)}`, false, `${str(other)} is not a GitLab issue reference`]);
        continue;
      }
      await step(out, "GitLab", `blocks ${str(other)}`, () => call(cfg, "POST", path + "/links", {
        target_project_id: o[0], target_issue_iid: o[1], link_type: "blocks" }));
    }
    return out;
  },

  async create(cfg, it) {
    const project = str(or(cfg.project, ""));
    if (!refKey(project + "#1")) throw new IntError("Set the project for new issues (group/project) in Settings > Integrations > GitLab > New issues");
    gitAllowed(cfg, project, "GitLab");
    const body: Record<string, unknown> = { title: or(it.title, "Untitled") };
    if (day(it.due)) body.due_date = day(it.due);
    const r = or(await call(cfg, "POST", `projects/${quote(project, "")}/issues`, body), {});
    const key = keyOf(cfg, r);
    if (!key) throw new IntError("GitLab did not return the new issue");
    return [key, or(get(r, "web_url"), "")];
  },
};
