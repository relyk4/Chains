// Fake trackers on localhost (Bun.serve) for the integration tests, and the shared per-class setup (the old Base). Each
// fake records every request, so a test can check that nothing went out.
import { afterAll, beforeAll, beforeEach, expect } from "bun:test";
import { join } from "node:path";
import { dayNum, isoDay } from "../../shared/dates";
import { dumps, http, removeDir, startServer, stopServer, tempDir, today, TLS_DIR, type Json, type Server } from "./helpers";

export const TOKEN = "s3cret-token-never-echoed";
export const ADM = "adm-test-token-0123";
const CAT: Record<string, string> = { "To Do": "new", "In Progress": "indeterminate", "In Review": "indeterminate", "Done": "done", Blocked: "indeterminate" };

interface Req { method: string; path: string; headers: Headers; body: Json }

/** parse_qs reduced to the last value per name; blank values are dropped, as parse_qs drops them. */
function query(u: URL): Record<string, string> {
  const q: Record<string, string> = {};
  for (const [k, v] of u.searchParams) if (v !== "") q[k] = v;
  return q;
}

function reply(code: number, obj: Json): Response {
  const raw = obj === undefined ? "" : dumps(obj);
  return new Response(code === 204 ? null : raw, { status: code, headers: { "Content-Type": "application/json", "Content-Length": String(raw.length) } });
}

async function record(reqs: Req[], r: Request): Promise<[Req, URL]> {
  const u = new URL(r.url);
  const text = await r.text();
  const n = Number(r.headers.get("content-length") || 0);
  const body = n ? JSON.parse(text) : null;
  const req = { method: r.method, path: u.pathname + u.search, headers: r.headers, body };
  reqs.push(req);
  return [req, u];
}

interface Issue { summary: string; type: string; status: string; parent?: string; fix?: string; assignee?: string | null;
  due?: string | null; start?: string; blocks?: string[]; labels?: string[]; resolved?: string; sprints?: Json[]; sp?: number;
  /** The description (Data Center wiki markup) and Acceptance criteria, customfield_10042 (#360). */
  desc?: string; ac?: Json }

function jiraIssues(): Record<string, Issue> {
  return {
    "INI-1": { summary: "Customer self-service", type: "Initiative", status: "To Do" },
    "PLAT-10": { summary: "Account portal", type: "Epic", status: "In Progress", parent: "INI-1", fix: "R1", start: "2027-01-04", due: "2027-02-26" },
    "PLAT-11": { summary: "Login page", type: "Story", status: "Done", parent: "PLAT-10", assignee: "Priya Shah",
      due: "2027-01-15", start: "2027-01-05", blocks: ["PLAT-12"], labels: ["web"], sp: 2.4, resolved: "2027-01-14T10:00:00.000+0000",
      desc: "h2. Goal\n* Sign in with [SSO|https://sso.example.mil]", ac: "Given a user\nwhen they sign in",
      sprints: [{ id: 1, name: "Sprint 1", state: "closed" }, { id: 2, name: "Sprint 2", state: "active" }] },
    "PLAT-12": { summary: "Profile page", type: "Story", status: "In Progress", parent: "PLAT-10", assignee: "Sam Lee",
      sprints: ["com.atlassian.greenhopper.service.sprint.Sprint@1a[id=3,rapidViewId=1,state=FUTURE,name=Sprint 3, hardening,startDate=<null>]"] },
    "PLAT-13": { summary: "Audit log", type: "Task", status: "To Do" },
    // Outside the allow-list: the fake ignores JQL, so the server's own filter must drop it.
    "SECRET-1": { summary: "Not for this plan", type: "Task", status: "To Do" },
  };
}

interface SprintIssue { key: string; status: string; sp?: number; who?: { emailAddress?: string; displayName: string } }
export interface Agile { boards: Record<string, string>; sprints: Json[]; issues: Record<string, SprintIssue[]> }

/** Whole weeks from 2026-11-28 to today, rounded down. Board 7's sprints are written as of late November 2026 and
 * moved by this many weeks, so today always falls where it did then (#574): PLAT 1 and 2 have ended, PLAT 3 is next or
 * under way, and the weekdays stay the same. */
const WEEKS = Math.floor((dayNum(today())! - dayNum("2026-11-28")!) / 7);

/** A 2026 sprint date or timestamp of board 7, moved to today's weeks as its sprints are. */
export function sday(iso: string): string {
  return isoDay(dayNum(iso.slice(0, 10))! + 7 * WEEKS) + iso.slice(10);
}

/** Jira Software's boards (id -> project key), board 7's sprints and each sprint's issues (#201). */
export function jiraAgile(): Agile {
  const priya = { emailAddress: "priya@example.mil", displayName: "Priya Shah" }, sam = { displayName: "Sam Lee" };
  return {
    boards: { 7: "PLAT", 9: "SECRET" },
    sprints: [
      { id: 101, name: "PLAT 1", state: "closed", startDate: sday("2026-11-02T09:00:00.000Z"), endDate: sday("2026-11-13T17:00:00.000Z") },
      { id: 102, name: "PLAT 2", state: "active", startDate: sday("2026-11-16T09:00:00.000Z"), endDate: sday("2026-11-27T17:00:00.000Z") },
      { id: 103, name: "PLAT 3", state: "future", startDate: sday("2026-11-30T09:00:00.000Z"), endDate: sday("2026-12-11T17:00:00.000Z") },
      { id: 104, name: "PLAT 4", state: "future" }, // no dates yet: skipped
      // Back to back, Wednesday to Wednesday, as Jira makes them: they share a day (Dec 23 as written).
      { id: 105, name: "PLAT 5", state: "future", startDate: sday("2026-12-16T09:00:00.000Z"), endDate: sday("2026-12-23T09:00:00.000Z") },
      { id: 106, name: "PLAT 6", state: "future", startDate: sday("2026-12-23T09:00:00.000Z"), endDate: sday("2026-12-30T09:00:00.000Z") },
    ],
    issues: {
      101: [{ key: "PLAT-1", status: "Done", sp: 5, who: priya }, { key: "PLAT-2", status: "Done", sp: 3, who: priya },
        { key: "PLAT-3", status: "Done", sp: 2, who: sam }, { key: "PLAT-4", status: "In Progress", sp: 8, who: sam },
        { key: "PLAT-5", status: "Done", sp: 4, who: { emailAddress: "zoe@example.mil", displayName: "Zoe Park" } },
        { key: "SECRET-1", status: "Done", sp: 40, who: priya }],
      102: [{ key: "PLAT-6", status: "Done", sp: 1.5, who: sam }, { key: "PLAT-7", status: "Done", who: priya }],
    },
  };
}

/** A fake Jira: issues in memory, every request logged. */
class FakeJira {
  issues = jiraIssues();
  agile = jiraAgile();
  reqs: Req[] = [];
  made = 0;
  delay = 0;
  srv: Bun.Server<undefined>;
  url: string;

  constructor(tls = false) {
    this.srv = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      // signed by tests/tls/ca.pem, which the server under test trusts through SSL_CERT_FILE
      ...(tls ? { tls: { cert: Bun.file(join(TLS_DIR, "fake.pem")), key: Bun.file(join(TLS_DIR, "fake.key")) } } : {}),
      fetch: async (r) => {
        if (this.delay) await Bun.sleep(this.delay * 1000);
        const [req, u] = await record(this.reqs, r);
        const auth = r.headers.get("authorization") ?? "";
        if (auth !== "Basic " + btoa("pm@example.mil:" + TOKEN) && auth !== "Bearer " + TOKEN) {
          return reply(401, { errorMessages: ["You are not authenticated"] });
        }
        const [code, obj] = u.pathname.startsWith("/rest/agile/1.0/") ? this.agileRoute(u) : this.route(req.method, u, req.body);
        return reply(code, obj);
      },
    });
    this.url = `${tls ? "https" : "http"}://127.0.0.1:${this.srv.port}`;
  }

  close(): void {
    void this.srv.stop(true);
  }

  writes(): Req[] {
    return this.reqs.filter((r) => r.method !== "GET");
  }

  issue(k: string): Json {
    const i = this.issues[k]!;
    const f: Json = {
      summary: i.summary, issuetype: { name: i.type },
      status: { name: i.status, statusCategory: { key: CAT[i.status] } },
      assignee: i.assignee ? { displayName: i.assignee } : null,
      duedate: i.due ?? null, labels: i.labels ?? [],
      fixVersions: i.fix ? [{ name: i.fix }] : [],
      resolutiondate: i.resolved ?? null, customfield_10015: i.start ?? null, customfield_10020: i.sprints ?? null, customfield_10016: i.sp ?? null,
      description: i.desc ?? null, customfield_10042: i.ac ?? null,
      issuelinks: (i.blocks ?? []).map((b) => ({ type: { name: "Blocks", outward: "blocks" }, outwardIssue: { key: b } })),
    };
    if (i.parent) f.parent = { key: i.parent };
    return { key: k, fields: f };
  }

  /** GET board/N, board/N/sprint (two a page) and board/N/sprint/S/issue. */
  agileRoute(u: URL): [number, Json] {
    const q = query(u), p = u.pathname.split("/").slice(4), at = Number(q.startAt ?? 0);
    const proj = this.agile.boards[p[1]!];
    if (p[0] !== "board" || !proj) return [404, { errorMessages: ["Board does not exist"] }];
    if (p.length === 2) return [200, { id: Number(p[1]), name: proj + " board", location: { projectKey: proj } }];
    if (p.length === 3 && p[2] === "sprint") {
      const all = proj === "PLAT" ? this.agile.sprints : [];
      return [200, { startAt: at, maxResults: 2, isLast: at + 2 >= all.length, values: all.slice(at, at + 2) }];
    }
    if (p.length === 5 && p[2] === "sprint" && p[4] === "issue") {
      const field = q.fields!.split(",")[2]!;
      const all = (this.agile.issues[p[3]!] ?? []).map((i) => ({ key: i.key, fields: {
        status: { name: i.status, statusCategory: { key: CAT[i.status] } }, assignee: i.who ?? null, [field]: i.sp ?? null } }));
      return [200, { startAt: at, maxResults: 2, total: all.length, issues: all.slice(at, at + 2) }];
    }
    return [404, { errorMessages: ["No route " + u.pathname] }];
  }

  route(method: string, u: URL, body: Json): [number, Json] {
    const q = query(u);
    const all = u.pathname.split("/").slice(3); // after /rest/api
    const ver = all[0]!, p = all.slice(1);
    const is = (...want: string[]) => p.length === want.length && want.every((w, n) => p[n] === w);
    const keys = Object.keys(this.issues).sort();
    if (is("myself")) return [200, { displayName: "Fake Admin" }];
    if (is("field")) {
      return [200, [{ id: "summary", name: "Summary", schema: { type: "string" } },
        { id: "customfield_10042", name: "Acceptance criteria", schema: { type: "string", custom: "com.atlassian.jira.plugin.system.customfieldtypes:textarea" } }]];
    }
    if (is("search") && ver === "2") {
      const at = Number(q.startAt ?? 0);
      return [200, { startAt: at, maxResults: 2, total: keys.length, issues: keys.slice(at, at + 2).map((k) => this.issue(k)) }];
    }
    if (is("search", "jql") && ver === "3") {
      const at = Number(q.nextPageToken ?? 0);
      const nxt = at + 2;
      return [200, { issues: keys.slice(at, nxt).map((k) => this.issue(k)), isLast: nxt >= keys.length,
        ...(nxt < keys.length ? { nextPageToken: String(nxt) } : {}) }];
    }
    if (is("user", "search")) {
      const who = q.query || q.username || "";
      return [200, [{ accountId: "acc-" + who, name: who.toLowerCase().replaceAll(" ", ""), displayName: who }]];
    }
    if (p[0] === "issue" && p.length >= 2) {
      const k = p[1]!;
      const i = this.issues[k];
      if (!i) return [404, { errorMessages: ["Issue does not exist"] }];
      const sub = p.slice(2).join("/");
      if (p.length === 2 && method === "GET") return [200, this.issue(k)];
      if (sub === "transitions" && p.length === 3 && method === "GET") {
        return [200, { transitions: Object.keys(CAT).map((s, n) => ({ id: String(n + 11), name: s, to: { name: s, statusCategory: { key: CAT[s] } } })) }];
      }
      if (sub === "transitions" && p.length === 3 && method === "POST") {
        i.status = Object.keys(CAT)[Number(body.transition.id) - 11]!;
        return [204, undefined];
      }
      if (sub === "assignee" && p.length === 3 && method === "PUT") {
        const v = body.accountId || body.name;
        i.assignee = v && v.startsWith("acc-") ? v.slice(4) : v;
        return [204, undefined];
      }
      if (p.length === 2 && method === "PUT") {
        if ("duedate" in body.fields) i.due = body.fields.duedate;
        if ("customfield_10015" in body.fields) i.start = body.fields.customfield_10015;
        if ("customfield_10042" in body.fields) i.ac = body.fields.customfield_10042;
        return [204, undefined];
      }
    }
    if (is("issueLink") && method === "POST") {
      (this.issues[body.inwardIssue.key]!.blocks ??= []).push(body.outwardIssue.key);
      return [201, undefined];
    }
    if (is("issue") && method === "POST") {
      this.made += 1;
      const k = `PLAT-${100 + this.made}`;
      this.issues[k] = { summary: body.fields.summary, type: "Task", status: "To Do", due: body.fields.duedate ?? null };
      return [201, { key: k }];
    }
    return [404, { errorMessages: ["No route " + u.pathname] }];
  }
}

export function linkedPlan(scope = "project = PLAT"): Json {
  return { title: "Synced", releases: [], sync: { int: "jira", scope }, items: [
    { id: "o1", type: "obj", parent: null, name: "Obj", deps: [] },
    { id: "f1", type: "feat", parent: "o1", name: "Feat", deps: [] },
    { id: "t1", type: "task", parent: "f1", name: "Login page", key: "PLAT-11", status: "doing", owner: "Ana", due: "2027-02-01", deps: [] },
    { id: "t2", type: "task", parent: "f1", name: "Profile page", key: "PLAT-12", status: "todo", deps: [{ id: "t3", type: "FS" }] },
    { id: "t3", type: "task", parent: "f1", name: "Audit log", key: "PLAT-13", status: "todo", deps: [] },
    { id: "t4", type: "task", parent: "f1", name: "New work", key: "", status: "todo", due: "2027-03-03", deps: [] },
  ] };
}

export const ARGS = ["--integrations", "--integrations-admin-token", ADM, "--integrations-sync-gap", "0"];

/** What a test class shares: the server, its data folder, a fake Jira, and the request helpers. */
export class Base {
  fake!: FakeJira;
  tmp!: string;
  srv!: Server;
  /** Headers every call sends, like a sign-in proxy's. */
  headers: Record<string, string> = {};

  get port(): number {
    return this.srv.port;
  }

  /** Register the class's hooks: one fake and one server for all its tests, fake state reset before each. */
  constructor(opts: { args?: string[]; env?: () => Record<string, string>; tls?: boolean; headers?: Record<string, string> } = {}) {
    this.headers = opts.headers ?? {};
    beforeAll(async () => {
      this.fake = new FakeJira(opts.tls);
      this.tmp = tempDir("planner-int-");
      this.srv = await startServer(this.tmp, opts.args ?? ARGS, opts.env?.());
    });
    afterAll(async () => {
      await stopServer(this.srv);
      this.fake.close();
      removeDir(this.tmp);
    });
    beforeEach(() => {
      this.fake.issues = jiraIssues();
      this.fake.agile = jiraAgile();
      this.fake.reqs.length = 0;
    });
  }

  async call(method: string, path: string, body?: Json, headers: Record<string, string> = {}): Promise<[number, Json, string]> {
    const r = await http(this.port, method, path, {
      body: body !== undefined ? dumps(body) : null, timeout: 20_000,
      headers: { "Content-Type": "application/json", "X-User": "Tester", "X-Admin-Token": ADM, ...this.headers, ...headers },
    });
    return [r.status, r.body, new TextDecoder().decode(r.raw)];
  }

  async setupJira(kw: Json = {}): Promise<Json> {
    // Data Center by default: the fake speaks plain http, which only an on-premises deployment may use.
    const body = { enabled: true, deployment: "server", base_url: this.fake.url, token: TOKEN, start_field: "customfield_10015", sprint_field: "customfield_10020", sp_field: "customfield_10016",
      allow: "PLAT, INI", allow_http: true, ...kw };
    const [code, j] = await this.call("PUT", "/api/integrations/jira", body);
    expect([code, j]).toEqual([200, j]);
    return j;
  }

  async newPlan(data?: Json): Promise<string> {
    const [code, p] = await this.call("POST", "/api/plans", { name: "Synced", data: data ?? linkedPlan() });
    expect(code).toBe(201);
    return p.id;
  }
}

interface GhIssue { number: number; title: string; state: string; labels: Json[]; milestone?: Json; sub_issues_summary?: Json;
  assignee?: Json; closed_at?: string; pull_request?: Json }

/** Fake GitHub (/repos/…, /user) and GitLab (/api/v4/…) on one port; every request logged. */
export class FakeGit {
  reqs: Req[] = [];
  milestones: Json[] = [];
  subs = new Map<number, number[]>();
  badUsers = false; // GitLab's user search answers without ids
  /** Group 55's epic 2 (REST), with its Start and Due (#557). */
  glEpic: Json = {};
  epicsGone = 0; // 404 or 410: the REST epics API is gone, epics only as work items through GraphQL (#540)
  gh = new Map<number, GhIssue>();
  gl = new Map<number, Json>();
  glLinks = new Map<number, Json[]>();
  /** Group acme's iterations (#539) and the closed issues in each; free: answer 403, like GitLab Free. */
  glIters: Json[] = [];
  glIterIssues = new Map<number, Json[]>();
  glFree = false;
  /** The token can't see group acme (404), or lacks read_api (403 insufficient_scope on everything). */
  glNoGroup = false;
  glNoScope = false;
  glMany = 0; // this many more merge requests close issue 7
  srv: Bun.Server<undefined>;
  url: string;

  constructor() {
    this.reset();
    this.srv = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      fetch: async (r) => {
        const [req] = await record(this.reqs, r);
        // A self-managed GitLab may live under a sub-path such as https://host/gitlab.
        const path = req.path.startsWith("/gitlab/") ? req.path.slice("/gitlab".length) : req.path;
        const gl = path.startsWith("/api/v4/") || path === "/api/graphql";
        const ok = gl ? r.headers.get("private-token") === TOKEN : r.headers.get("authorization") === "Bearer " + TOKEN;
        const u = new URL(path, "http://fake");
        const [code, obj] = ok ? (gl ? this.gitlab(req.method, u, req.body) : this.github(req.method, u, req.body)) : [401, { message: "Bad credentials" }];
        return reply(code, obj);
      },
    });
    this.url = `http://127.0.0.1:${this.srv.port}`;
  }

  reset(): void {
    const ms = { number: 3, title: "v1.0" };
    this.milestones = [ms, { number: 9, title: "v2" }];
    this.subs = new Map([[1, [2, 3]]]);
    this.badUsers = false;
    this.epicsGone = 0;
    this.glMany = 0;
    this.glEpic = { iid: 2, title: "Discovery", state: "opened", web_url: "https://gl.example/groups/acme/-/epics/2", start_date: "2027-03-02", due_date: "2027-04-20" };
    this.gh = new Map<number, GhIssue>([
      [1, { number: 1, title: "Checkout epic", state: "open", labels: [], milestone: ms, sub_issues_summary: { total: 2 } }],
      [2, { number: 2, title: "Cart page", state: "open", labels: [{ name: "in progress" }], assignee: { login: "kim" }, milestone: ms }],
      [3, { number: 3, title: "Pay button", state: "closed", labels: [], closed_at: "2027-02-02T00:00:00Z", milestone: ms }],
      [4, { number: 4, title: "A pull request", state: "open", labels: [], pull_request: {} }],
      [5, { number: 5, title: "Other milestone", state: "open", labels: [], milestone: { number: 9, title: "v2" } }],
    ]);
    const web = (n: number) => `https://gl.example/acme/shop/-/issues/${n}`;
    this.gl = new Map<number, Json>([
      [7, { iid: 7, title: "Search", state: "opened", labels: ["Doing", "needs, review"], weight: 3, assignees: [{ name: "Lee Park" }], due_date: "2027-03-01",
        milestone: { title: "M1" }, iteration: { id: 501, title: null, start_date: "2026-11-02", due_date: "2026-11-13" }, epic: { iid: 2, group_id: 55, title: "Discovery" }, web_url: web(7), issue_type: "issue" }],
      [8, { iid: 8, title: "Filters", state: "closed", labels: [], closed_at: "2027-03-05T00:00:00Z", web_url: web(8), issue_type: "issue",
        epic: { iid: 2, group_id: 55, title: "Discovery" } }],
    ]);
    this.glLinks = new Map([[7, [{ iid: 8, link_type: "blocks", web_url: web(8) }]]]);
    this.glFree = false;
    this.glNoGroup = false;
    this.glNoScope = false;
    this.glIters = [
      { id: 501, iid: 1, title: null, state: 3, start_date: "2026-11-02", due_date: "2026-11-13", iteration_cadence_id: 4 },
      { id: 502, iid: 2, title: "Iteration 2", state: 2, start_date: "2026-11-16", due_date: "2026-11-27", iteration_cadence_id: 4 },
      { id: 503, iid: 3, title: "Iteration 3", state: 1, start_date: "2026-11-30", due_date: "2026-12-11", iteration_cadence_id: 4 },
      { id: 601, iid: 1, title: "Other cadence", state: 1, start_date: "2026-11-30", due_date: "2026-12-04", iteration_cadence_id: 5 },
    ];
    const who = (username: string, name: string) => [{ username, name }];
    this.glIterIssues = new Map([
      [501, [{ iid: 7, weight: 5, assignees: who("kim", "Kim Diaz"), web_url: web(7) }, { iid: 8, weight: 3, assignees: who("x", "Lee Park"), web_url: web(8) },
        { iid: 9, weight: 2, assignees: who("zoe", "Zoe Park"), web_url: web(9) }, { iid: 3, weight: 8, assignees: who("kim", "Kim Diaz"), web_url: "https://gl.example/other/x/-/issues/3" }]],
      [502, [{ iid: 10, weight: 1, assignees: who("kim", "Kim Diaz"), web_url: web(10) }, { iid: 11, weight: null, assignees: who("kim", "Kim Diaz"), web_url: web(11) }]],
    ]);
  }

  close(): void {
    void this.srv.stop(true);
  }

  writes(): Req[] {
    return this.reqs.filter((r) => r.method !== "GET");
  }

  github(method: string, u: URL, body: Json): [number, Json] {
    const q = query(u);
    let p = u.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (p.length === 1 && p[0] === "user") return [200, { login: "octo-admin" }];
    if (p.slice(0, 3).join("/") !== "repos/acme/shop" || p.length < 3) return [404, { message: "Not Found" }];
    p = p.slice(3);
    const url = (n: number) => `https://gh.example/acme/shop/issues/${n}`;
    // Lists come 100 a page (per_page), like GitHub's.
    const per = Number(q.per_page ?? 30);
    const pg = Number(q.page ?? 1);
    const page = <T>(out: T[]) => out.slice((pg - 1) * per, pg * per);
    const keys = [...this.gh.keys()].sort((a, b) => a - b);
    if (p.length === 1 && p[0] === "milestones") return [200, page(this.milestones)];
    if (p.length === 1 && p[0] === "issues" && method === "GET") {
      const out = keys.filter((k) => !("milestone" in q) || (this.gh.get(k)!.milestone ?? {}).number === Number(q.milestone))
        .map((k) => ({ ...this.gh.get(k)!, html_url: url(k) }));
      return [200, page(out)];
    }
    if (p.length === 1 && p[0] === "issues" && method === "POST") {
      const n = Math.max(...keys) + 1;
      this.gh.set(n, { number: n, title: body.title, state: "open", labels: [] });
      return [201, { number: n, html_url: url(n) }];
    }
    if (p.length === 3 && p[2] === "sub_issues") return [200, page((this.subs.get(Number(p[1])) ?? []).map((k) => this.gh.get(k)))];
    if (p.length === 2 && method === "PATCH") {
      const i = this.gh.get(Number(p[1]))!;
      if ("state" in body) i.state = body.state;
      if ("assignees" in body) i.assignee = body.assignees.length ? { login: body.assignees[0] } : null;
      return [200, i];
    }
    return [404, { message: "Not Found" }];
  }

  gitlab(method: string, u: URL, body: Json): [number, Json] {
    if (u.pathname === "/api/graphql") {
      const v = body?.variables ?? {}, hit = method === "POST" && v.path === "acme" && v.iid === "2";
      return [200, { data: { group: { workItems: { nodes: hit ? [{ title: "Discovery (work item)", state: "CLOSED",
        webUrl: "https://gl.example/groups/acme/-/work_items/2", widgets: [{}, { dueDate: "2027-04-30" }] }] : [] } } } }];
    }
    const q = query(u);
    const path = u.pathname.slice("/api/v4/".length);
    if (path === "user") return [200, { name: "GL Admin", username: "gladmin" }];
    if (path === "groups/55/epics/2" && this.epicsGone) return [this.epicsGone, { message: "404 Not Found" }];
    if (this.glNoScope && path.startsWith("groups/acme")) return [403, { error: "insufficient_scope", error_description: "The request requires higher privileges than provided by the access token." }];
    if (path === "groups/acme") return this.glNoGroup ? [404, { message: "404 Group Not Found" }] : [200, { id: 77, full_path: "acme" }];
    if (path === "groups/acme/iterations" && this.glNoGroup) return [404, { message: "404 Group Not Found" }];
    if (path === "groups/acme/iterations") return this.glFree ? [403, { message: "403 Forbidden" }] : [200, (q.page ?? "1") === "1" ? this.glIters : []];
    if (path === "groups/acme/issues") {
      return [200, (q.page ?? "1") === "1" && q.state === "closed" ? this.glIterIssues.get(Number(q.iteration_id)) ?? [] : []];
    }
    if (path === "groups/55/epics/2") return [200, this.glEpic];
    if (path === "groups/acme/epics/2" && method === "PUT") {
      for (const f of ["start_date", "due_date"]) if (`${f}_fixed` in body) this.glEpic[f] = body[`${f}_is_fixed`] ? body[`${f}_fixed`] : null;
      return [200, this.glEpic];
    }
    if (path === "users") {
      if (this.badUsers) return [200, [{ name: "Ana Ruiz", username: "ana" }]];
      return [200, (q.search ?? "").toLowerCase().includes("ana") ? [{ id: 31, name: "Ana Ruiz", username: "ana" }] : []];
    }
    const pre = "projects/acme%2Fshop/issues";
    if (!u.pathname.startsWith("/api/v4/" + pre)) return [404, { message: "404 Project Not Found" }];
    const rest = path !== pre ? path.slice(pre.length).replace(/^\/+|\/+$/g, "").split("/") : [];
    if (!rest.length && method === "GET") {
      const out = [...this.gl.values()].filter((i) => !("milestone" in q) || (i.milestone ?? {}).title === q.milestone);
      return [200, (q.page ?? "1") === "1" ? out : []];
    }
    if (!rest.length && method === "POST") {
      const n = Math.max(...this.gl.keys()) + 1;
      this.gl.set(n, { iid: n, title: body.title, state: "opened", due_date: body.due_date ?? null,
        web_url: `https://gl.example/acme/shop/-/issues/${n}`, labels: [] });
      return [201, this.gl.get(n)];
    }
    const n = Number(rest[0]);
    if (rest.length === 2 && rest[1] === "links" && method === "GET") return [200, this.glLinks.get(n) ?? []];
    // Merge requests (#542): one in both lists, and one on another host the server must drop.
    if (rest.length === 2 && method === "GET" && (rest[1] === "related_merge_requests" || rest[1] === "closed_by")) {
      const mr = (iid: number, state: string, host = this.url) => ({ iid, title: `MR ${iid}`, state, references: { full: `acme/shop!${iid}` },
        web_url: `${host}/acme/shop/-/merge_requests/${iid}`, merged_at: state === "merged" ? "2027-03-04T10:00:00Z" : null });
      if (n !== 7) return [200, []];
      return [200, rest[1] === "closed_by" ? [mr(12, "merged"), ...Array.from({ length: this.glMany }, (_, k) => mr(100 + k, "opened"))].slice((Number(q.page ?? 1) - 1) * 100, Number(q.page ?? 1) * 100) : [mr(11, "opened"), mr(12, "merged"), mr(13, "opened", "https://evil.example")]];
    }
    if (rest.length === 2 && rest[1] === "links" && method === "POST") {
      if (!this.glLinks.has(n)) this.glLinks.set(n, []);
      this.glLinks.get(n)!.push({ iid: Number(body.target_issue_iid), link_type: body.link_type,
        web_url: `https://gl.example/${body.target_project_id}/-/issues/${body.target_issue_iid}` });
      return [201, {}];
    }
    if (rest.length === 1 && method === "PUT") {
      const i = this.gl.get(n);
      if ("state_event" in body) i.state = body.state_event === "close" ? "closed" : "opened";
      if ("assignee_ids" in body) i.assignee_ids = body.assignee_ids;
      if ("due_date" in body) i.due_date = body.due_date;
      return [200, i];
    }
    return [404, { message: "404 Not Found" }];
  }
}
