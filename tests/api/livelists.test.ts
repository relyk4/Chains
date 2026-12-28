// LiveListsTest: Ideas, Standup and Health check are polled by revision, and what a person sees in them goes by their team
// (#985): a move to another team ends "unchanged", though nobody touched an idea, a check-in or a round.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, MO, SAM } from "./helpers";

describe("LiveListsTest", () => {
  const { as, call } = demoServer();

  test("a change of team ends unchanged on every polled team list", async () => {
    await as(ADA, "PATCH", "/api/modules/health", { on: true });
    await as(MO, "POST", "/api/ideas", { title: "Ours" });
    const me = await as(SAM, "GET", "/api/me"), lists = ["ideas", "standups", "pulse"], revs: Record<string, number> = {};
    expect((await as(SAM, "GET", "/api/ideas")).ideas.length).toBe(1);
    for (const l of lists) {
      revs[l] = (await as(SAM, "GET", `/api/${l}?team=${me.team.id}`)).rev;
      expect(await as(SAM, "GET", `/api/${l}?team=${me.team.id}&rev=${revs[l]}`)).toEqual({ rev: revs[l], unchanged: true });
    }
    await as(ADA, "PATCH", `/api/people/${me.person.id}`, { team_id: null });
    expect((await as(SAM, "GET", `/api/ideas?rev=${revs.ideas}`)).ideas).toEqual([]);
    for (const l of ["standups", "pulse"]) expect(await call(SAM, "GET", `/api/${l}?team=${me.team.id}&rev=${revs[l]}`)).toEqual([404, { error: "Team not found" }]);
  });
});
