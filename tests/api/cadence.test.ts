// CadenceTest: repeating sprints (#203) with demo sign-in's sample team: a cadence makes the next sprints with the
// right dates and names across months and years, copies planned SP forward, leaves edited and deleted sprints alone,
// and a change only touches sprints that haven't started.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, type Json } from "./helpers";

describe("CadenceTest", () => {
  const { call, as } = demoServer();
  const ours = (r: Json) => r.sprints.filter((s: Json) => s.start >= "2031-01-01").map((s: Json) => [s.name, s.start, s.end, s.repeats]);
  let rev = 0;

  inOrder({
    async test_1_a_cadence_makes_the_next_sprints_across_a_year() {
      const before = await as(PAT, "GET", "/api/sprints");
      expect(before.cadence).toBeNull();
      const last = before.sprints[before.sprints.length - 1];
      const pat = (await as(PAT, "GET", "/api/me")).person.id;
      await as(PAT, "PATCH", `/api/capacity/${last.id}/${pat}`, { planned_sp: 7 });
      const r = await as(PAT, "PUT", "/api/sprints/cadence", { weeks: 2, first: "2031-12-15", pattern: " Sprint {n} ", first_n: 40, ahead: 3 });
      expect(r.cadence).toMatchObject({ weeks: 2, first: "2031-12-15", pattern: "Sprint {n}", first_n: 40, ahead: 3, rev: 1 });
      rev = r.cadence.rev;
      expect(ours(r)).toEqual([["Sprint 40", "2031-12-15", "2031-12-26", true], ["Sprint 41", "2031-12-29", "2032-01-09", true], ["Sprint 42", "2032-01-12", "2032-01-23", true]]);
      // pinned planned SP carried from the sprint before, as Copy planned SP does; auto rows stay auto (#493)
      const s40 = await as(PAT, "GET", `/api/capacity?sprint=${r.sprints.find((s: Json) => s.name === "Sprint 40").id}`);
      expect(s40.rows.map((x: Json) => [x.person_id === pat ? x.planned_sp : "auto", x.planned_auto])).toEqual(s40.rows.map((x: Json) => x.person_id === pat ? [7, false] : ["auto", true]));
      // looking again makes nothing new
      expect(ours(await as(MO, "GET", "/api/sprints"))).toEqual(ours(r));
      // Copy planned SP that changes nothing leaves the sprint on the cadence, at the same rev
      const s40row = r.sprints.find((s: Json) => s.name === "Sprint 40");
      await as(PAT, "POST", `/api/capacity/${s40row.id}/copy`, {});
      const after = (await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.id === s40row.id);
      expect([after.repeats, after.rev]).toEqual([true, s40row.rev]);
      const h = await as(PAT, "GET", `/api/team/history?team=${r.team_id}&limit=20`);
      expect(h.map((x: Json) => x.summary)).toContain("Pat Manager set 2-week sprints from Dec 15, 2031, named Sprint {n}, 3 ahead");
    },

    async test_2_edits_and_deletions_survive() {
      const list = (await as(PAT, "GET", "/api/sprints")).sprints, by = (n: string) => list.find((s: Json) => s.name === n);
      await as(PAT, "PATCH", `/api/sprints/${by("Sprint 41").id}`, { name: "Holiday sprint", rev: by("Sprint 41").rev });
      await as(PAT, "DELETE", `/api/sprints/${by("Sprint 42").id}`, {});
      expect(ours(await as(PAT, "GET", "/api/sprints"))).toEqual([["Sprint 40", "2031-12-15", "2031-12-26", true], ["Holiday sprint", "2031-12-29", "2032-01-09", false]]);
    },

    async test_2a_a_label_leaves_a_sprint_on_the_cadence() {
      const s40 = (await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.name === "Sprint 40");
      expect(await call(PAT, "PATCH", `/api/sprints/${s40.id}`, { label: 5, rev: s40.rev })).toEqual([400, { error: "label must be text or null" }]);
      const s = await as(PAT, "PATCH", `/api/sprints/${s40.id}`, { label: "  Payments ", rev: s40.rev });
      expect([s.name, s.label, s.repeats, s.rev]).toEqual(["Sprint 40", "Payments", true, s40.rev + 1]);
      // A goal (#381) is kept the same way, and logged.
      expect(await call(PAT, "PATCH", `/api/sprints/${s40.id}`, { goal: 5, rev: s.rev })).toEqual([400, { error: "goal must be text or null" }]);
      const g = await as(PAT, "PATCH", `/api/sprints/${s40.id}`, { goal: " Ship search ", rev: s.rev });
      expect([g.goal, g.label, g.repeats]).toEqual(["Ship search", "Payments", true]);
      expect((await as(PAT, "GET", `/api/team/history?team=${g.team_id}&limit=1`))[0].summary).toBe('Pat Manager set Sprint 40\'s goal to "Ship search"');
      // A retro for the sprint is named, and shows its sprint, with the label.
      const retro = await as(MO, "POST", "/api/retros", { sprint_id: s40.id });
      expect([retro.name, retro.sprint]).toEqual(["Sprint 40 · Payments", "Sprint 40 · Payments"]);
      await as(MO, "POST", `/api/retros/${retro.id}/finish`);
    },

    async test_2b_a_change_keeps_deleted_sprints_gone_and_planned_sp() {
      const team = (await as(PAT, "GET", "/api/sprints")).team_id, put = async (b: Json) => { const r = await as(PAT, "PUT", "/api/sprints/cadence", { team_id: team, weeks: 2, first: "2031-12-15", first_n: 40, ahead: 3, rev, ...b }); rev = r.cadence.rev; return r };
      // only the name pattern: Sprint 40 is made again under the new name; the deleted Sprint 42 stays gone
      let r = await put({ pattern: "Sp {n}" });
      expect(ours(r)).toEqual([["Sp 40", "2031-12-15", "2031-12-26", true], ["Holiday sprint", "2031-12-29", "2032-01-09", false]]);
      // the sprint made again keeps the label it had (#359)
      expect(r.sprints.find((s: Json) => s.name === "Sp 40").label).toBe("Payments");
      // the PM sets planned SP in Sp 40: it is theirs now, and a change keeps it with its SP
      const s40 = r.sprints.find((s: Json) => s.name === "Sp 40"), row = (await as(PAT, "GET", `/api/capacity?sprint=${s40.id}`)).rows.find((x: Json) => !x.planned_auto);
      // saving the same planned SP changes nothing, so the sprint stays on the cadence (#280)
      await as(PAT, "PATCH", `/api/capacity/${s40.id}/${row.person_id}`, { planned_sp: row.planned_sp, rev: row.rev });
      expect(ours(await as(PAT, "GET", "/api/sprints"))[0]).toEqual(["Sp 40", "2031-12-15", "2031-12-26", true]);
      await as(PAT, "PATCH", `/api/capacity/${s40.id}/${row.person_id}`, { planned_sp: 12.5, rev: row.rev });
      r = await put({ pattern: "Sprint {n}" });
      expect(ours(r)).toEqual([["Sp 40", "2031-12-15", "2031-12-26", false], ["Holiday sprint", "2031-12-29", "2032-01-09", false]]);
      expect((await as(PAT, "GET", `/api/capacity?sprint=${s40.id}`)).rows.find((x: Json) => x.person_id === row.person_id).planned_sp).toBe(12.5);
    },

    async test_3_a_change_only_touches_sprints_that_have_not_started() {
      // three weeks from a Wednesday, over Feb 29, 2032; the sprints the PM changed stay
      const r = await as(ADA, "PUT", "/api/sprints/cadence", { team_id: (await as(PAT, "GET", "/api/sprints")).team_id, weeks: 3, first: "2032-02-18", pattern: "S{n}", first_n: 1, ahead: 2, rev });
      expect(ours(r)).toEqual([["Sp 40", "2031-12-15", "2031-12-26", false], ["Holiday sprint", "2031-12-29", "2032-01-09", false], ["S1", "2032-02-18", "2032-03-09", true], ["S2", "2032-03-10", "2032-03-30", true]]);
      rev = r.cadence.rev;
      // a slot that would share a day with another sprint is left out; the deleted Sprint 42's date (Jan 12) doesn't block
      // the new W2 there, a slot with another end (#255)
      const w = await as(PAT, "PUT", "/api/sprints/cadence", { weeks: 1, first: "2032-01-05", pattern: "W{n}", ahead: 3, rev });
      expect(ours(w).map((s: Json) => [s[0], s[1], s[2]])).toEqual([["Sp 40", "2031-12-15", "2031-12-26"], ["Holiday sprint", "2031-12-29", "2032-01-09"],
        ["W2", "2032-01-12", "2032-01-16"], ["W3", "2032-01-19", "2032-01-23"]]);
      rev = w.cadence.rev;
      // Deleting W2 too skips its own slot without forgetting Sprint 42's: back on two weeks, Jan 12–23 stays gone
      const w2 = w.sprints.find((s: Json) => s.name === "W2");
      await as(PAT, "DELETE", `/api/sprints/${w2.id}`, { rev: w2.rev });
      const back = await as(PAT, "PUT", "/api/sprints/cadence", { weeks: 2, first: "2031-12-15", pattern: "Sprint {n}", first_n: 40, ahead: 3, rev });
      expect(back.sprints.some((s: Json) => s.start === "2032-01-12")).toBe(false);
      rev = back.cadence.rev;
      const w3 = await as(PAT, "PUT", "/api/sprints/cadence", { weeks: 1, first: "2032-01-05", pattern: "W{n}", ahead: 3, rev });
      expect(w3.sprints.some((s: Json) => s.start === "2032-01-12")).toBe(false);
      rev = w3.cadence.rev;
    },

    async test_4_who_may_and_bad_cadences() {
      const bad = async (who: string, body: Json, code: number, error: string) => {
        const [c, r] = await call(who, "PUT", "/api/sprints/cadence", body);
        expect([c, r.error]).toEqual([code, error]);
      };
      const ok = { weeks: 2, first: "2033-01-03", pattern: "Sprint {n}" };
      await bad(MO, ok, 403, "Only an admin or the team's PM can change sprints and story points");
      await bad(PAT, { ...ok, weeks: 5 }, 400, "weeks must be 1, 2, 3 or 4");
      await bad(PAT, { ...ok, first: "2033-1-3" }, 400, "first must be a date, YYYY-MM-DD");
      await bad(PAT, { ...ok, pattern: "Sprint" }, 400, "The name pattern needs {n} where the sprint number goes, like Sprint {n}");
      await bad(PAT, { ...ok, ahead: 9 }, 400, "ahead must be a whole number from 1 to 6");
      const [c, r] = await call(PAT, "PUT", "/api/sprints/cadence", { ...ok, rev: rev - 1 });
      expect([c, r.error, r.updated_by]).toEqual([409, "conflict", "Pat Manager"]);
    },

    async test_5_stopping_keeps_every_sprint() {
      const was = ours(await as(PAT, "GET", "/api/sprints"));
      const r = await as(PAT, "DELETE", "/api/sprints/cadence", { rev });
      expect(r.cadence).toBeNull();
      expect(ours(r)).toEqual(was.map((s: Json[]) => [s[0], s[1], s[2], false]));
      const h = await as(PAT, "GET", `/api/team/history?team=${r.team_id}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager stopped repeating sprints");
    },
  }, test);
});
