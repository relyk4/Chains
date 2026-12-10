// OooTest: the shared OOO calendar (#103) with demo sign-in's sample people: who sees and changes whose OOO, the
// change log and revisions (#135), and the sample OOO.
import { describe, expect, test } from "bun:test";
import { holidays, isWorkday } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, NIA, PAT, removeDir, request, SAM, startServer, stopServer, tempDir, type Json } from "./helpers";

describe("OooTest", () => {
  const id: Record<string, number> = {};
  let dp = 0, web = 0, mine = 0;

  const { call, as, seq } = demoServer();
  const RANGE = "from=2030-01-01&to=2030-12-31";

  inOrder({
    async test_1_sample_ooo_and_who_is_out_today() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      dp = (await as(ADA, "GET", "/api/me")).team.id;
      const h = await as(MO, "GET", "/api/health");
      const r = await as(MO, "GET", `/api/ooo?from=${h.today}&to=${h.today}`);
      // Sam's sample starts today: out only when today is a working day (#207: a PTO or Holiday day today).
      const out = isWorkday(h.today, holidays(+h.today.slice(0, 4)).map(x => x.date)) ? 1 : 0;
      expect([r.team_id, r.today, r.out_today]).toEqual([dp, h.today, out]);
      expect(r.ooo.map((o: Json) => [o.person_id, o.start, o.note])).toEqual([[id[SAM], h.today, "Training"]]);
      // a row per member of the team; a member may edit only their own
      expect(r.people.map((p: Json) => [p.name, p.can_edit])).toEqual([["Ada Admin", false], ["Mo Member", true], ["Pat Manager", false], ["Sam Member", false]]);
      expect((await as(PAT, "GET", "/api/ooo")).people.every((p: Json) => p.can_edit)).toBe(true);
    },

    async test_2_members_add_and_change_their_own() {
      const s = await seq();
      const o = await as(MO, "POST", "/api/ooo", { start: "2030-03-04", end: "2030-03-08", note: "  Vacation " });
      expect(o).toMatchObject({ person_id: id[MO], start: "2030-03-04", end: "2030-03-08", note: "Vacation", rev: 1 });
      mine = o.id;
      const e = await as(MO, "PATCH", `/api/ooo/${mine}`, { end: "2030-03-06", rev: 1 });
      expect([e.start, e.end, e.note, e.rev]).toEqual(["2030-03-04", "2030-03-06", "Vacation", 2]);
      expect(await seq()).toBe(s + 2);
      const r = await as(SAM, "GET", `/api/ooo?${RANGE}`);
      expect(r.ooo.map((o: Json) => o.id)).toEqual([mine]);
    },

    async test_3_members_cannot_change_someone_elses() {
      const s = await seq();
      const [c1, r1] = await call(SAM, "POST", "/api/ooo", { person_id: id[MO], start: "2030-04-01", end: "2030-04-01" });
      expect([c1, r1.error]).toEqual([403, "Only an admin, the team's PM or the person themselves can change their OOO"]);
      expect((await call(SAM, "PATCH", `/api/ooo/${mine}`, { note: "x" }))[0]).toBe(403);
      expect((await call(SAM, "DELETE", `/api/ooo/${mine}`, {}))[0]).toBe(403);
      expect(await seq()).toBe(s);
    },

    async test_4_the_pm_and_an_admin_change_anyones_in_the_team() {
      const o = await as(PAT, "POST", "/api/ooo", { person_id: id[SAM], start: "2030-05-01", end: "2030-05-01", note: "Sick" });
      await as(PAT, "PATCH", `/api/ooo/${o.id}`, { note: "Out sick" });
      await as(ADA, "DELETE", `/api/ooo/${o.id}`, {});
      const h = await as(PAT, "GET", `/api/team/history?team=${dp}&limit=3`);
      expect(h.map((c: Json) => c.summary)).toEqual([
        "Ada Admin removed Sam Member's time off May 1, 2030 (Out sick)",
        "Pat Manager changed Sam Member's time off from May 1, 2030 (Sick) to May 1, 2030 (Out sick)",
        "Pat Manager marked Sam Member out May 1, 2030 (Sick): 1 PTO day",
      ]);
      const own = await as(PAT, "GET", `/api/team/history?team=${dp}&limit=10`);
      expect(own.some((c: Json) => c.summary === "Mo Member marked themselves out Mar 4 to 8, 2030 (Vacation): 5 PTO days")).toBe(true);
    },

    async test_5_people_only_see_their_own_team() {
      web = (await as(ADA, "POST", "/api/teams", { name: "Web" })).id;
      await as(ADA, "PATCH", `/api/people/${id[SAM]}`, { team_id: web, role: "pm" });
      // Sam, now the PM of Web, can't see or change Data platform's OOO
      const r = await as(SAM, "GET", `/api/ooo?${RANGE}`);
      expect([r.team_id, r.people.map((p: Json) => p.name), r.ooo]).toEqual([web, ["Sam Member"], []]);
      expect((await call(SAM, "GET", `/api/ooo?team=${dp}`))[0]).toBe(403);
      expect((await call(SAM, "PATCH", `/api/ooo/${mine}`, { note: "x" }))[0]).toBe(404);
      expect((await call(SAM, "POST", "/api/ooo", { person_id: id[MO], start: "2030-04-01", end: "2030-04-01" }))[0]).toBe(403);
      // nor is told about their changes
      const s = await seq();
      await as(MO, "PATCH", `/api/ooo/${mine}`, { note: "Holiday" });
      expect((await as(SAM, "GET", `/api/team/changes?since=${s}`)).changes).toEqual([]);
      expect((await as(PAT, "GET", `/api/team/changes?since=${s}`)).changes.map((c: Json) => c.kind)).toEqual(["ooo"]);
      // an admin may look at any team
      expect((await as(ADA, "GET", `/api/ooo?team=${web}`)).team_id).toBe(web);
      // someone with no team sees only themselves
      expect((await as(NIA, "GET", "/api/ooo")).people.map((p: Json) => p.name)).toEqual(["Nia Newcomer"]);
      const nia = await as(NIA, "POST", "/api/ooo", { start: "2030-06-03", end: "2030-06-03" });
      // with no team, Nia still hears of an admin's change to her own OOO
      const s2 = await seq();
      await as(ADA, "PATCH", `/api/ooo/${nia.id}`, { note: "Sick" });
      expect((await as(NIA, "GET", `/api/team/changes?since=${s2}`)).changes.map((c: Json) => c.kind)).toEqual(["ooo"]);
      // "out today" counts the asker's own team, whichever team an admin is looking at: Sam (out today) is in Web now
      const day = (await as(ADA, "GET", "/api/health")).today;
      expect((await as(ADA, "GET", `/api/ooo?team=${web}&from=${day}&to=${day}`)).out_today).toBe(0);
      expect((await as(SAM, "GET", `/api/ooo?from=${day}&to=${day}`)).out_today).toBe(isWorkday(day, holidays(+day.slice(0, 4)).map(x => x.date)) ? 1 : 0);
    },

    async test_6_a_stale_rev_gets_409_with_the_current_record() {
      const cur = (await as(MO, "GET", `/api/ooo?${RANGE}`)).ooo.find((o: Json) => o.id === mine);
      const [code, r] = await call(PAT, "PATCH", `/api/ooo/${mine}`, { note: "Old", rev: cur.rev - 1 });
      expect([code, r.error, r.updated_by, r.current.note, r.current.rev]).toEqual([409, "conflict", "Mo Member", "Holiday", cur.rev]);
      expect((await call(PAT, "DELETE", `/api/ooo/${mine}`, { rev: cur.rev - 1 }))[0]).toBe(409);
    },

    async test_7_bad_input() {
      const bad = async (b: Json, msg: string) => expect(await call(MO, "POST", "/api/ooo", b)).toEqual([400, { error: msg }]);
      await bad({ start: "2030-02-30", end: "2030-03-01" }, "start must be a date, YYYY-MM-DD");
      await bad({ start: "2030-03-02", end: "2030-03-01" }, "end can't be before start");
      await bad({ start: "2030-01-01", end: "2031-01-02" }, "OOO can cover at most 366 days");
      await bad({ start: "2030-03-05", end: "2030-03-10" }, "That overlaps OOO already marked from 2030-03-04 to 2030-03-06");
      await bad({ start: "2030-07-01", end: "2030-07-01", note: 5 }, "note must be text");
      expect((await call(MO, "POST", "/api/ooo", { person_id: 9999, start: "2030-07-01", end: "2030-07-01" }))[0]).toBe(404);
      expect((await call(MO, "GET", "/api/ooo?from=2030-02-01&to=2030-01-01"))[0]).toBe(400);
    },

    async test_8_a_type_per_day() {
      // Thu Jan 10 to Wed Jan 16, 2030: OOO for part of Thursday, Holiday on Wednesday, PTO on the rest; no weekend.
      const ooo = { day: "2030-01-10", type: "ooo", from: "13:00", to: "15:30" };
      const o = await as(MO, "POST", "/api/ooo", { start: "2030-01-10", end: "2030-01-16", note: "Family", days: [ooo, { day: "2030-01-16", type: "holiday" }] });
      const types = (x: Json) => x.days.map((d: Json) => `${d.day.slice(8)} ${d.type}${d.from ? ` ${d.from}-${d.to}` : ""}`);
      expect(types(o)).toEqual(["10 ooo 13:00-15:30", "11 pto", "14 pto", "15 pto", "16 holiday"]);
      expect((await as(PAT, "GET", `/api/team/history?team=${dp}&limit=1`))[0].summary).toBe("Mo Member marked themselves out Jan 10 to 16, 2030 (Family): 3 PTO days, 1 Holiday, 2.5 h OOO");
      // Moving it a week keeps each day's type; a longer end gives the new day the nearest day's type.
      const m = await as(MO, "PATCH", `/api/ooo/${o.id}`, { start: "2030-01-17", end: "2030-01-23", rev: o.rev });
      expect(types(m)).toEqual(["17 ooo 13:00-15:30", "18 pto", "22 pto", "23 holiday"]); // Jan 21 is MLK Day
      const r = await as(MO, "PATCH", `/api/ooo/${o.id}`, { end: "2030-01-24", rev: m.rev });
      expect(types(r).slice(-2)).toEqual(["23 holiday", "24 holiday"]);
      const bad = async (days: Json[], msg: string) => expect(await call(MO, "PATCH", `/api/ooo/${o.id}`, { days, rev: r.rev })).toEqual([400, { error: msg }]);
      await bad([{ day: "2030-01-19", type: "pto" }], "2030-01-19 isn't a working day of this entry");
      await bad([{ day: "2030-01-17", type: "ooo", from: "15:00", to: "13:00" }], "OOO's from must be before its to");
      await bad([{ day: "2030-01-17", type: "ooo", from: "13:10", to: "14:00" }], "OOO needs a from and a to time, HH:MM in 15-minute steps");
      await bad([{ day: "2030-01-17", type: "ooo" }], "OOO needs a from and a to time, HH:MM in 15-minute steps");
      await bad([{ day: "2030-01-17", type: "pto", from: "09:00", to: "12:00" }], "PTO is a whole day, with no times");
      await bad([{ day: "2030-01-17", type: "sick" }], 'type must be "ooo", "pto" or "holiday"');
      await bad([ooo, ooo].map(d => ({ ...d, day: "2030-01-17" })), "2030-01-17 is listed twice");
      // Only whole days off reduce capacity: part-day OOO doesn't (1 working day = 1 SP).
      const s = await as(PAT, "POST", "/api/sprints", { team_id: dp, name: "Types sprint", start: "2030-01-14", end: "2030-01-25" });
      // 9 working days (Mon 21 is Martin Luther King Jr. Day); Mo's planned SP is auto, so it follows
      const row = async () => (await as(PAT, "GET", `/api/capacity?sprint=${s.id}`)).rows.find((x: Json) => x.person_id === id[MO]);
      expect([(await row()).ooo_days, (await row()).available_sp, (await row()).planned_sp]).toEqual([4, 5, 5]); // Fri 18, Tue 22, Wed 23, Thu 24
      const all = await as(MO, "PATCH", `/api/ooo/${o.id}`, { days: [], type: "pto", rev: r.rev });
      expect([all.capacity.map((c: Json) => [c.from, c.to]), (await row()).ooo_days]).toEqual([[[5, 4]], 5]);
      await as(MO, "DELETE", `/api/ooo/${o.id}`, {});
      await as(PAT, "DELETE", `/api/sprints/${s.id}`, {});
    },
  }, test);

  test("without a sign-in there is no OOO", async () => {
    const t = tempDir();
    const s = await startServer(t);
    try {
      expect(await request(s.port, "GET", "/api/ooo")).toEqual([404, { error: "OOO needs a sign-in proxy (--trust-user-header)" }]);
    } finally {
      await stopServer(s);
      removeDir(t);
    }
  });
});
