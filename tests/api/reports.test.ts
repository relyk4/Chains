// Saved status reports (#332): saved per plan with the newest version, listed newest first, read back unchanged after
// the plan changes; off (an admin's switch or --modules-off) they answer 404 and are kept.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, plan, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

const DATA = { report: { title: "Test plan", asof: "2030-01-10", finished: [{ id: "t1", name: "Task" }] }, since: null };
const META = { id: expect.any(Number), ts: expect.any(Number), user: expect.any(String), rag: "amber", since_vid: null, at_vid: expect.any(Number) };

describe("ReportsTest", () => {
  const { call, as } = demoServer();
  let pid = "", rid = 0, vid = 0;

  inOrder({
    async test_1_save_list_and_read_back() {
      const p = await as(MO, "POST", "/api/plans", { name: "Reported", data: plan() });
      pid = p.id;
      expect(await as(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([]);
      vid = (await as(MO, "GET", `/api/plans/${pid}/versions`))[0].id;
      const m = await as(MO, "POST", `/api/plans/${pid}/reports`, { rag: "amber", summary: "  On track, one slip.  ", data: DATA });
      expect(m).toEqual({ ...META, at_vid: vid, user: "Mo Member" });
      rid = m.id;
      expect(await as(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([m]);
      expect(await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).toEqual({ ...m, summary: "On track, one slip.", data: DATA });
    },

    async test_2_unchanged_after_the_plan_changes() {
      const p = await as(MO, "GET", `/api/plans/${pid}`);
      await as(MO, "PUT", `/api/plans/${pid}`, { data: plan("Renamed", "done"), base_rev: p.rev });
      expect((await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).data).toEqual(DATA);
      const next = await as(MO, "POST", `/api/plans/${pid}/reports`, { rag: "green", since_vid: vid, data: DATA });
      expect(next.at_vid).toBeGreaterThan(vid);
      expect((await as(MO, "GET", `/api/plans/${pid}/reports`)).map((r: Json) => r.id)).toEqual([next.id, rid]);
    },

    async test_3_bad_bodies_and_missing_ones() {
      const url = `/api/plans/${pid}/reports`;
      expect(await call(MO, "POST", url, { rag: "blue", data: DATA })).toEqual([400, { error: "rag must be red, amber or green" }]);
      expect(await call(MO, "POST", url, { rag: "red", data: [] })).toEqual([400, { error: "data must be an object" }]);
      expect(await call(MO, "POST", url, { rag: "red", summary: 3, data: DATA })).toEqual([400, { error: "summary must be text" }]);
      expect(await call(MO, "POST", url, { rag: "red", since_vid: "x", data: DATA })).toEqual([400, { error: "since_vid must be a whole number" }]);
      expect(await call(MO, "GET", url + "/99999")).toEqual([404, { error: "Report not found" }]);
      expect(await call(MO, "GET", "/api/plans/nope/reports")).toEqual([404, { error: "Plan not found" }]);
    },

    async test_4_off_answers_404_and_keeps_them() {
      await as(ADA, "PATCH", "/api/modules/reports", { on: false });
      try {
        expect(await call(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "POST", `/api/plans/${pid}/reports`, { rag: "red", data: DATA })).toEqual([404, { error: "Unknown endpoint" }]);
      } finally { await as(ADA, "PATCH", "/api/modules/reports", { on: true }) }
      expect((await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).data).toEqual(DATA);
    },
  }, test);

  test("modules_off_locks_reports_without_a_sign_in", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp, [], { PLANNER_MODULES_OFF: "reports" });
    try {
      expect((await request(srv.port, "GET", "/api/me"))[1].locked).toEqual(["reports"]);
      const [, p] = await request(srv.port, "POST", "/api/plans", { name: "Locked", data: plan() });
      expect(await request(srv.port, "GET", `/api/plans/${p.id}/reports`)).toEqual([404, { error: "Unknown endpoint" }]);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });
});
