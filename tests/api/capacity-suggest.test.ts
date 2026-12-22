// CapacitySuggestTest: part-time capacity and suggested planned SP (#204) with demo sign-in's sample team: a default
// capacity % per person that only the PM and admins see and set, and the Capacity table's rate and days that the
// page's suggestions come from, which change nothing by themselves.
import { describe, expect, test } from "bun:test";
import { perDay } from "../../shared/capacity";
import { ADA, demoServer, inOrder, MO, PAT, SAM, today, type Json } from "./helpers";

describe("CapacitySuggestTest", () => {
  const id: Record<string, number> = {};
  const { call, as } = demoServer();
  const person = async (who: string, login: string) => (await as(who, "GET", "/api/people")).find((p: Json) => p.login === login);

  inOrder({
    async test_1_capacity_is_for_the_pm_and_admins() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      expect((await person(PAT, SAM)).capacity_pct).toBe(100);
      expect("capacity_pct" in (await person(MO, SAM))).toBe(false);
      const sam = await person(PAT, SAM);
      expect((await as(PAT, "PATCH", `/api/people/${id[SAM]}`, { capacity_pct: 80, rev: sam.rev })).capacity_pct).toBe(80);
      for (const [who, body, code, error] of [[MO, { capacity_pct: 50 }, 403, "Only an admin or the team's PM can change someone's capacity"],
        [PAT, { capacity_pct: 0 }, 400, "capacity_pct must be a whole percent from 1 to 100"], [PAT, { capacity_pct: 80.5 }, 400, "capacity_pct must be a whole percent from 1 to 100"]] as const) {
        const [c, r] = await call(who, "PATCH", `/api/people/${who === MO ? id[MO] : id[SAM]}`, body);
        expect([c, r.error]).toEqual([code, error]);
      }
      const team = (await as(PAT, "GET", "/api/me")).team.id;
      expect((await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`))[0].summary).toBe("Pat Manager set Sam Member's capacity to 80%");
    },

    async test_2_the_table_carries_days_capacity_and_the_rate() {
      const list = (await as(PAT, "GET", "/api/sprints")).sprints, day = today();
      const next = list.find((s: Json) => s.start > day);
      const t = await as(PAT, "GET", `/api/capacity?sprint=${next.id}`);
      const sam = t.rows.find((r: Json) => r.person_id === id[SAM]);
      expect([sam.capacity_pct, sam.days]).toEqual([80, next.workdays - sam.ooo_days]);
      // the rate: the last 3 ended sprints with completed SP, each person's days weighed by capacity
      const ended = list.filter((s: Json) => s.end < day && s.totals.completed_n > 0).slice(-3);
      const rows = (await Promise.all(ended.map((s: Json) => as(PAT, "GET", `/api/capacity?sprint=${s.id}`)))).flatMap((x: Json) => x.rows);
      expect(t.sp_per_day).toBeCloseTo(perDay(rows)!);
      expect(t.sp_per_day).toBeGreaterThan(0);
      // a member sees neither, and looking changed no plan
      const m = await as(MO, "GET", `/api/capacity?sprint=${next.id}`);
      expect(["sp_per_day" in m, "capacity_pct" in m.rows[0]]).toEqual([false, false]);
      expect(m.rows.map((r: Json) => r.planned_sp)).toEqual(t.rows.map((r: Json) => r.planned_sp));
    },
  }, test);
});
