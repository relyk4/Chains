// GitHub or GitHub Enterprise Server, REST v3 with a token. Scope: owner/repo, optionally milestone:Title.
// Milestones become releases; an issue with sub-issues becomes a feature over them. Keys are owner/repo#n.
import { get, isDict, or, str, strip, truthy, urlencode, W } from "../compat";
import {
  at, day, findProject, pd, gitAllowed, gitCat, gitEntry, gitKeyOk, INT_MAX, iter, num, og, pages, rec, refKey, refScope, step,
  type Provider, type Rec, type StepResult,
} from "./common";
import { http, IntError, type IntCfg } from "./http";

const call = (cfg: IntCfg, method: string, path: string, body?: unknown) =>
  http(cfg, method, String(cfg.base_url).replace(/\/+$/, "") + "/" + path,
    { Authorization: "Bearer " + str(or(cfg.token, "")), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, body);

/** Every page of a GitHub list, up to INT_PAGES pages or INT_MAX entries. */
const all = (cfg: IntCfg, path: string, what: string) =>
  pages(page => call(cfg, "GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`),
    `GitHub answered with something other than a list of ${what}`);

const REPO_RE = new RegExp(`^[${W}.\\-]+/[${W}.\\-]+(?=\\n?$)`, "u");

export const GitHub: Provider = {
  kind: "github", label: "GitHub",
  scope_hint: "owner/repo, optionally milestone:Title",
  // GitHub.com's API address is fixed; Enterprise Server is the admin's own, with the on-premises options.
  deployments: [["cloud", "GitHub.com"], ["server", "Enterprise Server"]],
  cloud_base: "https://api.github.com",
  cloud_hosts: ["api.github.com", "github.com"],
  fields: ["base_url", "project", "ca_file", "insecure", "allow", "allow_http"],
  hints: {
    cloud_say: "Fixed for GitHub.com. The server only calls it because it was started with --integrations.",
    cloud_token_label: "Token", cloud_token: "A GitHub.com personal access token with issues read (and write, to send changes).",
    base_url: "https://github.example.mil/api/v3", base_say: "Your Enterprise Server's REST API address, https://<host>/api/v3.",
    token_label: "Token", token: "A personal access token with issues read (and write, to send changes).",
    project: "owner/repo", allow_label: "Repositories plans may follow", allow: "acme/shop, acme",
    allow_say: "owner/repo entries, or an owner to allow all its repositories, separated by commas.",
  },

  key_ok: (cfg, key) => gitKeyOk(cfg, key),
  entry_ok: a => gitEntry(a, 2),
  owns: () => ["name", "status", "owner"],

  async test(cfg) {
    return `Connected as ${str(or(og(await call(cfg, "GET", "user"), "login"), "unknown user"))}`;
  },

  async pull(cfg, scope) {
    const [repo, ms] = refScope(scope, ["repository", "owner/repo"]);
    gitAllowed(cfg, repo, "GitHub");
    const q: [string, unknown][] = [["state", "all"], ["per_page", 100]];
    if (ms) {
      const allMs = await findProject("GitHub", "repository", repo, all(cfg, `repos/${repo}/milestones?state=all`, "milestones"));
      const hit = allMs.filter(m => isDict(m) && get(m, "title") === ms);
      if (!hit.length) throw new IntError(`No milestone called ${ms} in ${repo}`);
      q.push(["milestone", num(get(hit[0], "number"))]);
    }
    const issues = await findProject("GitHub", "repository", repo, pages(page => call(cfg, "GET", `repos/${repo}/issues?${urlencode([...q, ["page", page]])}`),
      "GitHub answered with something other than a list of issues", i => isDict(i) && !Object.hasOwn(i, "pull_request")));
    const recs = new Map<string, Rec>();
    for (const i of issues.slice(0, INT_MAX)) {
      const labels = iter(or(get(i, "labels"), [])).map(l => (isDict(l) ? get(l, "name", "") : str(l)));
      const key = `${repo}#${num(get(i, "number"))}`;
      recs.set(key, rec({
        key, url: or(get(i, "html_url"), ""), title: or(get(i, "title"), ""), type: "Issue",
        status: get(i, "state", ""), status_category: gitCat(get(i, "state"), labels),
        assignee: truthy(get(i, "assignee")) ? og(get(i, "assignee"), "login", "") : "",
        due: "", done: day(get(i, "closed_at")), labels,
        release: truthy(get(i, "milestone")) ? og(get(i, "milestone"), "title", "") : "",
      }));
    }
    // Sub-issues, only for issues that say they have some (one call each).
    for (const i of issues.slice(0, INT_MAX)) {
      if (Number(or(og(get(i, "sub_issues_summary"), "total"), 0)) > 0) {
        const key = `${repo}#${num(i.number)}`;
        recs.get(key)!.type = "Epic";
        for (const s of await all(cfg, `repos/${repo}/issues/${num(i.number)}/sub_issues`, "sub-issues")) {
          const sk = `${repo}#${isDict(s) ? str(get(s, "number")) : ""}`;
          if (recs.has(sk)) recs.get(sk)!.parent_key = key;
        }
      }
    }
    return { records: [...recs.values()] };
  },

  async push(cfg, ch) {
    const ref = refKey(ch.key);
    if (!ref) return [["key", false, `${str(ch.key)} is not a GitHub issue reference`]];
    const path = `repos/${ref[0]}/issues/${ref[1]}`;
    const out: StepResult[] = [];
    if (Object.hasOwn(ch, "status")) {
      await step(out, "GitHub", "status", async () => {
        if (!["todo", "doing", "done"].includes(ch.status as string)) throw new IntError("GitHub issues are only open or closed");
        await call(cfg, "PATCH", path, { state: ch.status === "done" ? "closed" : "open" });
      });
    }
    if (Object.hasOwn(ch, "assignee")) {
      const who = strip(str(or(ch.assignee, "")));
      await step(out, "GitHub", "assignee", () => call(cfg, "PATCH", path, { assignees: who ? [who] : [] }));
    }
    if (Object.hasOwn(ch, "due")) out.push(["due", false, "GitHub issues have no due date"]);
    if (Object.hasOwn(ch, "start")) out.push(["start", false, "GitHub issues have no start date"]);
    for (const other of iter(or(ch.blocks, []))) out.push([`blocks ${str(other)}`, false, "Blocks links aren't sent to GitHub"]);
    return out;
  },

  async create(cfg, it) {
    const project = str(or(cfg.project, ""));
    if (!REPO_RE.test(project) || project.split("/").includes("..")) {
      throw new IntError("Set the repository for new issues (owner/repo) in Settings > Integrations > GitHub > New issues");
    }
    gitAllowed(cfg, project, "GitHub");
    const r = or(await call(cfg, "POST", `repos/${project}/issues`, { title: or(it.title, "Untitled") }), {});
    if (!truthy(get(r, "number"))) throw new IntError("GitHub did not return the new issue's number");
    return [`${project}#${pd(at(r, "number"))}`, or(get(r, "html_url"), "")];
  },
};
