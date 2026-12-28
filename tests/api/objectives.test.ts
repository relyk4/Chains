// ObjectivesTest: PI objectives (#331) with demo sign-in's sample team: the PM adds objectives with business value and
// linked plan items, members read them, predictability counts stretch in actual only, the live revision, the
// fist-of-five confidence vote (reasons for the PM only, closing it), export and restore, and the module switching
// off with the Calendar.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, SAM, type Json } from "./helpers";

describe("ObjectivesTest", () => {
  const { call, as } = demoServer();
  const refused = async (who: string, method: string, path: string, body: Json, code: number, error: string) => {
    const [c, r] = await call(who, method, path, body);
    expect([c, r.error]).toEqual([code, error]);
  };
  let pi = 0, team = 0, plan = "", a: Json, b: Json, rev = 0;

  inOrder({
    async test_1_an_empty_pi_section() {
      const list = await as(MO, "GET", "/api/pis");
      pi = list.pis[0].id; team = list.team_id;
      expect(await as(MO, "GET", `/api/objectives?pi=${pi}`)).toEqual({
        pi_id: pi, team_id: team, rev: 0, viewer: expect.any(String), can_edit: false, can_vote: true, objectives: [], predictability: { planned: 0, actual: 0, pct: null },
        vote: { open: true, count: 0, average: null, counts: [0, 0, 0, 0, 0], mine: null, ballots: [], reasons: [] },
      });
      expect((await as(PAT, "GET", `/api/objectives?pi=${pi}`)).can_edit).toBe(true);
      await refused(NIA, "GET", `/api/objectives?pi=${pi}`, undefined, 404, "PI not found");
      await refused(MO, "GET", "/api/objectives?pi=x", undefined, 400, "pi must be a PI id");
    },

    async test_2_the_pm_adds_objectives_with_linked_items() {
      plan = (await as(PAT, "POST", "/api/plans", { name: "Roadmap", data: { title: "Roadmap", items: [{ id: "t1", type: "task", name: "Build search" }] } })).id;
      a = await as(PAT, "POST", "/api/objectives", { pi_id: pi, title: "  Ship search ", planned_bv: 8, items: [{ plan, item: "t1" }, { plan, item: "t1" }, { plan, item: "gone" }] });
      expect(a).toEqual({ id: a.id, pi_id: pi, team_id: team, title: "Ship search", stretch: false, planned_bv: 8, actual_bv: null, rev: 1, key_results: [], items: [
        { plan, item: "t1", plan_name: "Roadmap", name: "Build search", type: "task" }, { plan, item: "gone", plan_name: "Roadmap", name: null, type: null }] });
      b = await as(PAT, "POST", "/api/objectives", { pi_id: pi, title: "Dark mode", stretch: true, planned_bv: 3, key_results: [{ name: " Themes shipped ", target: 4, current: 1 }] });
      expect(b.key_results).toEqual([{ name: "Themes shipped", target: 4, current: 1 }]);
      const s = await as(MO, "GET", `/api/objectives?pi=${pi}`);
      expect(s.objectives.map((o: Json) => o.title)).toEqual(["Ship search", "Dark mode"]);
      expect(s.rev).toBe(2);
      rev = s.rev;
      const h = await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager added the objective Dark mode to PI 1");
    },

    async test_3_bad_objectives_and_members_are_refused() {
      await refused(PAT, "POST", "/api/objectives", { pi_id: pi, title: " ", planned_bv: 5 }, 400, "An objective needs a title");
      await refused(PAT, "POST", "/api/objectives", { pi_id: pi, title: "X", planned_bv: 11 }, 400, "planned_bv must be a whole number from 1 to 10");
      await refused(PAT, "POST", "/api/objectives", { pi_id: pi, title: "X", planned_bv: 0 }, 400, "planned_bv must be a whole number from 1 to 10");
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { actual_bv: 2.5 }, 400, "actual_bv must be a whole number from 0 to 10, or null");
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { stretch: "yes" }, 400, "stretch must be true or false");
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { items: [{ plan: "nope", item: "t1" }] }, 400, "Plan nope not found");
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { items: [{ plan, item: "bad id" }] }, 400, "Each item needs a plan id and an item id");
      // key results (#407)
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { key_results: {} }, 400, "key_results must be a list of at most 10 {name, target, current}");
      await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { key_results: [{ name: " ", target: 1, current: 0 }] }, 400, "Each key result needs a name");
      for (const k of [{ target: 0, current: 0 }, { target: 5, current: -1 }, { target: "5", current: 0 }])
        await refused(PAT, "PATCH", `/api/objectives/${a.id}`, { key_results: [{ name: "X", ...k }] }, 400, "A key result's target is a number above 0 and its current value a number from 0");
      const msg = "Only an admin or the team's PM can change objectives";
      await refused(MO, "POST", "/api/objectives", { pi_id: pi, title: "Mine", planned_bv: 5 }, 403, msg);
      await refused(MO, "PATCH", `/api/objectives/${a.id}`, { actual_bv: 5 }, 403, msg);
      await refused(MO, "DELETE", `/api/objectives/${a.id}`, {}, 403, msg);
      await refused(NIA, "GET", `/api/objectives/${a.id}`, undefined, 404, "Objective not found");
      // a stale rev gets the objective as it is now
      await as(PAT, "PATCH", `/api/objectives/${a.id}`, { rev: 1, title: "Ship search v1" });
      const [c, r] = await call(ADA, "PATCH", `/api/objectives/${a.id}`, { rev: 1, title: "Old" });
      expect([c, r.error, r.rev, r.updated_by, r.current.title]).toEqual([409, "conflict", 2, "Pat Manager", "Ship search v1"]);
    },

    async test_4_predictability_counts_stretch_in_actual_only() {
      await as(PAT, "PATCH", `/api/objectives/${a.id}`, { actual_bv: 6 });
      expect((await as(MO, "GET", `/api/objectives?pi=${pi}`)).predictability).toEqual({ planned: 8, actual: 6, pct: 75 });
      await as(PAT, "PATCH", `/api/objectives/${b.id}`, { actual_bv: 3 });
      expect((await as(MO, "GET", `/api/objectives?pi=${pi}`)).predictability).toEqual({ planned: 8, actual: 9, pct: 113 });
      const h = await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager set the actual BV of Dark mode to 3 (PI 1)");
    },

    async test_5_the_revision_says_unchanged_until_something_changes() {
      const s = await as(MO, "GET", `/api/objectives?pi=${pi}`);
      expect(s.rev).toBeGreaterThan(rev);
      const q = `/api/objectives?pi=${pi}&rev=${s.rev}&viewer=${s.viewer}`;
      expect(await as(MO, "GET", q)).toEqual({ rev: s.rev, unchanged: true });
      // someone else asking with Mo's revision gets their own section
      expect((await as(PAT, "GET", q)).can_edit).toBe(true);
      await as(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 4 });
      expect((await as(MO, "GET", q)).rev).toBe(s.rev + 1);
    },

    async test_6_the_team_votes_and_everyone_sees_who_voted_what_and_why() {
      const mine = await as(SAM, "PUT", "/api/objectives/vote", { pi_id: pi, value: 1, reason: " Too much scope " });
      const sam = { person_id: expect.any(Number), name: "Sam Member", value: 1 }, mo = { person_id: expect.any(Number), name: "Mo Member", value: 4 };
      expect(mine.vote).toEqual({ open: true, count: 2, average: 2.5, counts: [1, 0, 0, 1, 0], mine: { value: 1, reason: "Too much scope" },
        ballots: [sam, mo], reasons: [{ ...sam, reason: "Too much scope" }] });
      // the vote isn't anonymous (#773): another member sees who voted what and why, as the PM does
      expect((await as(MO, "GET", `/api/objectives?pi=${pi}`)).vote).toMatchObject({ ballots: [sam, mo], reasons: [{ ...sam, reason: "Too much scope" }] });
      // a vote above 2 keeps no reason; changing it replaces the old one
      expect((await as(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 5, reason: "ignored" })).vote.mine).toEqual({ value: 5, reason: null });
      const pm = await as(PAT, "GET", `/api/objectives?pi=${pi}`);
      expect(pm.vote).toMatchObject({ count: 2, average: 3, counts: [1, 0, 0, 0, 1], mine: null, reasons: [{ person_id: expect.any(Number), name: "Sam Member", value: 1, reason: "Too much scope" }] });
      await refused(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 6 }, 400, "value must be a whole number from 1 to 5, or null");
      await refused(NIA, "PUT", "/api/objectives/vote", { pi_id: pi, value: 3 }, 404, "PI not found");
      const t = (await as(ADA, "POST", "/api/teams", { name: "Elsewhere" })).id, other = (await as(ADA, "POST", "/api/pis", { team_id: t, name: "E PI" })).id;
      await refused(ADA, "PUT", "/api/objectives/vote", { pi_id: other, value: 3 }, 403, "Only the PI's team can vote");
      // null takes a vote back
      expect((await as(SAM, "PUT", "/api/objectives/vote", { pi_id: pi, value: null })).vote).toMatchObject({ count: 1, mine: null });
      await as(SAM, "PUT", "/api/objectives/vote", { pi_id: pi, value: 2, reason: "Dependencies" });
    },

    async test_7_the_pm_closes_the_vote() {
      await refused(MO, "PATCH", "/api/objectives/vote", { pi_id: pi, open: false }, 403, "Only an admin or the team's PM can close the vote");
      expect((await as(PAT, "PATCH", "/api/objectives/vote", { pi_id: pi, open: false })).vote.open).toBe(false);
      await refused(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 3 }, 409, "The vote is closed");
      expect((await as(PAT, "PATCH", "/api/objectives/vote", { pi_id: pi, open: true })).vote.open).toBe(true);
      const r0 = (await as(PAT, "GET", `/api/objectives?pi=${pi}`)).rev;
      await as(PAT, "PATCH", "/api/objectives/vote", { pi_id: pi, open: false });
      expect((await as(PAT, "GET", `/api/objectives?pi=${pi}`)).rev).toBe(r0 + 1);
      const h = await as(PAT, "GET", `/api/team/history?team=${team}&limit=2`);
      expect(h.map((x: Json) => x.summary)).toEqual(["Pat Manager closed the confidence vote on PI 1", "Pat Manager reopened the confidence vote on PI 1"]);
    },

    async test_8_objectives_and_votes_travel_in_the_export_and_restore() {
      const td = (await as(ADA, "GET", "/api/export")).team_data;
      expect(td.pi_objectives).toEqual([
        { team: "Data platform", pi: "PI 1", title: "Ship search v1", stretch: false, planned_bv: 8, actual_bv: 6, items: [{ plan, item: "t1" }, { plan, item: "gone" }], key_results: [] },
        { team: "Data platform", pi: "PI 1", title: "Dark mode", stretch: true, planned_bv: 3, actual_bv: 3, items: [], key_results: [{ name: "Themes shipped", target: 4, current: 1 }] }]);
      expect(td.pi_votes).toEqual([{ team: "Data platform", pi: "PI 1", closed: true, ballots: [
        { login: MO, value: 5, reason: null }, { login: SAM, value: 2, reason: "Dependencies" }] }]);
      // a restore adds only what is missing: Dark mode and Sam's vote come back; Mo's newer vote, the changed actual BV
      // and the reopened vote stay as they are now
      await as(PAT, "DELETE", `/api/objectives/${b.id}`, {});
      await as(PAT, "PATCH", `/api/objectives/${a.id}`, { actual_bv: 9 });
      await as(PAT, "PATCH", "/api/objectives/vote", { pi_id: pi, open: true });
      await as(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 3 });
      await as(SAM, "PUT", "/api/objectives/vote", { pi_id: pi, value: null });
      const bad = [{ team: "Data platform", pi: "PI 1", title: "Too big", planned_bv: 40 }, { team: "Data platform", pi: "No PI", title: "X", planned_bv: 2 }];
      const r = await as(ADA, "POST", "/api/team/restore", { team_data: { pi_objectives: [...td.pi_objectives, ...bad], pi_votes: td.pi_votes } });
      expect([r.objectives, r.votes, r.skipped]).toEqual([{ added: 1, updated: 0 }, { added: 1, updated: 0 }, 2]);
      const s = await as(PAT, "GET", `/api/objectives?pi=${pi}`);
      expect(s.objectives.map((o: Json) => [o.title, o.actual_bv, o.key_results.length])).toEqual([["Ship search v1", 9, 0], ["Dark mode", 3, 1]]);
      expect([s.vote.open, s.vote.counts]).toEqual([true, [0, 1, 1, 0, 0]]);
      // again: nothing new
      const again = await as(ADA, "POST", "/api/team/restore", { team_data: { pi_objectives: td.pi_objectives, pi_votes: td.pi_votes } });
      expect(again.summary).toBe("Nothing new");
    },

    async test_8b_saving_keeps_a_link_whose_plan_was_deleted_and_a_pi_holds_at_most_50() {
      const tmp = (await as(PAT, "POST", "/api/plans", { name: "Temp" })).id;
      const o = await as(PAT, "POST", "/api/objectives", { pi_id: pi, title: "Linked", planned_bv: 2, items: [{ plan: tmp, item: "t1" }] });
      await as(PAT, "PATCH", `/api/plans/${tmp}`, { archived: true });
      expect((await call(PAT, "DELETE", `/api/plans/${tmp}`))[0]).toBe(200);
      const kept = await as(PAT, "PATCH", `/api/objectives/${o.id}`, { title: "Linked 2", items: [{ plan: tmp, item: "t1" }] });
      expect(kept.items).toEqual([{ plan: tmp, item: "t1", plan_name: null, name: null, type: null }]);
      await refused(PAT, "PATCH", `/api/objectives/${o.id}`, { items: [{ plan: tmp, item: "t2" }] }, 400, `Plan ${tmp} not found`);
      const have = (await as(PAT, "GET", `/api/objectives?pi=${pi}`)).objectives.length;
      for (let i = have; i < 50; i++) await as(PAT, "POST", "/api/objectives", { pi_id: pi, title: "Filler " + i, planned_bv: 1 });
      await refused(PAT, "POST", "/api/objectives", { pi_id: pi, title: "One too many", planned_bv: 1 }, 400, "A PI has at most 50 objectives");
      for (const x of (await as(PAT, "GET", `/api/objectives?pi=${pi}`)).objectives) if (x.id !== a.id && x.id !== o.id && x.title !== "Dark mode") await as(PAT, "DELETE", `/api/objectives/${x.id}`, {});
      await as(PAT, "DELETE", `/api/objectives/${o.id}`, {});
    },

    async test_8c_other_time_levels_by_team_and_period() {
      // the level: a PI until the PM changes it
      expect(await as(MO, "GET", `/api/objectives/level?team=${team}`)).toEqual({ team_id: team, level: "pi", can_edit: false });
      await refused(MO, "PUT", "/api/objectives/level", { team_id: team, level: "quarter" }, 403, "Only an admin or the team's PM can change objectives");
      await refused(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "month" }, 400, "level must be one of pi, sprint, quarter, year");
      await refused(NIA, "GET", `/api/objectives/level?team=${team}`, undefined, 404, "Team not found");
      expect(await as(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "quarter" })).toEqual({ team_id: team, level: "quarter", can_edit: true });
      expect((await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`))[0].summary).toBe("Pat Manager set the team's objectives level to Quarter");
      // a PI's set by period key is the ?pi= one, naming its period
      const old = await as(MO, "GET", `/api/objectives?pi=${pi}`), byKey = await as(MO, "GET", `/api/objectives?team=${team}&period=pi:${pi}`);
      expect(byKey).toEqual({ ...old, period: `pi:${pi}`, level: "pi", name: "PI 1" });
      // period keys are checked
      const sprints = (await as(PAT, "GET", `/api/sprints?team=${team}`)).sprints, sp = sprints[0].id;
      const other = (await as(ADA, "GET", "/api/pis?team=" + (await as(ADA, "GET", "/api/teams")).find((x: Json) => x.name === "Elsewhere").id)).pis[0].id;
      const bad = "period must be pi:<id>, sprint:<id>, quarter:YYYY-Q1 to Q4 or year:YYYY";
      for (const k of ["quarter:2026-Q5", "year:1999", "year:2101", "month:2026-01", "sprint:x", ""]) await refused(MO, "GET", `/api/objectives?team=${team}&period=${k}`, undefined, 400, bad);
      await refused(MO, "GET", `/api/objectives?team=${team}&period=sprint:999999`, undefined, 400, "That sprint isn't this team's");
      await refused(ADA, "GET", `/api/objectives?team=${team}&period=pi:${other}`, undefined, 400, "That PI isn't this team's");
      await refused(MO, "GET", "/api/objectives?team=x&period=year:2026", undefined, 400, "team must be a team id");
      await refused(NIA, "GET", `/api/objectives?team=${team}&period=year:2026`, undefined, 404, "Team not found");
      // a quarter's objectives and vote are their own set
      const q = "quarter:2026-Q3", empty = await as(MO, "GET", `/api/objectives?team=${team}&period=${q}`);
      expect(empty).toMatchObject({ period: q, level: "quarter", name: "Q3 2026", team_id: team, rev: 0, objectives: [], vote: { open: true, count: 0 } });
      expect(empty.pi_id).toBeUndefined();
      await refused(MO, "POST", "/api/objectives", { team_id: team, period: q, title: "Mine", planned_bv: 5 }, 403, "Only an admin or the team's PM can change objectives");
      const o = await as(PAT, "POST", "/api/objectives", { team_id: team, period: q, title: "Cut costs", planned_bv: 5 });
      expect(o).toEqual({ id: o.id, period: q, team_id: team, title: "Cut costs", stretch: false, planned_bv: 5, actual_bv: null, items: [], key_results: [], rev: 1 });
      expect(old.objectives.some((x: Json) => x.id === o.id)).toBe(false);
      expect((await as(PAT, "PATCH", `/api/objectives/${o.id}`, { rev: 1, actual_bv: 4 })).actual_bv).toBe(4);
      expect((await as(MO, "GET", `/api/objectives/${o.id}`)).actual_bv).toBe(4);
      expect((await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`))[0].summary).toBe("Pat Manager set the actual BV of Cut costs to 4 (Q3 2026)");
      const voted = await as(MO, "PUT", "/api/objectives/vote", { team_id: team, period: q, value: 4 });
      expect([voted.period, voted.vote.count, voted.vote.mine]).toEqual([q, 1, { value: 4, reason: null }]);
      expect((await as(PAT, "PATCH", "/api/objectives/vote", { team_id: team, period: q, open: false })).vote.open).toBe(false);
      await refused(SAM, "PUT", "/api/objectives/vote", { team_id: team, period: q, value: 3 }, 409, "The vote is closed");
      const now = await as(MO, "GET", `/api/objectives?team=${team}&period=${q}`);
      expect(await as(MO, "GET", `/api/objectives?team=${team}&period=${q}&rev=${now.rev}&viewer=${now.viewer}`)).toEqual({ rev: now.rev, unchanged: true });
      // the PI's set is untouched
      expect(await as(MO, "GET", `/api/objectives?pi=${pi}`)).toEqual(old);
      // a sprint's and a year's
      const s1 = await as(PAT, "POST", "/api/objectives", { team_id: team, period: `sprint:${sp}`, title: "Sprint goal", planned_bv: 3, stretch: true });
      expect(s1.period).toBe(`sprint:${sp}`);
      expect((await as(PAT, "GET", `/api/objectives?team=${team}&period=year:2026`)).objectives).toEqual([]);
      // switching the level back moves nothing
      await as(PAT, "PUT", "/api/objectives/level", { team_id: team, level: "pi" });
      expect((await as(MO, "GET", `/api/objectives?team=${team}&period=${q}`)).objectives.map((x: Json) => x.title)).toEqual(["Cut costs"]);
      expect(await as(MO, "GET", `/api/objectives?pi=${pi}`)).toEqual(old);
      // export and restore carry them, a sprint's by its start date
      const td = (await as(ADA, "GET", "/api/export")).team_data;
      expect(td.period_objectives).toEqual([
        { team: "Data platform", period: q, sprint_start: null, title: "Cut costs", stretch: false, planned_bv: 5, actual_bv: 4, items: [], key_results: [] },
        { team: "Data platform", period: `sprint:${sp}`, sprint_start: sprints[0].start, title: "Sprint goal", stretch: true, planned_bv: 3, actual_bv: null, items: [], key_results: [] }]);
      expect(td.period_votes).toEqual([{ team: "Data platform", period: q, sprint_start: null, closed: true, ballots: [{ login: MO, value: 4, reason: null }] },
        { team: "Data platform", period: `sprint:${sp}`, sprint_start: sprints[0].start, closed: false, ballots: [] }]);
      await as(PAT, "DELETE", `/api/objectives/${s1.id}`, {});
      await as(PAT, "PATCH", "/api/objectives/vote", { team_id: team, period: q, open: true });
      await as(MO, "PUT", "/api/objectives/vote", { team_id: team, period: q, value: null });
      const r = await as(ADA, "POST", "/api/team/restore", { team_data: { period_objectives: td.period_objectives, period_votes: td.period_votes } });
      expect([r.objectives, r.votes]).toEqual([{ added: 1, updated: 0 }, { added: 1, updated: 0 }]);
      expect((await as(MO, "GET", `/api/objectives?team=${team}&period=sprint:${sp}`)).objectives.map((x: Json) => x.title)).toEqual(["Sprint goal"]);
      expect((await as(MO, "GET", `/api/objectives?team=${team}&period=${q}`)).vote.mine).toEqual({ value: 4, reason: null });
      // a sprint's objectives and vote go with the sprint
      await as(MO, "PUT", "/api/objectives/vote", { team_id: team, period: `sprint:${sp}`, value: 3 });
      expect((await call(PAT, "DELETE", `/api/sprints/${sp}`, {}))[0]).toBe(200);
      await refused(MO, "GET", `/api/objectives?team=${team}&period=sprint:${sp}`, undefined, 400, "That sprint isn't this team's");
      const left = (await as(ADA, "GET", "/api/export")).team_data;
      expect([left.period_objectives.map((x: Json) => x.period), left.period_votes.map((x: Json) => x.period)]).toEqual([[q], [q]]);
    },

    async test_9_off_with_the_calendar_and_on_its_own_switch() {
      expect((await as(MO, "GET", "/api/modules")).find((m: Json) => m.id === "objectives")).toEqual({
        id: "objectives", name: "Objectives", description: expect.any(String), on: true, locked: false, options: [{ id: "chat", name: "Chat in the meeting", on: true }], needs: "calendar",
        access: "view", levels: ["view", "pm"], can: ["view"] });
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      expect((await as(MO, "GET", "/api/modules")).find((m: Json) => m.id === "objectives").on).toBe(false);
      expect(await call(MO, "GET", `/api/objectives?pi=${pi}`)).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
      await as(ADA, "PATCH", "/api/modules/objectives", { on: false });
      expect(await call(MO, "PUT", "/api/objectives/vote", { pi_id: pi, value: 3 })).toEqual([404, { error: "Unknown endpoint" }]);
      expect((await as(MO, "GET", "/api/pis")).pis.length).toBeGreaterThan(0);
      await as(ADA, "PATCH", "/api/modules/objectives", { on: true });
      expect((await as(MO, "GET", `/api/objectives?pi=${pi}`)).objectives.length).toBe(2);
    },
  }, test);
});
