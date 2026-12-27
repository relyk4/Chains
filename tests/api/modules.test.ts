// ModulesTest: modules (#181) with demo sign-in's sample people: an admin switches the Calendar off and on, others
// can't, its API and feed changes go while it's off, its data stays, and --modules-off locks it off.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, plan, removeDir, request, runServer, startServer, stopServer, tempDir, type Json } from "./helpers";

// As an admin sees them; a member's `can` differs where the access level (#429) is `view`: see AS_MO.
const BOTH = ["view", "change"];
const CAL = { id: "calendar", name: "Calendar", description: expect.any(String), options: [
  { id: "half_day_pto", name: "Allow half-day PTO", on: false }, { id: "owner_out", name: "Flag tasks whose owner is out", on: true },
  { id: "week_monday", name: "Start weeks on Monday", on: false }],
  access: "all", levels: ["all"], can: BOTH };
const CHAT = [{ id: "chat", name: "Chat in the meeting", on: true }];
const POKER = { id: "poker", name: "Scrum poker", description: expect.any(String), options: CHAT, on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const RETROS = { id: "retros", name: "Retrospectives", description: expect.any(String), options: CHAT, on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const OBJ = { id: "objectives", name: "Objectives", description: expect.any(String), options: CHAT, locked: false, needs: "calendar", access: "view", levels: ["view", "pm"], can: BOTH };
const DEC = { id: "decisions", name: "Decision log", description: expect.any(String), options: [], on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const RAID = { id: "raid", name: "Risks & issues", description: expect.any(String), options: [], on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const REP = { id: "reports", name: "Status report", description: expect.any(String), options: [], on: true, locked: false, access: "view", levels: ["all", "view", "pm"], can: BOTH };
const RM = { id: "roadmap", name: "High-level roadmap", description: expect.any(String), options: [], on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
/** The modules as Mo, a member, sees them by default: Objectives and the Status report read only. */
const STAND = { id: "standup", name: "Standup", description: expect.any(String), options: CHAT, on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const HEALTH = { id: "health", name: "Health check", description: expect.any(String), options: [], on: false, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const IDEAS = { id: "ideas", name: "Ideas", description: expect.any(String), options: [], on: true, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const TOKENS = { id: "tokens", name: "Access tokens", description: expect.any(String), options: [], on: false, locked: false, access: "all", levels: ["all", "pm"], can: BOTH };
const AS_MO = [{ ...CAL, on: true, locked: false }, POKER, RETROS, { ...OBJ, on: true, can: ["view"] }, DEC, RAID, { ...REP, can: ["view"] }, RM, STAND, HEALTH, IDEAS, TOKENS];

describe("ModulesTest", () => {
  const { call, as, seq } = demoServer();
  let ooo: Json;

  inOrder({
    async test_1_on_by_default_for_everyone() {
      expect((await as(MO, "GET", "/api/me")).modules).toEqual(AS_MO);
      expect(await as(MO, "GET", "/api/modules")).toEqual(AS_MO);
      expect(await as(ADA, "GET", "/api/modules")).toEqual([{ ...CAL, on: true, locked: false }, POKER, RETROS, { ...OBJ, on: true }, DEC, RAID, REP, RM, STAND, HEALTH, IDEAS, TOKENS]);
      ooo = await as(MO, "POST", "/api/ooo", { start: "2030-02-04", end: "2030-02-08", note: "Trip" });
    },

    async test_2_only_an_admin_switches() {
      for (const who of [PAT, MO]) {
        expect(await call(who, "PATCH", "/api/modules/calendar", { on: false })).toEqual([403, { error: "Only an admin can change modules" }]);
      }
      expect((await call(ADA, "PATCH", "/api/modules/calendar", { on: "no" }))[0]).toBe(400);
      expect((await call(ADA, "PATCH", "/api/modules/nope", { on: false }))[0]).toBe(404);
      expect((await as(MO, "GET", "/api/modules"))[0].on).toBe(true);
    },

    async test_3_off_hides_the_api_and_the_feed() {
      const before = await seq();
      expect(await as(ADA, "PATCH", "/api/modules/calendar", { on: false })).toEqual({ ...CAL, on: false, locked: false });
      // Switching to the same state again logs nothing.
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      expect((await as(MO, "GET", "/api/me")).modules[0].on).toBe(false);
      for (const [m, path] of [["GET", "/api/ooo"], ["POST", "/api/ooo"], ["GET", "/api/holidays?year=2030"], ["GET", "/api/sprints"],
        ["GET", "/api/capacity?sprint=1"], ["GET", "/api/velocity"], ["PUT", "/api/floating/default"]] as const) {
        expect([path, await call(ADA, m, path, m === "GET" ? undefined : {})]).toEqual([path, [404, { error: "Unknown endpoint" }]]);
      }
      const feed = await as(MO, "GET", `/api/team/changes?since=${before}`);
      expect(feed.changes.map((c: Json) => c.kind)).toEqual(["module"]);
      // An OOO logged before the switch leaves the feed while the Calendar is off.
      expect((await as(MO, "GET", `/api/team/changes?since=${before - 1}`)).changes.map((c: Json) => c.kind)).toEqual(["module"]);
      // An admin's backup still includes its data.
      expect((await as(ADA, "GET", "/api/export")).team_data.ooo.length).toBeGreaterThan(0);
    },

    async test_4_on_again_brings_the_data_back() {
      await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
      const cal = await as(MO, "GET", "/api/ooo?from=2030-02-01&to=2030-02-28");
      expect(cal.ooo.map((o: Json) => [o.id, o.start, o.end, o.note])).toEqual([[ooo.id, "2030-02-04", "2030-02-08", "Trip"]]);
      const log = (await as(ADA, "GET", "/api/team/history?limit=2")).map((c: Json) => [c.kind, c.summary]);
      expect(log).toEqual([["module", "Ada Admin turned on the Calendar"], ["module", "Ada Admin turned off the Calendar"]]);
    },

    async test_5_the_admin_audit_log_lists_settings_and_access_changes_for_admins_only() {
      const pid = (await as(ADA, "POST", "/api/plans", { name: "Audited" })).id;
      await as(ADA, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [] });
      const a = await as(ADA, "GET", "/api/audit?limit=3");
      expect(a.entries.map((e: Json) => [e.who, e.action, e.target, e.before, e.after, e.plan?.id ?? null])).toEqual([
        ["Ada Admin", "plan_access", "Audited", "Open to everyone", "Restricted to 0 grants", pid],
        ["Ada Admin", "module", "Calendar", "Off", "On", null],
        ["Ada Admin", "module", "Calendar", "On", "Off", null]]);
      expect([a.total, a.offset, a.limit]).toEqual([3, 0, 3]);
      expect((await as(ADA, "GET", "/api/audit?action=module")).total).toBe(2);
      for (const who of [PAT, MO]) expect(await call(who, "GET", "/api/audit")).toEqual([403, { error: "Only an admin can see the audit log" }]);
      await as(ADA, "PATCH", "/api/teams/settings", { inactive_days: 30 });
      const l = (await as(ADA, "GET", "/api/audit?action=list_settings")).entries[0];
      expect([l.who, l.target, l.before, l.after]).toEqual(["Ada Admin", "Who People & teams lists", "Hide inactive after never; everyone", "Hide inactive after 30 days; everyone"]);
      await as(ADA, "PATCH", "/api/teams/settings", { inactive_days: 0 });
    },
  }, test);

  test("modules_off_locks_a_module_off", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp, ["--demo-users"], { PLANNER_MODULES_OFF: "Calendar" });
    try {
      const h = { "X-Demo-User": ADA };
      expect((await request(srv.port, "GET", "/api/modules", undefined, h))[1]).toEqual([{ ...CAL, on: false, locked: true }, POKER, RETROS, { ...OBJ, on: false }, DEC, RAID, REP, RM, STAND, HEALTH, IDEAS, TOKENS]);
      expect(await request(srv.port, "PATCH", "/api/modules/calendar", { on: true }, h)).toEqual([409, { error: "Calendar is turned off on this server" }]);
      expect(await request(srv.port, "PATCH", "/api/modules/calendar", { on: false }, h)).toEqual([409, { error: "Calendar is turned off on this server" }]);
      expect((await request(srv.port, "GET", "/api/ooo", undefined, h))[0]).toBe(404);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });

  test("modules_off_locks_the_decision_log_without_a_sign_in", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp, [], { PLANNER_MODULES_OFF: "decisions" });
    try {
      expect((await request(srv.port, "GET", "/api/me"))[1]).toEqual({ signin: false, person: null, team: null, locked: ["decisions"] });
      const decisions = [{ id: "d1", title: "Use the feed", date: "", by: "", decision: "", why: "A bespoke extract costs more", options: "", status: "decided", items: [] }];
      const [, p] = await request(srv.port, "POST", "/api/plans", { name: "Locked", data: { title: "Locked", items: [], decisions } });
      expect((await request(srv.port, "GET", "/api/search?q=bespoke"))[1].items_total).toBe(0);
      expect((await request(srv.port, "GET", `/api/plans/${p.id}`))[1].data.decisions).toEqual(decisions);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });

  test("modules_need_a_sign_in", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp);
    try {
      const want: [number, Json] = [404, { error: "Modules need a sign-in proxy (--trust-user-header)" }];
      expect(await request(srv.port, "GET", "/api/modules", undefined, { "X-User": "kim" })).toEqual(want);
      expect(await request(srv.port, "PATCH", "/api/modules/calendar", { on: false }, { "X-User": "kim" })).toEqual(want);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });

  test("modules_off_names_a_module", async () => {
    const tmp = tempDir();
    try {
      const r = await runServer(["--port", "0", "--data", tmp, "--modules-off", "calendar,nope"]);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("--modules-off: no module called nope");
    } finally {
      removeDir(tmp);
    }
  });
});

// ModuleAccessTest (#429): who may use each module, as an admin sets it: everyone, everyone views (PMs and admins
// change), or PMs and admins only. Members get 403 for what their level doesn't allow; PMs and admins never do.
describe("ModuleAccessTest", () => {
  const { call, as } = demoServer();
  const accessOf = async (who: string, id: string) => (await as(who, "GET", "/api/modules")).find((m: Json) => m.id === id);
  let pid = "";

  inOrder({
    async test_1_defaults_let_members_read_reports_and_objectives() {
      pid = (await as(PAT, "POST", "/api/plans", { name: "Access", data: { ...plan(), decisions: [
        { id: "d1", title: "Pick the bespoke feed", date: "", by: "", decision: "", why: "", options: "", status: "decided", items: [] }] } })).id;
      const url = `/api/plans/${pid}/reports`, body = { rag: "green", data: { report: {}, since: null } };
      expect(await call(MO, "POST", url, body)).toEqual([403, { error: "Only PMs and admins can change the Status report" }]);
      const r = await as(PAT, "POST", url, body);
      expect((await as(MO, "GET", url)).map((x: Json) => x.id)).toEqual([r.id]);
      expect(await call(MO, "PATCH", `${url}/${r.id}`, { archived: true })).toEqual([403, { error: "Only PMs and admins can change the Status report" }]);
      expect(await call(MO, "DELETE", `${url}/${r.id}`)).toEqual([403, { error: "Only PMs and admins can change the Status report" }]);
      // Objectives keep their own refusals (the team's PM or an admin); members read them.
      const team = (await as(MO, "GET", "/api/me")).person.team_id;
      expect((await as(MO, "GET", `/api/objectives/level?team=${team}`)).can_edit).toBe(false);
    },

    async test_2_only_an_admin_sets_access_among_its_levels() {
      for (const who of [PAT, MO]) expect(await call(who, "PATCH", "/api/modules/poker", { access: "pm" })).toEqual([403, { error: "Only an admin can change modules" }]);
      expect(await call(ADA, "PATCH", "/api/modules/calendar", { access: "view" })).toEqual([400, { error: "Calendar access must be one of: all" }]);
      expect(await call(ADA, "PATCH", "/api/modules/objectives", { access: "all" })).toEqual([400, { error: "Objectives access must be one of: view, pm" }]);
      expect(await call(ADA, "PATCH", "/api/modules/decisions", { access: "view" })).toEqual([400, { error: "Decision log access must be one of: all, pm" }]);
      expect((await call(ADA, "PATCH", "/api/modules/poker", { access: 3 }))[0]).toBe(400);
      expect((await accessOf(MO, "poker")).access).toBe("all");
    },

    async test_3_pm_only_refuses_members_everything() {
      expect(await as(ADA, "PATCH", "/api/modules/poker", { access: "pm" })).toMatchObject({ id: "poker", access: "pm", can: ["view", "change"] });
      expect((await accessOf(MO, "poker")).can).toEqual([]);
      expect((await as(PAT, "GET", "/api/me")).modules.find((m: Json) => m.id === "poker").can).toEqual(["view", "change"]);
      expect(await call(MO, "GET", "/api/poker")).toEqual([403, { error: "Only PMs and admins can use Scrum poker" }]);
      expect(await call(MO, "POST", "/api/poker", { name: "Refinement" })).toEqual([403, { error: "Only PMs and admins can use Scrum poker" }]);
      expect((await call(PAT, "GET", "/api/poker"))[0]).toBe(200);
      await as(ADA, "PATCH", "/api/modules/objectives", { access: "pm" });
      expect(await call(MO, "GET", "/api/objectives/level?team=1")).toEqual([403, { error: "Only PMs and admins can use Objectives" }]);
      expect(await call(MO, "PUT", "/api/objectives/vote", { pi_id: 1, value: 3 })).toEqual([403, { error: "Only PMs and admins can use Objectives" }]);
      await as(ADA, "PATCH", "/api/modules/reports", { access: "pm" });
      expect(await call(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([403, { error: "Only PMs and admins can use the Status report" }]);
      // Plan data: Search leaves a PM-only Decision log out for members; the plan still carries it.
      await as(ADA, "PATCH", "/api/modules/decisions", { access: "pm" });
      expect((await as(MO, "GET", "/api/search?q=bespoke")).items_total).toBe(0);
      expect((await as(PAT, "GET", "/api/search?q=bespoke")).items_total).toBe(1);
      expect((await as(MO, "GET", `/api/plans/${pid}`)).data.decisions).toHaveLength(1);
    },

    async test_4_everyone_lets_members_change() {
      await as(ADA, "PATCH", "/api/modules/reports", { access: "all" });
      expect((await accessOf(MO, "reports")).can).toEqual(["view", "change"]);
      expect((await call(MO, "POST", `/api/plans/${pid}/reports`, { rag: "red", data: { report: {}, since: null } }))[0]).toBe(201);
    },

    async test_5_logged_and_the_same_level_logs_nothing() {
      await as(ADA, "PATCH", "/api/modules/reports", { access: "all" });
      const log = (await as(ADA, "GET", "/api/team/history?limit=5")).filter((c: Json) => c.kind === "module_access").map((c: Json) => c.summary);
      expect(log).toEqual(["Ada Admin set the Status report to everyone", "Ada Admin set the Decision log to PMs and admins only",
        "Ada Admin set the Status report to PMs and admins only", "Ada Admin set the Objectives to PMs and admins only", "Ada Admin set the Scrum poker to PMs and admins only"]);
    },

    async test_6_time_off_is_the_pms_and_velocity_too() {
      expect(await call(MO, "GET", "/api/timeoff")).toEqual([403, { error: "Only PMs and admins can see time off balances" }]);
      expect((await call(MO, "GET", "/api/velocity?team=1"))[0]).toBe(403);
      // What the member's own tabs use stays open.
      for (const path of ["/api/sprints", "/api/ooo"]) expect([path, (await call(MO, "GET", path))[0]]).toEqual([path, 200]);
      expect((await call(PAT, "GET", "/api/timeoff"))[0]).toBe(200);
    },

    async test_7_the_newer_team_tools_the_same_way() {
      await as(ADA, "PATCH", "/api/modules/health", { on: true });
      const say: Record<string, string> = { standup: "Standup", ideas: "Ideas", health: "the Health check", retros: "Retrospectives" };
      // Every path of each, read or write, is refused to a member at PMs and admins only, and never to the PM.
      const paths: [string, string, string, Json?][] = [["standup", "GET", "/api/standups"], ["standup", "POST", "/api/standups", { yesterday: "x" }],
        ["ideas", "GET", "/api/ideas"], ["ideas", "POST", "/api/ideas", { title: "x" }], ["health", "GET", "/api/pulse"], ["health", "POST", "/api/pulse/rounds", {}],
        ["retros", "GET", "/api/retros"], ["retros", "POST", "/api/retros", { name: "x" }]];
      for (const id of Object.keys(say)) await as(ADA, "PATCH", `/api/modules/${id}`, { access: "pm" });
      for (const [id, method, path, body] of paths) {
        expect([path, method, ...await call(MO, method, path, body)]).toEqual([path, method, 403, { error: `Only PMs and admins can use ${say[id]}` }]);
      }
      for (const [, , path] of paths.filter(x => x[1] === "GET")) expect([path, (await call(PAT, "GET", path))[0]]).not.toEqual([path, 403]);
      for (const id of Object.keys(say)) await as(ADA, "PATCH", `/api/modules/${id}`, { access: "all" });
      // admins see who changed it in the audit log too, in the Settings choice's words
      expect((await as(ADA, "GET", "/api/audit?action=module_access")).entries[0]).toMatchObject({ action: "module_access", target: "Retrospectives", before: "PMs and admins only", after: "Everyone" });
    },
  }, test);
});
