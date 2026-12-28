// The plan endpoints under /api. Each runs inside one transaction; the caller sends the reply after commit.
import type { Database } from "bun:sqlite";
import { dayNum, today } from "../shared/dates";
import { CFG, signinOn, VERSION } from "./config";
import { DEMO_PEOPLE, DEMO_TEAM } from "./demo";
import { setupCode, setupOpen, type AuthCtx } from "./accounts";
import type { Person } from "./access";
import { routeFloating } from "./bank";
import { offPath, refusedPath, routeModules } from "./modules";
import { audit, routeAudit } from "./audit";
import { forget, present, viewers } from "./presence";
import { routeInbox, routeWatch } from "./inbox";
import { routeNews } from "./news";
import { routeFeed } from "./feed";
import { routeTokens } from "./tokens";
import { routeHolidays } from "./holidays";
import { routeOoo } from "./ooo";
import { routePoker } from "./poker";
import { routeChat } from "./chatRoutes";
import { routeRetros } from "./retro";
import { routeStandups } from "./standup";
import { routePulse } from "./pulse";
import { routeIdeas } from "./ideas";
import { routeDashboard } from "./dashboard";
import { routeTimeoff } from "./timeoff";
import { routeSprints } from "./sprints";
import { routeSprintStart } from "./sprintstart";
import { routeWorkload } from "./workload";
import { routeObjectives } from "./objectives";
import { routePis } from "./pis";
import { routeSearch } from "./search";
import { routePortfolio } from "./portfolio";
import { routeReports } from "./reports";
import { routeComments } from "./comments";
import { liveOnly, routeScenarios } from "./scenarios";
import { planEdits } from "./planedits";
import { routeFiles } from "./attachments";
import { exportTeamData, routeTeamRestore } from "./teamdata";
import { hadStarter, personById, planTeamArg, routePeople } from "./people";
import { accessArg, accessJson, canChangeAccess, copiedAccess, needFields, needLevel, ownerArg, planLevel } from "./planaccess";
import { xrefFollow, xrefStrip } from "./xref";
import { eq } from "../shared/eq";
import { LOCK_KEYS, normLocks } from "../shared/locks";
import { checkPlan, createPlan, logChange, planById, planRow, rev, savePlan, text, viewMerge, viewStrip, type PlanRow } from "./plans";
import { dumps, get, head, loads, now, toInt, str, strftime, strip, truthy, type Dict } from "./compat";

export type Reply = [body: unknown, status: number];

/** Replies to log although their path isn't (meeting chat, #863): the request changed something else. */
export const notable = new WeakSet<Reply>();

export const err = (code: number, msg: string, extra: Dict = {}): Reply => [{ error: msg, ...extra }, code];

/** v when it's a YYYY-MM-DD date, else null. */
export const dateOrNull = (v: unknown): string | null => (typeof v === "string" && dayNum(v) !== null ? v : null);

export const dateArg = (v: unknown, what: string): string | Reply => dateOrNull(v) ?? err(400, `${what} must be a date, YYYY-MM-DD`);

const listArgs = (q: Map<string, string>, k: string, def: number, max: number) => Math.max(1, Math.min(toInt(q.get(k) ?? def), max));

/** Return [body, status] for /api/<p…>. local: with --local-accounts, how this request signed in (#395). */
export function route(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, who: string | null, me: Person | null = null,
  local: { via: AuthCtx["via"]; must_change: boolean } | null = null): Reply {
  const is = (...want: string[]) => p.length === want.length && want.every((w, i) => p[i] === w);
  if (is("health")) {
    const base = { ok: true, version: VERSION, timezone: CFG.timezone, today: today(CFG.timezone) };
    // The page shows this name, read only, instead of the one typed in Your name.
    if (!signinOn()) return [base, 200];
    if (local) {
      // setup: nobody has a password yet, so the page offers the first-run form (and the server prints a code for it).
      const setup = setupOpen(con);
      if (setup) setupCode(con);
      const out = local.via === "proxy" && CFG.sign_out ? { sign_out: CFG.sign_out } : {};
      return [{ ...base, signin: true, user: who, local: { setup, ...local }, ...out }, 200];
    }
    if (!CFG.demo) return [{ ...base, signin: true, user: who, ...(CFG.sign_out ? { sign_out: CFG.sign_out } : {}) }, 200];
    // Demo sign-in: the page builds its switcher from this list.
    const seeded = con.query("SELECT step, ts FROM demo_seed ORDER BY rowid").all();
    return [{ ...base, signin: true, user: who, demo: { team: DEMO_TEAM, people: DEMO_PEOPLE, seeded } }, 200];
  }
  // Only health is answered without a name (the handler refuses the rest with 401).
  const user = who ?? "";
  // A module that is off answers as if it weren't there (#181).
  if (offPath(con, p[0])) return err(404, "Unknown endpoint");
  // A module's access level (#429) refuses members what it doesn't allow them.
  const refused = refusedPath(con, me, method, p);
  if (refused) return refused;
  const people = routeTeamRestore(method, p, b, con, me) ?? routeModules(method, p, b, con, me) ?? routePeople(method, p, q, b, con, me) ?? routeOoo(method, p, q, b, con, me) ?? routeHolidays(method, p, q, b, con, me)
    ?? routeSprintStart(method, p, b, con, me) ?? routeSprints(method, p, q, b, con, me) ?? routeWorkload(method, p, q, con, me) ?? routePis(method, p, q, b, con, me) ?? routeObjectives(method, p, q, b, con, me) ?? routeFloating(method, p, b, con, me) ?? routeTimeoff(method, p, q, b, con, me) ?? routeFeed(method, p, con, me)
    ?? routePoker(method, p, q, b, con, me, user) ?? routeChat(method, p, q, b, con, me) ?? routeRetros(method, p, q, b, con, me, user) ?? routeStandups(method, p, q, b, con, me, user) ?? routePulse(method, p, q, b, con, me) ?? routeIdeas(method, p, q, b, con, me, user) ?? routeSearch(method, p, q, con, me) ?? routePortfolio(method, p, q, con, me) ?? routeAudit(method, p, q, con, me) ?? routeInbox(method, p, q, b, con, me) ?? routeDashboard(method, p, q, b, con, me) ?? routeNews(method, p, b, con, me)
    ?? routeTokens(method, p, q, b, con, me);
  if (people) return people;
  if (is("plans") && method === "GET") {
    const arch = q.get("archived") === "1";
    const rows = con.query("SELECT id,name,created,updated,updated_by,rev,archived,team_id,access,creator_id,locks FROM plans WHERE archived=? AND scenario_of IS NULL ORDER BY updated DESC").all(arch ? 1 : 0) as PlanRow[];
    const vis = rows.filter(r => planLevel(me, r) !== "none"), at = now(), shown = q.get("open");
    // The poll names the plan its page shows (#418); presence only behind a sign-in and only on plans you can view.
    if (me && signinOn() && shown && vis.some(r => r.id === shown)) present(shown, me, at);
    // Viewers who lost access since they opened it drop out; people are looked up once per request.
    const who = new Map<number, Person | null>(), person = (id: number) => { if (!who.has(id)) who.set(id, personById(con, id)); return who.get(id)! };
    return [vis.map(r => { const v = me && signinOn() ? viewers(r.id, me, at, id => { const x = person(id); return !!x && planLevel(x, r) !== "none" }) : []; return { ...planRow(r, false, me), ...(v.length ? { viewers: v } : {}) } }), 200];
  }
  if (is("plans") && method === "POST") {
    let data = get(b, "data");
    if (data !== null) checkPlan(data);
    let name = text(get(b, "name"), "Plan name") as string | null;
    let src: PlanRow | null = null;
    if (truthy(get(b, "copy_from"))) {
      src = planById(con, text(b.copy_from, "copy_from") as string);
      if (!src || planLevel(me, src) === "none") return err(404, "Plan to copy not found");
      data = loads(src.data);
      delete data.sample;
      if (!name) name = "Copy of " + src.name;
    }
    // A starter plan (#836): behind a sign-in each person gets one, theirs alone until they share it.
    const starter = me && signinOn() && !src && truthy(get(b, "starter")) ? me.id : null;
    if (starter !== null && hadStarter(con, starter)) return err(409, "You have already had your starter plan");
    const pid = createPlan(con, name, data, user, me?.id ?? null);
    // A restricted plan's copy keeps its grants and field locks (#624).
    const access = src ? copiedAccess(src, me?.id ?? null) : null;
    if (src && access !== null) con.query("UPDATE plans SET access=?, locks=? WHERE id=?").run(access, src.locks, pid);
    if (starter !== null) {
      con.query("UPDATE plans SET access='[]' WHERE id=?").run(pid);
      con.query("INSERT INTO person_prefs(person_id, key, value, updated) VALUES(?,'starter',?,?)").run(starter, pid, now());
    }
    return [planRow(planById(con, pid)!, true, me), 201];
  }
  if (is("export")) {
    const rows = con.query("SELECT * FROM plans WHERE scenario_of IS NULL ORDER BY name").all() as PlanRow[];
    const out: Dict = { exported: now(), version: VERSION, plans: rows.filter(r => planLevel(me, r) !== "none").map(r => planRow(r, true, me)) };
    // People, teams and the Calendar's data (#136), for admins only; older readers ignore the key.
    const td = me?.role === "admin" ? exportTeamData(con) : null;
    if (td) out.team_data = td;
    return [out, 200];
  }
  if (p.length >= 2 && p[0] === "plans") {
    const pid = p[1]!;
    const r = planById(con, pid);
    // A plan they can't view answers as if it weren't there (#375).
    if (!r || planLevel(me, r) === "none") return err(404, "Plan not found");
    if (r.live_archived) return err(400, "This scenario's plan is archived; restore it to open its scenarios");
    const rest = p.slice(2);
    const need = (l: "view" | "edit" | "manage") => needLevel(me, r, l);
    const restIs = (...want: string[]) => rest.length === want.length && want.every((w, i) => rest[i] === w);
    if (!rest.length) {
      if (method === "GET") {
        const out = planRow(r, true, me), x = xrefFollow(con, out.data as Dict, me);
        if (x) out.xrefs = x;
        return [out, 200];
      }
      if (method === "PUT") {
        const no = need("edit");
        if (no) return no;
        const raw = get(b, "data");
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return err(400, "Missing plan data");
        const data = checkPlan(raw);
        xrefStrip(data);
        const note = text(get(b, "note"), "Note") as string | null;
        // Only view state (tab, collapsed rows, timeline) changed: keep it, but it is not an edit, so
        // no new rev, no version and no conflict for whoever is really editing.
        const base = Object.hasOwn(b, "base_rev") ? rev(b.base_rev) : r.rev;
        const stored = loads(r.data) as Dict;
        // The title is the plan's name: an editor who isn't a manager can't change it through a save either (#375).
        if ((get(data, "title") ?? null) !== (get(stored, "title") ?? null) && planLevel(me, r) !== "manage") return err(403, "Only a manager can rename this plan");
        if (!note && eq(viewStrip(stored), viewStrip(data))) {
          const blob = dumps(viewMerge(stored, data), { compact: true });
          con.query("UPDATE plans SET data=? WHERE id=?").run(blob, pid);
          // A stale client gets its own base_rev back, so its next real save still conflicts.
          return [{ rev: base, updated: r.updated, unchanged: true }, 200];
        }
        if (base !== r.rev && !truthy(get(b, "force"))) return err(409, "conflict", { rev: r.rev, updated: r.updated, updated_by: r.updated_by });
        // Field locks (#421), after the conflict check: a stale save gets the conflict dialog, not a 403 it can't escape.
        // A scenario (#409) is a draft: its locks are checked when it is applied to the live plan.
        const lk = r.scenario_of ? null : needFields(me, r, stored, data);
        if (lk) return lk;
        const [nrev, ts, n] = savePlan(con, pid, data, user, note, false, me);
        return [{ rev: nrev, updated: ts, changes: n }, 200];
      }
      if (method === "PATCH") {
        // Rename, archive and team are a manager's (on an open plan, everyone's, as before).
        const no = need("manage");
        if (no) return no;
        // Check everything before the first write: a refused field must not leave the others half applied.
        const lo = Object.hasOwn(b, "team") ? liveOnly(r, "team") : null;
        if (lo) return lo;
        const t = Object.hasOwn(b, "team") ? planTeamArg(con, b.team, me, r.team_id) : null;
        if (Array.isArray(t)) return t;
        if (Object.hasOwn(b, "archived")) {
          if (typeof b.archived !== "boolean") return err(400, "archived must be true or false");
          con.query("UPDATE plans SET archived=? WHERE id=?").run(b.archived ? 1 : 0, pid);
          if (b.archived) forget(pid);
          logChange(con, [pid, r.rev, now(), user, "plan", "plan", r.name, b.archived ? "Archived" : "Restored from archive", "", ""]);
        }
        if (t) {
          if (t.team !== r.team_id) {
            const old = r.team_id === null ? "" : (con.query("SELECT name FROM teams WHERE id=?").get(r.team_id) as { name: string } | null)?.name ?? "";
            con.query("UPDATE plans SET team_id=? WHERE id=?").run(t.team, pid);
            audit(con, me ?? user, "plan_team", r.name, old || "No team", t.name || "No team", pid);
            logChange(con, [pid, r.rev, now(), user, "plan", "plan", r.name, "Team", old, t.name]);
          }
        }
        const name = truthy(get(b, "name")) ? head(str(b.name), 200) : null;
        const data = name === null ? null : loads(r.data) as Dict;
        if (data && data.title !== name) {
          data.title = name;
          savePlan(con, pid, data, user, null, false, me);
        }
        return [planRow(planById(con, pid)!, false, me), 200];
      }
      if (method === "DELETE") {
        const no = need("manage");
        if (no) return no;
        if (!r.archived) return err(400, "Archive a plan before deleting it");
        // Its scenarios go with it (ON DELETE CASCADE): nobody is viewing them any more either.
        for (const x of con.query("SELECT id FROM plans WHERE scenario_of=?").all(pid) as { id: string }[]) forget(x.id);
        con.query("DELETE FROM plans WHERE id=?").run(pid);
        audit(con, me ?? user, "plan_delete", r.name, "Archived", "Deleted", pid);
        forget(pid);
        return [{ deleted: pid }, 200];
      }
    }
    if (restIs("locks")) {
      if (method === "GET") return [{ locks: normLocks(loads(r.locks ?? "[]")) }, 200];
      if (method === "PUT") {
        const lo = liveOnly(r, "field locks");
        if (lo) return lo;
        if (!canChangeAccess(me, r)) return err(403, "Only the plan's managers can lock fields");
        const v = get(b, "locks");
        if (!Array.isArray(v) || v.some(k => !LOCK_KEYS.includes(k as string))) return err(400, `locks must be a list of: ${LOCK_KEYS.join(", ")}`);
        const next = normLocks(v), was = normLocks(loads(r.locks ?? "[]"));
        con.query("UPDATE plans SET locks=? WHERE id=?").run(next.length ? JSON.stringify(next) : null, pid);
        logChange(con, [pid, r.rev, now(), user, "plan", "plan", r.name, "Field locks", was.join(", "), next.join(", ")]);
        return [{ locks: next }, 200];
      }
    }
    if (restIs("access") || restIs("owner")) {
      const lo = liveOnly(r, rest[0]!);
      if (lo) return lo;
    }
    if (restIs("access")) {
      if (method === "GET") return [accessJson(con, me, r), 200];
      if (method === "PUT") {
        const a = accessArg(con, me, r, b);
        if (Array.isArray(a)) return a;
        con.query("UPDATE plans SET access=? WHERE id=?").run(a.access, pid);
        audit(con, me, "plan_access", r.name, a.was, a.summary, pid);
        // The names go to the admins' audit log only: History stays with the plan when it is opened to everyone again, and
        // an open plan's changes are posted to the webhook.
        const was = r.access === null ? "Open to everyone" : "Restricted";
        logChange(con, [pid, r.rev, now(), user, "plan", "plan", r.name, "Access", was, a.access === null ? "Open to everyone" : r.access === null ? "Restricted" : "Restricted, list changed"]);
        return [accessJson(con, me, planById(con, pid)!), 200];
      }
    }
    if (restIs("owner") && method === "PUT") {
      const o = ownerArg(con, me, r, b);
      if (Array.isArray(o)) return o;
      if (o.id !== r.creator_id) {
        con.query("UPDATE plans SET creator_id=? WHERE id=?").run(o.id, pid);
        logChange(con, [pid, r.rev, now(), user, "plan", "plan", r.name, "Owner", o.old, o.name]);
        audit(con, me ?? user, "plan_owner", r.name, o.old, o.name, pid);
      }
      const nr = planById(con, pid)!;
      // Handed away with nothing left: say only that, not the grants they can no longer see.
      if (planLevel(me, nr) === "none") return [{ creator: { id: o.id, name: o.name }, my_access: "none", can_transfer: false, can_change: false }, 200];
      return [accessJson(con, me, nr), 200];
    }
    // Reading is a viewer's; anything that writes is an editor's, except item comments (#376/#424): a viewer may
    // comment, since giving feedback is what view access is for; who may change a comment is the comments' own rule.
    // Watching (#384) is a viewer's too: it changes only your own inbox.
    const comment = rest[0] === "comments" || (rest[0] === "items" && rest[2] === "comments") || rest[0] === "watch";
    if (method !== "GET" && !comment) {
      const no = need("edit");
      if (no) return no;
    }
    // One small edit at a time (#717), the page's model applying them.
    if (restIs("edits") && method === "POST") return planEdits(con, r, b, me, user);
    const sc = routeScenarios(method, rest, r, b, con, me, user);
    if (sc) return sc;
    const rep = routeReports(method, rest, pid, b, con, me, user);
    if (rep) return rep;
    const wt = routeWatch(method, rest, r, b, con, me);
    if (wt) return wt;
    const cm = routeComments(method, rest, r, q, b, con, me);
    if (cm) return cm;
    const fl = routeFiles(method, rest, r, b, con, user);
    if (fl) return fl;
    if (restIs("versions") && method === "GET") {
      const lim = listArgs(q, "limit", 200, 2000);
      // before_ts (#378): only versions saved before that moment (epoch seconds), newest first.
      const bt = q.get("before_ts") || null;
      if (bt !== null && !Number.isFinite(Number(bt))) return err(400, "before_ts must be a number");
      return [con.query(`SELECT id,rev,ts,user,note,nchanges FROM versions WHERE plan_id=?${bt === null ? "" : " AND ts<?"} ORDER BY id DESC LIMIT ?`)
        .all(...(bt === null ? [pid, lim] : [pid, Number(bt), lim])), 200];
    }
    if (restIs("versions") && method === "POST") {
      // Snapshotting the stored copy is only right if the client is looking at it.
      if (Object.hasOwn(b, "base_rev") && rev(b.base_rev) !== r.rev) {
        return err(409, "conflict", { rev: r.rev, updated: r.updated, updated_by: r.updated_by });
      }
      const note = head(strip((text(get(b, "note"), "Note") as string | null) || "Saved version"), 200) || "Saved version";
      const [nrev, ts] = savePlan(con, pid, loads(r.data) as Dict, user, note, true, me);
      return [{ rev: nrev, updated: ts }, 200];
    }
    if (rest.length === 2 && rest[0] === "versions" && method === "GET") {
      const v = con.query("SELECT * FROM versions WHERE plan_id=? AND id=?").get(pid, rest[1]!) as Dict | null;
      if (!v) return err(404, "Version not found");
      const d: Dict = { ...v };
      delete d.created;
      d.data = loads(v.data as string);
      return [d, 200];
    }
    if (restIs("restore") && method === "POST") {
      const vid = get(b, "version_id");
      if (typeof vid !== "number" || !Number.isInteger(vid)) return err(400, "version_id must be a whole number");
      const v = con.query("SELECT * FROM versions WHERE plan_id=? AND id=?").get(pid, vid) as { ts: number; data: string } | null;
      if (!v) return err(404, "Version not found");
      const lk = needFields(me, r, loads(r.data), loads(v.data));
      if (lk) return lk;
      // The page says when in its own time zone and style; without it, the server's.
      const when = get(b, "when");
      const note = `Restored version from ${typeof when === "string" && strip(when) ? head(strip(when), 40) : strftime("%b %e %I:%M %p", v.ts)}`;
      const [nrev, ts, n] = savePlan(con, pid, loads(v.data) as Dict, user, note, true, me);
      return [{ rev: nrev, updated: ts, changes: n, data: loads(v.data) }, 200];
    }
    if (restIs("changes") && method === "GET") {
      const lim = listArgs(q, "limit", 300, 5000);
      let sql = "SELECT * FROM changes WHERE plan_id=?";
      const args: (string | number)[] = [pid];
      if (q.get("item")) {
        sql += " AND item_id=?";
        args.push(q.get("item")!);
      }
      if (q.get("before")) {
        sql += " AND id<?";
        args.push(toInt(q.get("before")));
      }
      sql += " ORDER BY id DESC LIMIT ?";
      args.push(lim);
      return [con.query(sql).all(...args), 200];
    }
  }
  return err(404, "Unknown endpoint");
}
