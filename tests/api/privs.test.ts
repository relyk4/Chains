// PrivsTest: Manage sprints (#748), a privilege one person has on one team. Who may give it, exactly what it allows,
// and when it ends.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, SAM, type Json } from "./helpers";

const NEW = "new@demo.example";

describe("PrivsTest", () => {
  const { call, as } = demoServer();
  const person = async (login: string) => (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === login);
  const give = async (who: string, login: string, privs: unknown) => call(who, "PATCH", `/api/people/${(await person(login)).id}`, { privs });
  const sprints = (team: number) => [{ team_id: team, priv: "sprints" }];
  let team = 0, other = 0, far: Json;

  inOrder({
    async test_1_without_it_a_member_changes_no_sprint() {
      team = (await person(PAT)).team_id;
      other = (await as(ADA, "POST", "/api/teams", { name: "Elsewhere" })).id;
      far = await as(ADA, "POST", "/api/sprints", { team_id: other, name: "Far 1", start: "2031-01-06", end: "2031-01-17" });
      expect((await as(MO, "GET", "/api/me")).person.privs).toEqual([]);
      const l = await as(MO, "GET", "/api/sprints");
      expect([l.can_edit, l.can_setup]).toEqual([false, false]);
      const id = l.sprints[0].id;
      for (const [m, p, b] of [["POST", "/api/sprints", { name: "X", start: "2031-01-06", end: "2031-01-17" }], ["PATCH", `/api/sprints/${id}`, { name: "X" }], ["DELETE", `/api/sprints/${id}`, {}],
        ["POST", `/api/sprints/${id}/start`, {}], ["POST", `/api/sprints/${id}/close`, {}], ["POST", `/api/sprints/${id}/reopen`, {}]] as [string, string, Json][]) expect([m + p, (await call(MO, m, p, b))[0]]).toEqual([m + p, 403]);
    },

    async test_2_only_an_admin_or_the_teams_pm_gives_it() {
      expect((await give(MO, MO, sprints(team)))[0]).toBe(403);
      expect((await give(SAM, MO, sprints(team)))[0]).toBe(403);
      // Pat leads their own team only, and only for the people on it.
      expect((await give(PAT, MO, sprints(other)))[0]).toBe(403);
      expect((await give(PAT, PAT, sprints(other)))[0]).toBe(403);
      expect((await give(PAT, NEW, sprints(team)))[0]).toBe(403);
      expect((await give(PAT, MO, [{ team_id: team, priv: "capacity" }]))[0]).toBe(400);
      expect((await give(PAT, MO, sprints(9999)))[0]).toBe(404);
      expect((await person(MO)).privs).toEqual([]);
      const [c, r] = await give(PAT, MO, sprints(team));
      expect([c, r.privs]).toEqual([200, sprints(team)]);
      // A colleague isn't told; the person and whoever may change it are.
      expect((await as(SAM, "GET", "/api/people")).find((p: Json) => p.login === MO).privs).toBeUndefined();
      expect((await as(MO, "GET", "/api/me")).person.privs).toEqual(sprints(team));
    },

    async test_3_it_allows_every_sprint_change_and_nothing_else() {
      const l = await as(MO, "GET", "/api/sprints");
      expect([l.can_edit, l.can_setup]).toEqual([true, false]);
      const s = await as(MO, "POST", "/api/sprints", { name: "Mo's", start: "2031-01-06", end: "2031-01-17" });
      await as(MO, "PATCH", `/api/sprints/${s.id}`, { name: "Mo's own", goal: "Try it" });
      await as(PAT, "PUT", "/api/sprints/mode", { by_hand: true });
      const now = (await as(MO, "GET", "/api/sprints")).sprints.find((x: Json) => x.state === "active");
      await as(MO, "POST", `/api/sprints/${now.id}/close`, {});
      await as(MO, "POST", `/api/sprints/${s.id}/start`, {});
      await as(MO, "POST", `/api/sprints/${s.id}/close`, {});
      await as(MO, "POST", `/api/sprints/${now.id}/reopen`, {});
      await as(MO, "DELETE", `/api/sprints/${s.id}`, {});
      const mo = (await person(MO)).id, sam = await person(SAM), pi = l.pis[0];
      for (const [m, p, b] of [["PATCH", `/api/capacity/${now.id}/${mo}`, { planned_sp: 3 }], ["POST", `/api/capacity/${now.id}/copy`, {}], ["GET", "/api/velocity"], ["PUT", "/api/sprints/mode", { by_hand: false }],
        ["PUT", "/api/sprints/cadence", { weeks: 2, first: "2031-01-06", pattern: "S{n}" }], ["PATCH", `/api/pis/${pi.id}`, { name: "Mine" }], ["PATCH", `/api/people/${sam.id}`, { privs: sprints(team) }],
        ["PATCH", `/api/people/${mo}`, { privs: sprints(other) }], ["PATCH", `/api/teams/${team}`, { name: "Mine" }], ["PATCH", `/api/sprints/${far.id}`, { name: "X" }], ["POST", "/api/ooo", { person_id: sam.id, start: "2031-01-06", end: "2031-01-06" }]] as [string, string, Json?][]) {
        const [c] = await call(MO, m, p, b);
        expect([m + p, c === 403 || c === 404]).toEqual([m + p, true]);
      }
    },

    async test_4_it_works_while_members_only_view_the_calendar() {
      await as(ADA, "PATCH", "/api/modules/calendar", { access: "view" });
      const s = await as(MO, "POST", "/api/sprints", { name: "Viewed", start: "2031-02-03", end: "2031-02-14" });
      expect((await call(SAM, "DELETE", `/api/sprints/${s.id}`, {}))[0]).toBe(403);
      await as(MO, "DELETE", `/api/sprints/${s.id}`, {});
      await as(ADA, "PATCH", "/api/modules/calendar", { access: "all" });
    },

    async test_5_an_admin_gives_it_on_another_team_with_its_sprint_list_and_no_more() {
      expect((await call(MO, "GET", `/api/sprints?team=${other}`))[0]).toBe(403);
      const [c] = await give(ADA, MO, [...sprints(team), ...sprints(other)]);
      expect(c).toBe(200);
      const l = await as(MO, "GET", `/api/sprints?team=${other}`);
      expect([l.can_edit, l.sprints.map((s: Json) => s.name)]).toEqual([true, ["Far 1"]]);
      await as(MO, "PATCH", `/api/sprints/${far.id}`, { goal: "Reach" });
      expect((await call(MO, "GET", `/api/capacity?sprint=${far.id}`))[0]).toBe(404);
      // Pat may take back their own team's, not the admin's.
      expect((await give(PAT, MO, sprints(team)))[0]).toBe(403);
      expect((await give(PAT, MO, sprints(other)))[1].privs).toEqual(sprints(other));
      expect((await call(MO, "POST", "/api/sprints", { name: "X", start: "2031-01-06", end: "2031-01-17" }))[0]).toBe(403);
      await give(ADA, MO, [...sprints(team), ...sprints(other)]);
    },

    async test_6_export_and_restore_carry_it() {
      const file = (await as(ADA, "GET", "/api/export")).team_data, had = (await person(MO)).privs;
      expect(file.people.find((p: Json) => p.login === MO).privs.map((g: Json) => g.priv)).toEqual(["sprints", "sprints"]);
      await give(ADA, MO, []);
      // A file from before privileges leaves them as they are here.
      await as(ADA, "POST", "/api/team/restore", { team_data: { ...file, people: file.people.map(({ privs: _, ...p }: Json) => p) } });
      expect((await person(MO)).privs).toEqual([]);
      await as(ADA, "POST", "/api/team/restore", { team_data: file });
      expect((await person(MO)).privs).toEqual(had);
    },

    async test_7_leaving_the_team_ends_it_there() {
      const mo = (await person(MO)).id;
      await as(PAT, "PATCH", `/api/people/${mo}`, { team_id: null });
      await as(ADA, "PATCH", `/api/people/${mo}`, { team_id: team });
      expect((await person(MO)).privs).toEqual(sprints(other));
      expect((await as(MO, "GET", "/api/sprints")).can_edit).toBe(false);
      await as(ADA, "DELETE", `/api/teams/${other}`, {});
      expect((await person(MO)).privs).toEqual([]);
    },

    async test_8_recent_changes_and_the_audit_log_say_so() {
      const name = (await as(ADA, "GET", "/api/teams")).find((t: Json) => t.id === team).name;
      const said = (await as(PAT, "GET", `/api/team/history?team=${team}`)).map((r: Json) => r.summary) as string[];
      expect(said).toContain(`Pat Manager let Mo Member manage ${name}'s sprints`);
      expect(said).toContain(`Pat Manager stopped Mo Member managing ${name}'s sprints`);
      const log = (await as(ADA, "GET", "/api/audit?action=privs")).entries as Json[];
      expect(log.at(-1)).toMatchObject({ who: "Pat Manager", before: "None", after: `Manage sprints (${name})` });
    },
  }, test);
});
