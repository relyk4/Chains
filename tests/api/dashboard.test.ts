// DashboardTest: team dashboards (#410): pinned charts per team; whoever sees the team reads them, its PM or an admin
// changes them, and a pin of a plan someone can't view is left out of what they get and kept when they save.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, type Json } from "./helpers";

describe("DashboardTest", () => {
  const { call, as } = demoServer();
  let team = 0, open = "", hid = "";

  inOrder({
    async test_1_empty_and_who_reads_it() {
      team = (await as(ADA, "GET", "/api/me")).team.id;
      open = (await as(MO, "POST", "/api/plans", { name: "Open", data: plan("Open") })).id;
      hid = (await as(ADA, "POST", "/api/plans", { name: "Hush", data: plan("Hush") })).id;
      await as(ADA, "PUT", `/api/plans/${hid}/access`, { restricted: true, grants: [] });
      expect(await as(SAM, "GET", "/api/dashboard")).toMatchObject({ team_id: team, can_edit: false, pins: [], max: 12 });
      expect(await call(NIA, "GET", "/api/dashboard")).toEqual([400, { error: "Pick a team" }]);
      expect(await call(NIA, "GET", `/api/dashboard?team=${team}`)).toEqual([404, { error: "Team not found" }]);
    },

    async test_2_the_pm_pins_charts() {
      expect((await call(SAM, "PUT", "/api/dashboard", { pins: [] }))[0]).toBe(403);
      expect(await call(PAT, "PUT", "/api/dashboard", { pins: [{ kind: "pie" }] })).toEqual([400, { error: "Each pin's kind is one of velocity, burndown, flow, progress" }]);
      expect(await call(PAT, "PUT", "/api/dashboard", { pins: [{ kind: "flow", plan: hid }] })).toEqual([404, { error: "Plan not found" }]);
      expect((await call(PAT, "PUT", "/api/dashboard", { pins: Array(13).fill({ kind: "velocity" }) }))[0]).toBe(400);
      const d = await as(PAT, "PUT", "/api/dashboard", { pins: [{ kind: "velocity", plan: open }, { kind: "burndown", plan: open }] });
      expect(d.pins.map((p: Json) => [p.kind, p.plan, p.plan_name])).toEqual([["velocity", null, null], ["burndown", open, "Open"]]);
      expect(new Set(d.pins.map((p: Json) => p.id)).size).toBe(2);
      // each with its size and settings (#684): the usual ones when left out, and nothing a widget doesn't have
      expect(d.pins.map((p: Json) => [p.w, p.tall])).toEqual([[2, false], [2, false]]);
      const [, b] = d.pins, set = await as(PAT, "PUT", "/api/dashboard", { pins: [d.pins[0], { ...b, w: 3, tall: true, title: "Left to do", unit: "count", weeks: 12, x: 1 }] });
      expect((await as(SAM, "GET", "/api/dashboard")).pins).toEqual(set.pins);
      expect(set.pins[1]).toEqual({ id: b.id, kind: "burndown", plan: open, plan_name: "Open", w: 3, tall: true, title: "Left to do", unit: "count" });
    },

    async test_3_a_hidden_plans_pin_is_neither_shown_nor_lost() {
      const mine = (await as(PAT, "GET", "/api/dashboard")).pins;
      await as(ADA, "PUT", `/api/dashboard?team=${team}`, { pins: [...mine, { kind: "flow", plan: hid }] });
      expect((await as(ADA, "GET", `/api/dashboard?team=${team}`)).pins).toHaveLength(3);
      expect((await as(PAT, "GET", "/api/dashboard")).pins.map((p: Json) => p.kind)).toEqual(["velocity", "burndown"]);
      await as(PAT, "PUT", "/api/dashboard", { pins: [mine[1]] });
      expect((await as(ADA, "GET", `/api/dashboard?team=${team}`)).pins.map((p: Json) => [p.id === mine[1].id, p.kind])).toEqual([[true, "burndown"], [false, "flow"]]);
      // nothing of the hidden pin reaches Pat: not its plan nor a count
      const pat = await as(PAT, "GET", "/api/dashboard");
      expect([pat.pins.length, JSON.stringify(pat).includes(hid)]).toEqual([1, false]);
      // once its plan is deleted, the next save drops it
      await as(ADA, "PATCH", `/api/plans/${hid}`, { archived: true });
      await as(ADA, "DELETE", `/api/plans/${hid}`);
      await as(PAT, "PUT", "/api/dashboard", { pins: [mine[1]] });
      expect((await as(ADA, "GET", `/api/dashboard?team=${team}`)).pins.map((p: Json) => p.kind)).toEqual(["burndown"]);
    },

    async test_4_each_person_keeps_their_own_layout() {
      const url = `/api/dashboard/layout?team=${team}`, w = { id: "w1", kind: "flow", plan: open, w: 3, tall: true, weeks: 8, title: " Flow " };
      expect(await as(SAM, "GET", url)).toEqual({ team_id: team, widgets: null });
      // checked as the page checks it: unknown fields and widgets dropped, the title trimmed
      const got = await as(SAM, "PUT", url, { widgets: [w, { id: "w2", kind: "pie" }, { id: "w3", kind: "velocity", plan: open, unit: "sp" }] });
      expect(got).toEqual({ team_id: team, widgets: [{ id: "w1", kind: "flow", plan: open, w: 3, tall: true, weeks: 8, title: "Flow" }, { id: "w3", kind: "velocity", plan: null, w: 2, tall: false }] });
      expect(await as(SAM, "GET", url)).toEqual(got);
      // only their own: Mo, on the same team, still has none
      expect(await as(MO, "GET", url)).toEqual({ team_id: team, widgets: null });
      const bad: [number, Json] = [400, { error: "widgets must be null or a list of at most 12 widgets with different ids" }];
      expect(await call(SAM, "PUT", url, { widgets: "x" })).toEqual(bad);
      expect(await call(SAM, "PUT", url, { widgets: [w, w] })).toEqual(bad);
      expect(await call(SAM, "PUT", url, { widgets: Array.from({ length: 13 }, (_, i) => ({ ...w, id: "w" + i })) })).toEqual(bad);
      expect(await call(NIA, "GET", url)).toEqual([404, { error: "Team not found" }]);
      expect(await call(SAM, "PUT", url, { widgets: [{ ...w, title: "x".repeat(17000) }] })).toEqual([413, { error: "That layout is too large" }]);
      expect(await as(SAM, "PUT", url, { widgets: null })).toEqual({ team_id: team, widgets: null });
      expect(await as(SAM, "GET", url)).toEqual({ team_id: team, widgets: null });
      expect(await call(SAM, "GET", "/api/dashboard/other")).toEqual([404, { error: "Unknown endpoint" }]);
    },
  }, test);
});
