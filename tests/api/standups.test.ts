// StandupsTest: Standup (#386) with demo sign-in's sample people: one check-in per person per day seen by their team,
// who hasn't checked in, live polling by revision, history per person and team, a blocker raised as a RAID issue in a
// plan the person can edit (linked to the items it links), and the module can be turned off.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, type Json } from "./helpers";

describe("StandupsTest", () => {
  const { call, as } = demoServer();
  let pid = "", day = "", mine: Json;

  inOrder({
    async test_1_check_in_and_see_the_team() {
      day = (await as(MO, "GET", "/api/health")).today;
      const empty = await as(MO, "GET", "/api/standups");
      expect([empty.day, empty.team, empty.entries]).toEqual([day, (await as(MO, "GET", "/api/me")).team.name, []]);
      expect(empty.waiting.map((p: Json) => p.name)).toEqual(expect.arrayContaining(["Ada Admin", "Mo Member", "Pat Manager", "Sam Member"]));
      expect(await call(MO, "PUT", `/api/standups/${day}`, { yesterday: " " })).toEqual([400, { error: "Say what you did, what you'll do or what's in your way" }]);
      expect((await call(MO, "PUT", `/api/standups/${day}`, { today: "x", mood: 6 }))[0]).toBe(400);
      expect(await call(MO, "PUT", "/api/standups/2999-01-01", { today: "x" })).toEqual([400, { error: "That day hasn't come yet" }]);
      expect(await call(MO, "PUT", "/api/standups/2000-01-01", { today: "x" })).toEqual([400, { error: "Check-ins can be written up to 7 days back" }]);
      pid = (await as(MO, "POST", "/api/plans", { name: "Standup plan", data: plan() })).id;
      const [code, e] = await call(MO, "PUT", `/api/standups/${day}`, { yesterday: "Wrote tests", today: "Ship it", mood: 4,
        blockers: [{ text: "Waiting on [[item:t1]] review", plan: pid, links: { "item:t1": "Task" } }, { text: " " }] });
      expect(code).toBe(201);
      expect(e).toMatchObject({ name: "Mo Member", mine: true, yesterday: "Wrote tests", today: "Ship it", mood: 4 });
      expect(e.blockers).toEqual([{ id: expect.any(String), text: "Waiting on [[item:t1]] review", plan: pid, links: { "item:t1": "Task" }, raid: null }]);
      mine = e;
      // Writing again rewrites the same check-in.
      expect((await call(MO, "PUT", `/api/standups/${day}`, { ...e, mood: 3 }))[0]).toBe(200);
      const sam = await as(SAM, "GET", "/api/standups");
      expect(sam.entries.map((x: Json) => [x.name, x.mood, x.mine])).toEqual([["Mo Member", 3, false]]);
      expect(sam.waiting.map((p: Json) => p.name)).not.toContain("Mo Member");
      // Nia, on no team, sees people on no team, and not Mo's team.
      expect((await as(NIA, "GET", "/api/standups")).entries).toEqual([]);
      const team = sam.team_id;
      expect(await call(NIA, "GET", `/api/standups?team=${team}`)).toEqual([404, { error: "Team not found" }]);
      // People on no team see each other's check-ins; others (but admins) don't.
      await as(NIA, "PUT", `/api/standups/${day}`, { today: "Onboarding" });
      expect((await as(NIA, "GET", "/api/standups")).entries.map((x: Json) => x.today)).toEqual(["Onboarding"]);
      expect((await as(ADA, "GET", "/api/standups?team=none")).entries.length).toBe(1);
      // On a team, its PM included, "none" is not found, for the day and for its history (#672).
      for (const who of [MO, PAT]) for (const path of ["", "/history"]) expect([who, path, await call(who, "GET", `/api/standups${path}?team=none`)]).toEqual([who, path, [404, { error: "Team not found" }]]);
      for (const who of [ADA, NIA]) expect([who, (await call(who, "GET", "/api/standups/history?team=none"))[0]]).toEqual([who, 200]);
      const nia = (await as(NIA, "GET", "/api/me")).person.id;
      expect(await call(MO, "GET", `/api/standups/history?person=${nia}`)).toEqual([404, { error: "Person not found" }]);
    },

    async test_2_polls_answer_unchanged_until_a_check_in_changes() {
      const r = (await as(SAM, "GET", "/api/standups")).rev;
      expect(await as(SAM, "GET", `/api/standups?rev=${r}`)).toEqual({ rev: r, unchanged: true });
      await as(SAM, "PUT", `/api/standups/${day}`, { today: "Pair with Mo" });
      expect((await as(SAM, "GET", `/api/standups?rev=${r}`)).entries.length).toBe(2);
    },

    async test_3_history_per_person_and_team() {
      const me = (await as(MO, "GET", "/api/me")).person.id;
      expect((await as(SAM, "GET", `/api/standups/history?person=${me}`)).entries.map((x: Json) => [x.day, x.today])).toEqual([[day, "Ship it"]]);
      expect((await as(PAT, "GET", "/api/standups/history")).entries.map((x: Json) => x.name)).toEqual(["Mo Member", "Sam Member"]);
      expect(await call(NIA, "GET", `/api/standups/history?person=${me}`)).toEqual([404, { error: "Person not found" }]);
    },

    async test_4_a_blocker_becomes_an_issue_in_a_plan_you_can_edit() {
      const url = `/api/standups/${mine.id}/blockers/${mine.blockers[0].id}/raid`;
      expect(await call(NIA, "POST", url, { plan: pid })).toEqual([404, { error: "Check-in not found" }]);
      expect(await call(SAM, "POST", `/api/standups/${mine.id}/blockers/nope/raid`, { plan: pid })).toEqual([404, { error: "Blocker not found" }]);
      // A plan Sam can only view: no issue from Sam.
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: (await as(SAM, "GET", "/api/me")).person.id, level: "view" }] });
      expect(await call(SAM, "POST", url, { plan: pid })).toEqual([403, { error: "You can only view this plan; ask one of its managers for edit access" }]);
      const e = await as(PAT, "GET", "/api/standups").then((d: Json) => d.entries.find((x: Json) => x.mine === false && x.name === "Mo Member"));
      expect([e.blockers[0].plan, e.blockers[0].links]).toEqual([null, {}]);
      const r = await as(MO, "POST", url, { plan: pid });
      expect(r.blockers[0].raid).toEqual({ plan: pid, plan_name: "Standup plan", id: expect.stringMatching(/^standup-/), gone: false, status: "open" });
      const raid = (await as(MO, "GET", `/api/plans/${pid}`)).data.raid;
      expect(raid).toEqual([{ id: r.blockers[0].raid.id, type: "issue", title: "Waiting on Task review", owner: "Mo Member", due: "", impact: "", likelihood: "",
        status: "open", notes: `Raised from Mo Member's standup on ${day}.`, items: ["t1"] }]);
      expect(await call(MO, "POST", url, { plan: pid })).toEqual([409, { error: "That blocker is already an issue" }]);
      // Rewriting the check-in with the blocker's id keeps its issue.
      const again = await as(MO, "PUT", `/api/standups/${day}`, { today: "Ship it", blockers: [{ id: mine.blockers[0].id, text: "Still waiting" }] });
      expect(again.blockers[0].raid.id).toBe(r.blockers[0].raid.id);
      expect(await call(MO, "POST", url, { plan: pid })).toEqual([409, { error: "That blocker is already an issue" }]);
      expect((await as(MO, "GET", `/api/plans/${pid}`)).data.raid.length).toBe(1);
    },

    async test_5_delete_and_module_off() {
      expect((await as(SAM, "DELETE", `/api/standups/${day}`)).deleted).toEqual(expect.any(String));
      expect(await call(SAM, "DELETE", `/api/standups/${day}`)).toEqual([404, { error: "No check-in that day" }]);
      await as(ADA, "PATCH", "/api/modules/standup", { on: false });
      expect(await call(MO, "GET", "/api/standups")).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/standup", { on: true });
      expect((await as(MO, "GET", "/api/standups")).entries.length).toBe(1);
    },
  }, test);
});
