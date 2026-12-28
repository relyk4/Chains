// Jira Cloud (email + API token, REST v3) or Data Center / Server (personal access token as a bearer token, v2).
//
// Scope: a JQL query. REST v2 search pages with startAt; v3 uses /search/jql with nextPageToken.
// Field mapping matches the Jira CSV import (web/src, IFIELDS).
import { get, isDict, lower, or, quote, str, strip, truthy, urlencode, W, WS, type Dict, type JsonVal } from "../compat";
import { allow, at, day, INT_MAX, INT_PAGES, iter, needAllow, og, rec, spOf, step, type Provider, type Rec, type StepResult } from "./common";
import { http, IntError, type IntCfg } from "./http";
import { fieldMapOf, JIRA_ID_RE, type FieldMapRow, type FieldType } from "./fieldmap";
import { jiraText } from "../../shared/jiratext";

const CAT: Record<string, string> = { new: "todo", indeterminate: "doing", done: "done" };
// Plan status to Jira status category, for pushes. Blocked has no category, so it is never pushed.
const PUSH_CAT: Record<string, string> = { todo: "new", doing: "indeterminate", done: "done" };
// `(?=\n?$)` is a `$` that also matches before one trailing newline.
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\p{Nd}+(?=\n?$)/u;
const PROJECT_RE = /^[A-Z][A-Z0-9_]{0,49}(?=\n?$)/;
const ORDER_RE = new RegExp(`[${WS}]*\\border[${WS}]+by[${WS}]+[${W}${WS},.\\-"']+$`, "iu");

/** dict.get on a lookup table with a key from a reply. */
const own = (t: Record<string, string>, k: unknown) => (typeof k === "string" && Object.hasOwn(t, k) ? t[k] : undefined);
const base = (cfg: IntCfg) => String(cfg.base_url).replace(/\/+$/, "");

function auth(cfg: IntCfg): Record<string, string> {
  const tok = str(or(cfg.token, ""));
  if (truthy(cfg.email)) return { Authorization: "Basic " + Buffer.from(`${str(cfg.email)}:${tok}`, "utf8").toString("base64") };
  return { Authorization: "Bearer " + tok };
}

const call = (cfg: IntCfg, method: string, path: string, body?: unknown, ver?: string) =>
  http(cfg, method, `${base(cfg)}/rest/api/${str(ver || or(cfg.api_version, "2"))}/${path}`, auth(cfg), body);

/** A read from Jira Software's agile API (boards and sprints, #201), on the same site and token as everything else. */
export const agile = (cfg: IntCfg, path: string) => http(cfg, "GET", `${base(cfg)}/rest/agile/1.0/${path}`, auth(cfg));

/** The editor's JQL inside the admin's project allow-list: project in (…) AND (<jql>) ORDER BY … */
export function jql(cfg: Dict, scope: string): [string, Set<string>] {
  needAllow(cfg, "Jira");
  const keys = allow(cfg).map(a => a.toUpperCase());
  if (!keys.every(k => PROJECT_RE.test(k))) throw new IntError("Allowed Jira projects must be project keys, like PLAT");
  let s = strip(scope);
  const m = ORDER_RE.exec(s);
  const order = m ? strip(m[0]) : "";
  s = m ? strip(s.slice(0, m.index)) : s;
  // Parentheses must balance outside quotes, or "x) OR (project = OTHER" would step out of the allow-list.
  let depth = 0, quoteCh: string | null = null, escNext = false;
  for (const ch of s) {
    if (escNext) escNext = false;
    else if (ch === "\\") escNext = true;
    else if (quoteCh) quoteCh = ch === quoteCh ? null : quoteCh;
    else if (ch === '"' || ch === "'") quoteCh = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth < 0) break;
    }
  }
  if (depth || quoteCh) throw new IntError("The JQL has unbalanced brackets or quotes");
  const q = `project in (${keys.join(", ")})` + (s ? ` AND (${s})` : "");
  return [strip(q + " " + order), new Set(keys)];
}

const nameOf = (v: unknown): JsonVal => (isDict(v) ? get(v, "name", "") : "");
/** One value of an old Data Center sprint string, "com.atlassian.greenhopper…Sprint@1a[id=1,state=ACTIVE,name=S 1,…]". */
// name= runs to the next ",key=" or the closing "]", so a name with commas survives.
const sprintPart = (s: string, k: string) => new RegExp(`[[,]${k}=(.*?)(?=,[a-zA-Z]+=|\\]$)`).exec(s)?.[1] ?? "";

/** The sprint an issue is in now (#336), from the sprint field's list: the active one, else the last. Cloud and newer
 * Data Center send objects, older Data Center strings. */
function sprintOf(v: unknown): { sprint: string; sprint_id?: string } {
  const ss = iter(v ?? []).map(s => isDict(s) ? { id: str(get(s, "id", "")), name: str(get(s, "name", "")), state: lower(get(s, "state", "")) }
    : typeof s === "string" ? { id: sprintPart(s, "id"), name: sprintPart(s, "name"), state: lower(sprintPart(s, "state")) } : null)
    .filter(s => !!s?.name);
  const s = ss.find(x => x!.state === "active") ?? ss[ss.length - 1];
  return s ? { sprint: s.name, ...(s.id ? { sprint_id: s.id } : {}) } : { sprint: "" };
}

/** A mapped field's value from an issue, as the plan field's type wants it; undefined when empty or unusable. */
function cfVal(v: unknown, type: FieldType, wiki: boolean): string | number | undefined {
  if (type === "number") {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  }
  const t = type === "date" ? day(v) : jiraText(v, wiki && type === "text");
  return t || undefined;
}

interface JField { id: string; adf: boolean }
/** The mapped fields' Jira ids, by plan field name. A mapping by name looks the field up in Jira's field list, fetched
 * only when a name or (for a push to Cloud) a text field's kind is needed. adf: Cloud wants rich text there. A name Jira
 * doesn't know is left out and said in `missing`, so one stale mapping never stops a pull. */
async function jiraFields(cfg: IntCfg, maps: FieldMapRow[], push: boolean, missing: string[] = []): Promise<Map<string, JField>> {
  const cloud = str(or(cfg.api_version, "2")) === "3";
  const need = maps.some(m => !JIRA_ID_RE.test(m.jira)) || push && cloud && maps.some(m => m.type === "text");
  const all = need ? iter(or(await call(cfg, "GET", "field"), [])).filter(isDict) : [];
  const out = new Map<string, JField>();
  for (const m of maps) {
    const byId = JIRA_ID_RE.test(m.jira), want = m.jira.toLowerCase();
    const f = all.find(x => byId ? get(x, "id") === m.jira : str(or(get(x, "name"), "")).toLowerCase() === want);
    if (!byId && !f) { missing.push(`No Jira field is named "${m.jira}", so ${m.name} was not synced. Check Custom fields in Settings > Integrations > Jira.`); continue }
    const sc = og(f, "schema", {}), custom = str(or(get(isDict(sc) ? sc : {}, "custom"), ""));
    out.set(m.name, { id: byId ? m.jira : str(at(f, "id")), adf: cloud && (custom.endsWith(":textarea") || ["description", "environment"].includes(m.jira)) });
  }
  return out;
}

/** A plan value as Jira wants it in a field; null clears it. */
function toJira(m: FieldMapRow, f: JField, v: unknown): JsonVal {
  if (v === null || v === undefined || v === "") return null;
  if (m.type === "number") {
    const n = Number(v);
    if (typeof v === "boolean" || !Number.isFinite(n)) throw new IntError(`${m.name} must be a number`);
    return n;
  }
  const t = str(v);
  if (m.type === "date") { if (!day(t)) throw new IntError(`${m.name} must be a date`); return day(t) }
  if (m.type === "select") return { value: t };
  if (!f.adf) return t;
  return { type: "doc", version: 1, content: t.split(/\n{2,}/).map(p => ({ type: "paragraph",
    content: p.split("\n").flatMap((l, i) => [...(i ? [{ type: "hardBreak" }] : []), ...(l ? [{ type: "text", text: l }] : [])]) })) };
}

/** The story points field (#201, #538): the admin's id, else Jira Cloud's "Story point estimate"; null for a malformed id. */
export function spField(cfg: IntCfg): string | null {
  const f = typeof cfg.sp_field === "string" && cfg.sp_field.trim() ? cfg.sp_field.trim() : "customfield_10016";
  return /^[A-Za-z0-9_]{1,60}$/.test(f) ? f : null;
}

/** The story points field a pull fills tasks from (#538): only one the admin set, never the sprint sync's default, so
 * plans whose admin never chose a field keep their typed story points (and Data Center isn't read at a Cloud id). */
const pullSp = (cfg: IntCfg) => (truthy(cfg.sp_field) ? spField(cfg) : null);

function norm(cfg: IntCfg, baseUrl: string, i: Dict, maps: [FieldMapRow, string][]): Rec {
  const f = or(get(i, "fields"), {});
  const st = or(get(f, "status"), {});
  const epic = truthy(cfg.epic_field) ? get(f, str(cfg.epic_field)) : null;
  const blocks: JsonVal[] = [];
  for (const l of iter(or(get(f, "issuelinks"), []))) {
    if (isDict(l) && (lower(nameOf(get(l, "type"))) === "blocks" || lower(og(get(l, "type"), "outward", "")) === "blocks")
      && isDict(get(l, "outwardIssue")) && truthy(get(l.outwardIssue, "key"))) blocks.push(at(l.outwardIssue, "key"));
  }
  const vers = iter(or(get(f, "fixVersions"), [])).filter(v => truthy(nameOf(v))).map(nameOf);
  return rec({
    key: i.key, url: `${baseUrl}/browse/${str(i.key)}`, title: or(get(f, "summary"), ""),
    type: nameOf(get(f, "issuetype")), status: get(st, "name", ""),
    status_category: own(CAT, og(get(st, "statusCategory"), "key")) ?? "todo",
    assignee: truthy(get(f, "assignee")) ? og(get(f, "assignee"), "displayName", "") : "",
    due: day(get(f, "duedate")), start: truthy(cfg.start_field) ? day(get(f, str(cfg.start_field))) : "",
    done: day(get(f, "resolutiondate")),
    parent_key: or(og(get(f, "parent"), "key", ""), typeof epic === "string" ? epic : ""),
    blocks, labels: iter(or(get(f, "labels"), [])).map(x => str(x)), release: vers.length ? vers[0] : "",
    ...(truthy(cfg.sprint_field) ? sprintOf(get(f, str(cfg.sprint_field))) : {}),
    notes: jiraText(get(f, "description"), str(or(cfg.api_version, "2")) !== "3"),
    sp: pullSp(cfg) ? spOf(get(f, pullSp(cfg)!)) : null,
    custom: Object.fromEntries(maps.map(([m, id]) => [m.name, cfVal(get(f, id), m.type, str(or(cfg.api_version, "2")) !== "3")]).filter(([, v]) => v !== undefined)),
  });
}

/** Jira user to assign: Cloud wants an accountId, Data Center a user name. Exact display name wins. */
async function user(cfg: IntCfg, who: string): Promise<Dict> {
  const cloud = truthy(cfg.email);
  const found = iter(or(await call(cfg, "GET", "user/search?" + urlencode([[cloud ? "query" : "username", who]]), undefined,
    cloud ? "3" : "2"), []));
  const exact = found.filter(u => str(get(u, "displayName", "")).toLowerCase() === who.toLowerCase());
  const pick = exact.length ? exact : found.length === 1 ? found : [];
  if (!pick.length) throw new IntError(`No single Jira user matches "${who}"`);
  return cloud ? { accountId: at(pick[0], "accountId") } : { name: at(pick[0], "name") };
}

export const Jira: Provider = {
  kind: "jira", label: "Jira",
  scope_hint: "JQL, e.g. project = PLAT ORDER BY rank",
  // Deployment tabs ("cloud" first); cloud_base null means the admin types the cloud site's own address.
  deployments: [["cloud", "Cloud"], ["server", "Data Center/Server"]],
  cloud_base: null,
  cloud_hosts: ["atlassian.net"],
  fields: ["deployment", "base_url", "email", "start_field", "epic_field", "sp_field", "sprint_field", "project", "issue_type", "ca_file",
    "insecure", "allow", "allow_http", "field_map"],
  hints: {
    cloud_url: "https://your-site.atlassian.net", cloud_say: "Your Jira Cloud site's https:// address.",
    cloud_token_label: "API token", cloud_token: "An Atlassian API token made by the account with that email.",
    base_url: "https://jira.example.mil", base_say: "Your Jira's own https:// address.",
    token_label: "Personal access token", token: "A Data Center or Server personal access token.",
    project: "PLAT", allow_label: "Projects plans may follow", allow: "PLAT, OPS",
    allow_say: "Project keys, separated by commas.",
  },

  effective(c) {
    c.api_version = c.deployment === "cloud" ? "3" : "2";
    if (c.deployment === "server") c.email = "";
  },

  entry_ok: a => PROJECT_RE.test(a.toUpperCase()),
  /** The key is a Jira issue in a project the admin allows now. */
  key_ok(cfg, key) {
    return KEY_RE.test(key || "") && new Set(allow(cfg).map(a => a.toUpperCase())).has(key.slice(0, key.lastIndexOf("-")).toUpperCase());
  },

  /** Plan fields Jira is the source of truth for: a sync overwrites them, even with a blank. */
  owns(cfg) {
    return ["name", "status", "owner", "due", "labels", ...(pullSp(cfg) ? ["sp"] : []), ...(truthy(cfg.start_field) ? ["startBy"] : []), ...(truthy(cfg.sprint_field) ? ["sprint"] : [])];
  },

  async test(cfg) {
    const me = or(await call(cfg, "GET", "myself"), {});
    return `Connected as ${str(or(get(me, "displayName"), or(get(me, "name"), or(get(me, "emailAddress"), "unknown user"))))}`;
  },

  async pull(cfg, scope) {
    const [q0, keys] = jql(cfg, scope);
    const maps = fieldMapOf(cfg), warnings: string[] = [], ids = await jiraFields(cfg, maps, false, warnings);
    const mapped = maps.flatMap(m => { const f = ids.get(m.name); return f ? [[m, f.id] as [FieldMapRow, string]] : [] });
    const fields = [...new Set(["summary", "description", "issuetype", "status", "assignee", "duedate", "parent", "issuelinks", "labels",
      "fixVersions", "resolutiondate", ...(pullSp(cfg) ? [pullSp(cfg)!] : []), ...["start_field", "epic_field", "sprint_field"].filter(f => truthy(cfg[f])).map(f => str(cfg[f])),
      ...mapped.map(([, id]) => id)])];
    const issues: JsonVal[] = [];
    const ver = str(or(cfg.api_version, "2"));
    const q: [string, unknown][] = [["jql", q0], ["fields", fields.join(",")], ["maxResults", 100]];
    for (let p = 0; p < INT_PAGES; p++) {
      if (issues.length >= INT_MAX) break;
      const page = ver === "3"
        ? or(await call(cfg, "GET", "search/jql?" + urlencode(q)), {})
        : or(await call(cfg, "GET", "search?" + urlencode([...q, ["startAt", issues.length]])), {});
      if (!isDict(page)) throw new IntError("Jira answered the search with something other than a result page");
      const got: JsonVal[] = Array.isArray(get(page, "issues")) ? (page.issues as JsonVal[]) : [];
      issues.push(...got);
      if (ver === "3") {
        if (truthy(get(page, "isLast", true)) || !truthy(get(page, "nextPageToken")) || !got.length) break;
        const tok = str(page.nextPageToken);
        const i = q.findIndex(([k]) => k === "nextPageToken");
        if (i >= 0) q[i] = ["nextPageToken", tok];
        else q.push(["nextPageToken", tok]);
      } else {
        const total = get(page, "total");
        if (!got.length || issues.length >= (Number.isInteger(total) || typeof total === "boolean" ? Number(total) : 0)) break;
      }
    }
    const b = base(cfg);
    // Only issues from allowed projects, whatever the search returned.
    const records = issues.slice(0, INT_MAX)
      .filter(i => isDict(i) && typeof get(i, "key") === "string" && keys.has((i.key as string).split("-")[0]!.toUpperCase()))
      .map(i => norm(cfg, b, i, mapped));
    return { records, warnings };
  },

  /** Apply one item's changes. Returns [(field, ok, error)]. */
  async push(cfg, ch) {
    const key = ch.key as string; // the route set it from the plan's last sync
    const out: StepResult[] = [];
    if (!KEY_RE.test(key)) return [["key", false, `${key} is not a Jira key`]];
    const k = quote(key);
    if (Object.hasOwn(ch, "status")) {
      await step(out, "Jira", "status", async () => {
        const want = own(PUSH_CAT, ch.status);
        if (!want) throw new IntError("Blocked has no Jira status category; change it in Jira");
        const ts = iter(or(og(await call(cfg, "GET", `issue/${k}/transitions`), "transitions"), []));
        const t = ts.filter(t => og(og(get(t, "to"), "statusCategory"), "key") === want);
        if (!t.length) throw new IntError(`No transition from its current status leads to ${str(ch.status)}`);
        // A plan's own status (#389) goes to the Jira status of its name when one is reachable, else its category's first.
        const nm = lower(str(or(ch.status_name, ""))), named = nm ? t.find(x => lower(str(og(get(x, "to"), "name"))) === nm) : undefined;
        // No status of that name to go to and already in the category: nothing to do (moving would only loop).
        if (nm && !named && og(og(og(og(await call(cfg, "GET", `issue/${k}?fields=status`), "fields"), "status"), "statusCategory"), "key") === want) return;
        await call(cfg, "POST", `issue/${k}/transitions`, { transition: { id: at(named ?? t[0], "id") } });
      });
    }
    if (Object.hasOwn(ch, "assignee")) {
      const who = strip(str(or(ch.assignee, "")));
      await step(out, "Jira", "assignee", async () => call(cfg, "PUT", `issue/${k}/assignee`,
        who ? await user(cfg, who) : truthy(cfg.email) ? { accountId: null } : { name: null }));
    }
    if (Object.hasOwn(ch, "due")) {
      await step(out, "Jira", "due", () => call(cfg, "PUT", `issue/${k}`, { fields: { duedate: or(ch.due, null) } }));
    }
    if (Object.hasOwn(ch, "start")) {
      // An epic's (or any issue's) Start (#557) goes to the admin's start date field; Jira has none of its own.
      await step(out, "Jira", "start", async () => {
        if (!truthy(cfg.start_field)) throw new IntError("Set the start date field in Settings > Integrations > Jira > Fields and new issues");
        await call(cfg, "PUT", `issue/${k}`, { fields: { [str(cfg.start_field)]: or(ch.start, null) } });
      });
    }
    const custom = isDict(ch.custom) ? Object.entries(ch.custom) : [];
    if (custom.length) {
      const maps = fieldMapOf(cfg);
      let ids: Map<string, JField> | null = null;
      for (const [name, v] of custom) {
        const m = maps.find(x => x.name === name)!; // the route only lets writable mappings through
        await step(out, "Jira", `custom:${name}`, async () => {
          ids ??= await jiraFields(cfg, maps.filter(x => x.write), true);
          const f = ids.get(name);
          if (!f) throw new IntError(`No Jira field is named "${m.jira}"`);
          return call(cfg, "PUT", `issue/${k}`, { fields: { [f.id]: toJira(m, f, v) } });
        });
      }
    }
    for (const other of iter(or(ch.blocks, []))) {
      if (!KEY_RE.test(other)) {
        out.push(["blocks", false, `${str(other)} is not a Jira key`]);
        continue;
      }
      // Jira's create-link call reads "inwardIssue blocks outwardIssue" for the Blocks type.
      await step(out, "Jira", `blocks ${other}`, () => call(cfg, "POST", "issueLink", {
        type: { name: "Blocks" }, inwardIssue: { key }, outwardIssue: { key: other } }));
    }
    return out;
  },

  async create(cfg, it) {
    if (!truthy(cfg.project)) throw new IntError("Set the project key for new issues in Settings > Integrations > Jira > Fields and new issues");
    if (!allow(cfg).map(a => a.toUpperCase()).includes(String(cfg.project).toUpperCase())) {
      throw new IntError("The project for new issues must be one of the allowed projects");
    }
    const f: Dict = { project: { key: cfg.project }, summary: or(it.title, "Untitled"), issuetype: { name: or(cfg.issue_type, "Task") } };
    if (day(it.due)) f.duedate = day(it.due);
    const r = or(await call(cfg, "POST", "issue", { fields: f }), {});
    if (!truthy(get(r, "key"))) throw new IntError("Jira did not return the new issue's key");
    return [r.key, `${base(cfg)}/browse/${str(r.key)}`];
  },
};
