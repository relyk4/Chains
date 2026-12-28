// Integration endpoints: settings (admin token), test, and a plan's sync and push. Provider calls run between
// transactions, so other requests carry on while a tracker answers.
import { FOLLOWED_KEYS, xrefOf } from "../../shared/xref";
import type { Database } from "bun:sqlite";
import { audit } from "../audit";
import { CFG } from "../config";
import { secretToken, setSecretToken, tx } from "../db";
import { clip, KIND, lookup, s, STATUS } from "../diff";
import { logChange, planById, text } from "../plans";
import { err, type Reply } from "../routes";
import { ADMIN_WINDOW, adminCheck } from "../security";
import { capitalize, dumps, get, hkey, isDict, loads, now, or, str, strip, truthy, BadValue, type Dict, type JsonVal } from "../compat";
import type { Person } from "../access";
import { needLevel } from "../planaccess";
import { recentSay, refKey, type Provider } from "./common";
import { IntError } from "./http";
import { INT_INTERVALS, INT_KINDS, intCfg, intEffective, intPublic, intRow, intSettings } from "./registry";
import { INT_SCOPES, intLinks, intPrune, intPull, intState, planState } from "./sync";
import { jiraBoards, routeJiraSprints, setJiraBoards } from "./jirasprints";
import { gitlabIterations, routeGitlabSprints, setGitlabIterations } from "./gitlabsprints";
import { fieldMapOf } from "./fieldmap";
import { calAdminPublic, putCalAdmin, routeCalendar } from "./calendar";
import { hookPublic, putHook, testHook } from "./webhook";
import { hasHook, putHookToken } from "./gitlabhook";
import { GitLab } from "./gitlab";
import { gitlabMrs } from "./gitlabmrs";

const unexpected = (kind: string, e: unknown) =>
  process.stderr.write(`integration ${kind}: unexpected reply (${(e as Error)?.constructor?.name ?? "Error"})\n`);

/** Return [body, status] for /api/integrations… and /api/plans/<id>/(sync|push). */
/** Jira's card also lists each team's board for its sprints (#201); GitLab's each team's iteration group (#539) and
 * whether its webhook token is set (#541), never the token. */
const withBoards = (con: Database, kind: string, d: Dict) =>
  kind === "jira" ? { ...d, boards: jiraBoards(con) } : kind === "gitlab" ? { ...d, iterations: gitlabIterations(con), has_hook: hasHook() } : d;

/** Whether `p` (the path after /api) is one routeInt answers: /api/integrations…, a plan's sync, push and merge
 * requests. They wait on outside servers, so they don't run inside route()'s one transaction. */
export const isIntPath = (p: string[]) => p[0] === "integrations"
  || (p[0] === "plans" && ((p.length === 3 && (p[2] === "sync" || p[2] === "push")) || (p.length === 4 && p[2] === "sync" && p[3] === "mrs")));

export async function routeInt(method: string, p: string[], b: Dict, user: string, client: string, adminTok: string,
  me: Person | null = null, q: Map<string, string> = new Map()): Promise<Reply> {
  // main() refuses --integrations without an admin token, so there is always one to match.
  // Surrounding spaces are a copy-and-paste slip, never part of a token (main() strips the server's copy too).
  // Behind a reverse proxy every client shares the proxy's address, so a lockout there locks out everyone.
  const adminState = () => adminCheck(client, strip(adminTok));

  if (p.length === 1 && p[0] === "integrations" && method === "GET") {
    const items = CFG.integrations ? tx(con => [...INT_KINDS.keys()].map(k => withBoards(con, k, intPublic(k, intRow(con, k))))) : [];
    const st = adminState();
    // admin_from says where whoever runs the server set the token, so a wrong one can be checked there.
    return [{ enabled: CFG.integrations, admin: !!CFG.admin_token, admin_ok: st === "ok", admin_locked: st === "locked",
      admin_from: CFG.admin_from, items, ...(CFG.integrations ? { calendar: tx(calAdminPublic), webhook: tx(hookPublic) } : {}) }, 200];
  }
  if (!CFG.integrations) return err(403, "Integrations are off on this server. Start it with --integrations to turn them on.");
  if (p[0] === "integrations") {
    if (p[1] === "jira" && p[2] === "sprints") return routeJiraSprints(method, p, q, b, me);
    if (p[1] === "gitlab" && p[2] === "sprints") return routeGitlabSprints(method, p, q, b, me);
    // Calendar sync (#358): the admin's allowed hosts, and each person's own calendar.
    if (p[1] === "calendar" && p[2] === "me") return routeCalendar(method, p, b, me);
    if (p[1] === "calendar" && p.length === 2 && method === "PUT") {
      const st = adminState();
      if (st === "locked") {
        return err(429, `Too many wrong admin tokens from this computer. Try again in ${ADMIN_WINDOW / 60} minutes.`, { admin: true, locked: true });
      }
      if (st !== "ok") return err(403, "Changing integrations needs the admin token", { admin: true });
      return [tx(con => { const out = putCalAdmin(con, b); audit(con, me ?? user, "integration", "Calendar sync", "", "Settings saved"); return out }), 200];
    }
    // Chat and webhook posts (#415): the admin's address and switch, and a test message.
    if (p[1] === "webhook" && (p.length === 2 && method === "PUT" || p.length === 3 && p[2] === "test" && method === "POST")) {
      const st = adminState();
      if (st === "locked") {
        return err(429, `Too many wrong admin tokens from this computer. Try again in ${ADMIN_WINDOW / 60} minutes.`, { admin: true, locked: true });
      }
      if (st !== "ok") return err(403, "Changing integrations needs the admin token", { admin: true });
      return p.length === 2 ? [tx(con => putHook(con, b)), 200] : [await testHook(), 200];
    }
    const prov = p.length > 1 ? INT_KINDS.get(p[1]!) : undefined;
    if (!prov || p.length > 3) return err(404, "Unknown integration");
    const kind = p[1]!;
    if (p.length === 2 && method === "PUT") {
      const st = adminState();
      if (st === "locked") {
        return err(429, `Too many wrong admin tokens from this computer. Try again in ${ADMIN_WINDOW / 60} minutes.`, { admin: true, locked: true });
      }
      if (st !== "ok") return err(403, "Changing integrations needs the admin token", { admin: true });
      return [tx(con => {
        const r = intRow(con, kind);
        const old = r ? (loads(r.cfg) as Dict) : {}, [cfg, tok, moved] = intSettings(kind, old, b);
        // A stored token never follows the base URL to another scheme or host.
        const keep = !moved && !truthy(get(b, "clear_token")) ? secretToken(kind) : "";
        const token = tok !== null ? tok : keep;
        const on = Object.hasOwn(b, "enabled") ? truthy(b.enabled) : !!(r && r.enabled);
        const canW = Object.hasOwn(b, "can_write") ? truthy(b.can_write) : !!(r && r.can_write);
        const canC = canW && (Object.hasOwn(b, "can_create") ? truthy(b.can_create) : !!(r && r.can_create));
        const iv = Object.hasOwn(b, "interval") ? b.interval : r ? r.interval : 0;
        if (!((typeof iv === "number" || typeof iv === "boolean") && INT_INTERVALS.includes(Number(iv)))) {
          throw new BadValue(`Check every must be one of ${INT_INTERVALS.join(", ")} minutes`);
        }
        const eff = intEffective(kind, cfg);
        // Where new issues go, checked when it changes or creating is turned on, so a bad one isn't found by a PM's Send.
        // One an older server saved doesn't stop other changes: the card sends it with every Save, and Send checks it too.
        const target = (c: Dict) => String(c.project ?? "").replace(/^\/+|\/+$/g, "");
        const proj = target(eff), check = proj !== target(old) || canC && !(r && r.can_create);
        if (check && canC && !proj) {
          throw new BadValue(`Say where new ${prov.label} issues go, like ${prov.hints.project}, before allowing them to be created`, "project");
        }
        if (check && proj) {
          const git = kind !== "jira";
          if (!prov.entry_ok(proj) || git && !proj.includes("/")) throw new BadValue(`New ${prov.label} issues need ${git ? `a full path, like ${prov.hints.project}` : `a project key, like ${prov.hints.project}`}`, "project");
          if (!prov.key_ok(cfg, git ? `${proj}#1` : `${proj}-1`)) throw new BadValue(`New issues can't go to ${proj}: it isn't among the ${kind === "github" ? "repositories" : "projects"} plans may follow`, "project");
          cfg.project = proj;
        }
        if (on && !truthy(eff.base_url)) throw new BadValue(`Enter the base URL before turning ${prov.label} on`, "base_url");
        if (on && kind === "jira" && eff.deployment === "cloud" && !truthy(eff.email)) {
          throw new BadValue("Enter the email of the Jira Cloud account the API token belongs to", "email");
        }
        con.query("INSERT OR REPLACE INTO integrations(id,enabled,can_write,can_create,interval,cfg,token,updated,updated_by,tested) "
          + "VALUES(?,?,?,?,?,?,?,?,?,?)")
          .run(kind, on ? 1 : 0, canW ? 1 : 0, canC ? 1 : 0, Number(iv), dumps(cfg), "", now(), user, r ? r.tested : null);
        // After the row, so a failed save rolls it back; the token column stays empty (see the secrets file).
        // Boards first: a bad one throws, rolling back the row, before the token is written outside the transaction.
        if (kind === "jira" && Object.hasOwn(b, "boards")) setJiraBoards(con, b.boards);
        if (kind === "gitlab" && Object.hasOwn(b, "iterations")) setGitlabIterations(con, b.iterations);
        // Before the token, so a refused hook token leaves both unchanged.
        const hookMoved = kind === "gitlab" && putHookToken(b);
        setSecretToken(kind, token);
        audit(con, me ?? user, "integration", prov.label, r ? (r.enabled ? "On" : "Off") : "Not set up",
          `${on ? "On" : "Off"}${tok !== null ? ", token changed" : token ? "" : ", no token"}${moved ? ", address changed" : ""}${hookMoved ? ", webhook token changed" : ""}`);
        return withBoards(con, kind, intPublic(kind, intRow(con, kind)));
      }), 200];
    }
    if (p.length === 3 && p[2] === "test" && method === "POST") {
      // A test calls the tracker with the saved token, so it is the admin's, like the webhook's test message (#668).
      const st = adminState();
      if (st === "locked") {
        return err(429, `Too many wrong admin tokens from this computer. Try again in ${ADMIN_WINDOW / 60} minutes.`, { admin: true, locked: true });
      }
      if (st !== "ok") return err(403, "Changing integrations needs the admin token", { admin: true });
      const r = tx(con => intRow(con, kind));
      // Off means no calls at all, a test included; the settings stay saved.
      if (!r || !r.enabled) return err(409, `Turn ${prov.label} on first: the server makes no calls for an integration that is off.`);
      let res: Dict;
      try {
        const cfg = intCfg(r);
        cfg._deadline = now() + 30;
        res = { ok: true, message: await prov.test(cfg), ts: now() };
      } catch (e) {
        if (e instanceof IntError) res = { ok: false, message: e.message, ts: now() };
        else { // a reply of the wrong shape
          unexpected(kind, e);
          res = { ok: false, message: `${prov.label} sent a reply the server could not read`, ts: now() };
        }
      }
      tx(con => con.query("UPDATE integrations SET tested=? WHERE id=?").run(dumps(res), kind));
      return [res, 200];
    }
    return err(404, "Unknown endpoint");
  }
  // /plans/{id}/sync and /plans/{id}/push: the plan's link is its optional `sync` field {int, scope}.
  const pid = p[1]!;
  const r = tx(con => planById(con, pid));
  if (!r) return err(404, "Plan not found");
  // Per-plan access (#375): reading the sync state is a viewer's, pulling and pushing an editor's.
  const no = needLevel(me, r, method === "GET" ? "view" : "edit");
  if (no) return no;
  // A scenario (#409) is a draft: only its live plan pulls from or pushes to a tracker.
  if (r.scenario_of) return err(400, "A scenario doesn't sync with a tracker; apply it to the live plan first");
  const link = get(loads(r.data), "sync");
  const kind = isDict(link) ? hkey(get(link, "int")) : null;
  const scope: string = isDict(link) && typeof get(link, "scope") === "string" ? (link.scope as string) : "";
  if (typeof kind !== "string" || !INT_KINDS.has(kind)) return err(400, "This plan isn't linked to an integration. Link it in Plan settings.");
  const prov = INT_KINDS.get(kind)!;
  if (p[2] === "sync" && p[3] === "mrs" && method === "GET") return kind === "gitlab" ? mrs(scope, q.get("key") ?? "") : err(404, "Unknown endpoint");
  if (p[2] === "sync" && p.length === 3 && method === "GET") return [tx(con => planState(con, r, kind, scope)), 200];
  if (p[2] === "sync" && method === "POST") {
    if (!strip(scope)) return err(400, "Enter which issues to follow in Plan settings > Live sync.");
    // Archived plans don't count toward the scopes pulled (intLinks), so say why instead of "too many scopes".
    if (r.archived) return err(409, "This plan is archived. Restore it from the archive to sync it.");
    const links = tx(con => {
      const ls = intLinks(con);
      intPrune(con, ls);
      return ls;
    });
    if (!(links.get(kind) ?? []).includes(scope)) {
      return err(409, `Plans already follow ${INT_SCOPES} different ${prov.label} scopes, the most the server pulls. Reuse one of them.`);
    }
    let how: string;
    try {
      how = await intPull(kind, scope, true);
    } catch (e) {
      if (!(e instanceof IntError)) throw e;
      return [{ ...tx(con => planState(con, r, kind, scope)), error: e.message }, 502];
    }
    const st = tx(con => planState(con, r, kind, scope));
    if (how === "running") return [{ ...st, running: true }, 202];
    if (how === "recent") return [{ ...st, error: recentSay() }, 429];
    return [st, 200];
  }
  if (p[2] === "push" && method === "POST") return push(prov, kind, pid, scope, r, b, user);
  return err(404, "Unknown endpoint");
}

/** A linked issue's merge requests (#542): only for a key this plan's own last pull returned, in an allowed project. */
async function mrs(scope: string, key: string): Promise<Reply> {
  const row = tx(con => intRow(con, "gitlab"));
  if (!row || !row.enabled) return err(409, "GitLab is turned off in Settings > Integrations");
  const cached = tx(con => intState(con, "gitlab", scope)).records as Dict[] | null;
  const low = strip(key).toLowerCase();
  const rec = (cached ?? []).find(x => str(get(x, "key", "")).toLowerCase() === low);
  const cfg = intCfg(row);
  // Issues only: an epic (group&iid) has no merge requests.
  if (!rec || !refKey(rec.key) || !GitLab.key_ok(cfg, rec.key as string)) return err(404, "Not an issue this plan's last sync returned");
  cfg._deadline = now() + 30;
  try {
    return [{ ...await gitlabMrs(cfg, rec.key as string) }, 200];
  } catch (e) {
    if (!(e instanceof IntError)) throw e;
    return err(502, e.message);
  }
}

const WAS: Record<string, string> = { status: "status", assignee: "assignee", due: "due", start: "start" };

async function push(prov: Provider, kind: string, pid: string, scope: string, r: { data: string; rev: number }, b: Dict, user: string): Promise<Reply> {
  const row = tx(con => intRow(con, kind));
  if (!row || !row.enabled) return err(409, `${prov.label} is turned off in Settings > Integrations`);
  if (!row.can_write) return err(403, `${prov.label} is read only. An admin can allow writing in Settings > Integrations.`);
  const changes = or(get(b, "changes"), []), create = or(get(b, "create"), []);
  if (!Array.isArray(changes) || !Array.isArray(create)) throw new BadValue("changes and create must be lists");
  if (create.length && !row.can_create) {
    return err(403, `Creating ${prov.label} issues is off. An admin can allow it in Settings > Integrations.`);
  }
  const cfg = intCfg(row);
  cfg._deadline = now() + CFG.pull_timeout;
  const items = new Map<unknown, Dict>();
  for (const i of get(loads(r.data), "items", []) as unknown[]) if (isDict(i)) items.set(hkey(get(i, "id")), i);
  const cached = tx(con => intState(con, kind, scope)).records as Dict[] | null;
  if (cached === null) return err(409, "Sync this plan first, so there is something to compare with");
  // Writes go only to issues this plan's own (allow-listed) scope returned, under the plan item's own key,
  // and only while the admin still allows their project.
  const was = new Map<string, Dict>();
  for (const x of cached) was.set(str(get(x, "key", "")).toLowerCase(), x);
  const results: Dict[] = [], created: Dict[] = [], log: [Dict, string, string, string][] = [], todo: [Dict, Dict, Dict][] = [];
  const make: Dict[] = [];
  const keyOf = (it: Dict) => strip(str(or(get(it, "key"), "")));
  for (const chIn of changes) {
    if (!isDict(chIn) || !items.has(hkey(get(chIn, "item_id")))) throw new BadValue("Each change needs the item_id of an item in this plan");
    const it = items.get(chIn.item_id)!;
    const old = was.get(keyOf(it).toLowerCase());
    if (!old) throw new BadValue(`${keyOf(it) || "That item"} is not an issue this plan's last sync returned`);
    if (!prov.key_ok(cfg, old.key as string)) throw new BadValue(`${str(old.key)} is outside the projects an admin allows now`);
    const ch: Dict = {};
    // A following external's status and dates are another plan's (#380): never pushed from here.
    for (const [k, v] of Object.entries(chIn)) if (["status", "status_name", "assignee", "due", "start", "blocks"].includes(k) && !(xrefOf(it) && FOLLOWED_KEYS.includes(k === "status_name" ? "status" : k))) ch[k] = v;
    ch.key = old.key;
    for (const k of ["status", "status_name", "assignee", "due", "start"]) if (Object.hasOwn(ch, k)) text(ch[k], k);
    if (Object.hasOwn(chIn, "custom")) {
      // Mapped fields (#360), by plan field name: only those an admin lets plans write back.
      const cu = chIn.custom, writable = new Set(fieldMapOf(cfg).filter(m => m.write).map(m => m.name));
      if (!isDict(cu)) throw new BadValue("custom must be an object of field names and values");
      for (const [name, v] of Object.entries(cu)) {
        if (!writable.has(name)) throw new BadValue(`${name} is not a field an admin lets plans send to ${prov.label}`);
        if (!(v === null || typeof v === "number" && Number.isFinite(v) || typeof v === "string" && v.length <= 20000)) {
          throw new BadValue(`${name} must be text, a number or null`);
        }
      }
      if (Object.keys(cu).length) ch.custom = cu;
    }
    if (Object.hasOwn(ch, "blocks")) {
      const bl = ch.blocks;
      if (!(Array.isArray(bl) && bl.every(x => typeof x === "string"))) throw new BadValue("blocks must be a list of keys");
      if (bl.some(x => !was.has(strip(x).toLowerCase()))) throw new BadValue("Blocks links can only point at issues this plan's last sync returned");
      if (!bl.every(x => prov.key_ok(cfg, was.get(strip(x).toLowerCase())!.key as string))) {
        throw new BadValue("Blocks links can only point at projects an admin allows now");
      }
      ch.blocks = bl.map(x => was.get(strip(x).toLowerCase())!.key);
    }
    todo.push([it, old, ch]);
  }
  for (const c of create) {
    if (!isDict(c) || !items.has(hkey(get(c, "item_id")))) throw new BadValue("Each new issue needs the item_id of an item in this plan");
    const it = items.get(c.item_id)!;
    if (keyOf(it)) throw new BadValue(`${str(get(it, "name", "That item"))} already has a ticket key`);
    make.push(it);
  }
  // Everything is checked before the first call out, so a bad request sends nothing.
  for (const [it, old, ch] of todo) {
    for (const [field, ok, msg] of await prov.push(cfg, ch)) {
      results.push({ item_id: get(it, "id"), key: ch.key, field, ok, error: msg });
      if (ok) {
        const f = field.split(" ")[0]!;
        if (f.startsWith("custom:")) {
          const name = field.slice(7);
          log.push([it, `Sent to ${prov.label}: ${name}`, s(get(or(get(old, "custom"), {}), name, "")), s(get(ch.custom, name, ""))]);
          continue;
        }
        const nw: JsonVal = f !== "blocks" ? (f === "status" ? (truthy(ch.status_name) ? ch.status_name : lookup(STATUS, ch[f], ch[f])) : get(ch, f)) : "blocks " + field.slice(field.indexOf(" ") + 1);
        log.push([it, `Sent to ${prov.label}: ${capitalize(f)}`, f !== "blocks" ? s(get(old, WAS[f]!, "")) : "", s(nw)]);
      }
    }
  }
  for (const it of make) {
    const id = get(it, "id");
    try {
      const [key, url] = await prov.create(cfg, { title: get(it, "name", ""), due: get(it, "due", "") });
      created.push({ item_id: id, key, url });
      log.push([it, `Created in ${prov.label}`, "", key]);
    } catch (e) {
      if (e instanceof IntError) results.push({ item_id: id, key: "", field: "create", ok: false, error: e.message });
      else { // a reply of the wrong shape: the issue may exist, but this can't say which
        unexpected(kind, e);
        results.push({ item_id: id, key: "", field: "create", ok: false, error: `${prov.label} sent a reply the server could not read` });
      }
    }
  }
  const at = now();
  // Every successful write is in the plan's change log, under the person who sent it.
  tx(con => {
    for (const [it, f, o, n] of log) {
      logChange(con, [pid, r.rev, at, user, get(it, "id"), lookup(KIND, get(it, "type"), ""), clip(get(it, "name", ""), 200), f, clip(o), clip(n)]);
    }
  });
  return [{ results, created, sent: log.length }, 200];
}
