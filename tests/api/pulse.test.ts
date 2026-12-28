// PulseTest: Team health check (#405) with demo sign-in's sample people: off until an admin turns it on, a round per
// team with its questions scored 1 to 5, answers changeable while open, only averages and only once closed, the
// team's PM changes the questions, and polling by revision.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, SAM, type Json } from "./helpers";

describe("PulseTest", () => {
  const { call, as } = demoServer();
  let rid = "";

  inOrder({
    async test_1_off_until_an_admin_turns_it_on() {
      expect(await call(MO, "GET", "/api/pulse")).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/health", { on: true });
      const l = await as(MO, "GET", "/api/pulse");
      expect([l.open, l.rounds, l.can_manage, l.questions.length]).toEqual([null, [], false, 5]);
      expect(await call(NIA, "GET", "/api/pulse")).toEqual([400, { error: "Health checks are per team; you're not on one" }]);
      expect(await call(NIA, "GET", `/api/pulse?team=${l.team_id}`)).toEqual([404, { error: "Team not found" }]);
    },

    async test_2_the_pm_changes_the_questions() {
      expect(await call(MO, "PUT", "/api/pulse/questions", { questions: ["Fun?"] })).toEqual([403, { error: "Only the team's PM or an admin can change its questions" }]);
      expect(await call(PAT, "PUT", "/api/pulse/questions", { questions: [" "] })).toEqual([400, { error: "Ask at least one question" }]);
      // The same question twice (#681), capitals and spacing aside, is refused and changes nothing.
      expect(await call(PAT, "PUT", "/api/pulse/questions", { questions: ["Pace", "Fun", " pace"] })).toEqual([400, { error: "That question is already on the list" }]);
      expect((await as(PAT, "GET", "/api/pulse")).questions.length).toBe(5);
      expect((await as(PAT, "PUT", "/api/pulse/questions", { questions: ["Pace", "Fun", "Learning"] })).questions).toEqual(["Pace", "Fun", "Learning"]);
    },

    async test_3_a_round_answers_and_results_once_closed() {
      expect(await call(MO, "POST", "/api/pulse", { name: " " })).toEqual([400, { error: "Name the round" }]);
      const [code, l] = await call(MO, "POST", "/api/pulse", { name: "Sprint 1" });
      expect(code).toBe(201);
      rid = l.open.id;
      expect(l.open).toMatchObject({ name: "Sprint 1", questions: ["Pace", "Fun", "Learning"], answers: 0, mine: null, scores: null, can_close: true });
      expect(await call(SAM, "POST", "/api/pulse", { name: "Again" })).toEqual([409, { error: "The team has a round open; close it first" }]);
      expect((await call(MO, "PUT", `/api/pulse/${rid}/answer`, { scores: [1, 6, 3] }))[0]).toBe(400);
      await as(MO, "PUT", `/api/pulse/${rid}/answer`, { scores: [2, 2, 2] });
      await as(MO, "PUT", `/api/pulse/${rid}/answer`, { scores: [3, 4, 5] });
      const s = await as(SAM, "PUT", `/api/pulse/${rid}/answer`, { scores: [4, 5, 4] });
      // Still open: a count, your own scores, no averages.
      expect([s.open.answers, s.open.mine, s.open.scores, s.open.can_close]).toEqual([2, [4, 5, 4], null, false]);
      expect(await call(NIA, "PUT", `/api/pulse/${rid}/answer`, { scores: [1, 1, 1] })).toEqual([404, { error: "Round not found" }]);
      expect(await call(SAM, "POST", `/api/pulse/${rid}/close`)).toEqual([403, { error: "Only who started the round, the team's PM or an admin can close it" }]);
      await as(PAT, "PUT", `/api/pulse/${rid}/answer`, { scores: [3, 3, 3] });
      const c = await as(PAT, "POST", `/api/pulse/${rid}/close`);
      expect([c.open, c.rounds.map((r: Json) => [r.name, r.answers, r.scores])]).toEqual([null, [["Sprint 1", 3, [3.3, 4, 4]]]]);
      expect(await call(MO, "PUT", `/api/pulse/${rid}/answer`, { scores: [1, 1, 1] })).toEqual([409, { error: "This round is closed" }]);
    },

    async test_4_polls_answer_unchanged_until_something_changes() {
      const r = (await as(SAM, "GET", "/api/pulse")).rev;
      expect(await as(SAM, "GET", `/api/pulse?rev=${r}`)).toEqual({ rev: r, unchanged: true });
      await as(SAM, "POST", "/api/pulse", { name: "Sprint 2" });
      expect((await as(SAM, "GET", `/api/pulse?rev=${r}`)).open.name).toBe("Sprint 2");
      // Fewer than 3 answers: the count, never the averages.
      const two = (await as(SAM, "GET", "/api/pulse")).open.id;
      await as(SAM, "PUT", `/api/pulse/${two}/answer`, { scores: [5, 5, 5] });
      expect((await as(PAT, "POST", `/api/pulse/${two}/close`)).rounds[0]).toMatchObject({ answers: 1, scores: null });
    },

    async test_5_only_a_manager_deletes_a_round() {
      expect(await call(MO, "DELETE", `/api/pulse/${rid}`)).toEqual([403, { error: "Only the team's PM or an admin can delete a round" }]);
      expect((await as(ADA, "DELETE", `/api/pulse/${rid}`)).rounds.map((r: Json) => r.id)).not.toContain(rid);
    },

    async test_6_a_closed_round_reopens_with_its_answers_and_the_team_size_is_sent() {
      const l = await as(SAM, "GET", "/api/pulse"), two = l.rounds[0];
      expect(l.team_size).toBe((await as(ADA, "GET", "/api/people")).filter((p: Json) => p.team_id === l.team_id).length);
      expect(await call(MO, "POST", `/api/pulse/${two.id}/reopen`)).toEqual([403, { error: "Only who started the round, the team's PM or an admin can reopen it" }]);
      const o = await as(SAM, "POST", `/api/pulse/${two.id}/reopen`);
      expect([o.open.id, o.open.answers, o.open.closed, o.rounds.some((r: Json) => r.id === two.id)]).toEqual([two.id, 1, null, false]);
      expect(await call(SAM, "POST", `/api/pulse/${two.id}/reopen`)).toEqual([409, { error: "This round is open" }]);
      await as(SAM, "POST", `/api/pulse/${two.id}/close`);
      const three = (await as(PAT, "POST", "/api/pulse", { name: "Sprint 3" })).open.id;
      expect(await call(PAT, "POST", `/api/pulse/${two.id}/reopen`)).toEqual([409, { error: "The team has a round open; close it first" }]);
      await as(PAT, "DELETE", `/api/pulse/${three}`);
    },
  }, test);
});
