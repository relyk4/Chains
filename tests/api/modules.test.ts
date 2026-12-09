// ModulesTest: modules (#181) with demo sign-in's sample people: an admin switches the Calendar off and on, others
// can't, its API and feed changes go while it's off, its data stays, and --modules-off locks it off.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, removeDir, request, runServer, startServer, stopServer, tempDir, type Json } from "./helpers";

const CAL = { id: "calendar", name: "Calendar", description: expect.any(String), options: [
  { id: "half_day_pto", name: "Allow half-day PTO", on: false }, { id: "owner_out", name: "Flag tasks whose owner is out", on: true }] };
const POKER = { id: "poker", name: "Scrum poker", description: expect.any(String), options: [], on: true, locked: false };
const RETROS = { id: "retros", name: "Retrospectives", description: expect.any(String), options: [], on: true, locked: false };
const OBJ = { id: "objectives", name: "Objectives", description: expect.any(String), options: [], locked: false, needs: "calendar" };
const DEC = { id: "decisions", name: "Decision log", description: expect.any(String), options: [], on: true, locked: false };
const RAID = { id: "raid", name: "Risks & issues", description: expect.any(String), options: [], on: true, locked: false };
const REP = { id: "reports", name: "Status report", description: expect.any(String), options: [], on: true, locked: false };
const STAND = { id: "standup", name: "Standup", description: expect.any(String), options: [], on: true, locked: false };
const HEALTH = { id: "health", name: "Health check", description: expect.any(String), options: [], on: false, locked: false };
const IDEAS = { id: "ideas", name: "Ideas", description: expect.any(String), options: [], on: true, locked: false };

describe("ModulesTest", () => {
  const { call, as, seq } = demoServer();
  let ooo: Json;

  inOrder({
    async test_1_on_by_default_for_everyone() {
      expect((await as(MO, "GET", "/api/me")).modules).toEqual([{ ...CAL, on: true, locked: false }, POKER, RETROS, { ...OBJ, on: true }, DEC, RAID, REP, STAND, HEALTH, IDEAS]);
      expect(await as(MO, "GET", "/api/modules")).toEqual([{ ...CAL, on: true, locked: false }, POKER, RETROS, { ...OBJ, on: true }, DEC, RAID, REP, STAND, HEALTH, IDEAS]);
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
      expect((await request(srv.port, "GET", "/api/modules", undefined, h))[1]).toEqual([{ ...CAL, on: false, locked: true }, POKER, RETROS, { ...OBJ, on: false }, DEC, RAID, REP, STAND, HEALTH, IDEAS]);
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
