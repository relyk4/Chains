// PeopleTest: people and teams behind a sign-in proxy (#102): first sign-in, --admins, roles enforced by the server,
// one team per person, plan teams, and nothing at all without a sign-in.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { freePort, inOrder, plan, removeDir, request, runServer, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

describe("PeopleTest", () => {
  let tmp: string;
  let srv: Server;
  let port: number;
  const ids: Record<string, number> = {};
  const teams: Record<string, number> = {};

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--trust-user-header", "Remote-User"], { PLANNER_ADMINS: "Root@Agency.mil, other@agency.mil" });
    port = srv.port;
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  const call = (who: string, method: string, path: string, body?: Json) => request(port, method, path, body, { "Remote-User": who });
  async function as(who: string, method: string, path: string, body?: Json): Promise<Json> {
    const [code, r] = await call(who, method, path, body);
    expect([code < 300, r]).toEqual([true, r]);
    return r;
  }
  async function refused(who: string, method: string, path: string, body: Json, code = 403) {
    const [c, r] = await call(who, method, path, body);
    expect([c, typeof r.error]).toEqual([code, "string"]);
  }

  inOrder({
    async test_1_first_sign_in_adds_a_person_with_no_team() {
      const me = await as("kim@agency.mil", "GET", "/api/me");
      expect([me.signin, me.person.login, me.person.name, me.person.role, me.person.team_id, me.team]).toEqual([true, "kim@agency.mil", "kim@agency.mil", "member", null, null]);
      ids.kim = me.person.id;
      // the same person on the next request, whatever the case of their id
      expect((await as("KIM@agency.mil", "GET", "/api/me")).person.id).toBe(ids.kim);
    },

    async test_2_admins_flag_makes_the_first_admins() {
      const me = await as("root@agency.mil", "GET", "/api/me");
      expect([me.person.role, me.can_create_team]).toEqual(["admin", true]);
      ids.root = me.person.id;
      expect((await as("kim@agency.mil", "GET", "/api/me")).can_create_team).toBe(false);
    },

    async test_3_admin_sets_up_teams_and_people() {
      for (const n of ["Data platform", "Web"]) teams[n] = (await as("root@agency.mil", "POST", "/api/teams", { name: n })).id;
      for (const who of ["pat", "mo", "sam", "wes"]) ids[who] = (await as(`${who}@agency.mil`, "GET", "/api/me")).person.id;
      const dp = teams["Data platform"], web = teams.Web;
      await as("root@agency.mil", "PATCH", `/api/people/${ids.pat}`, { team_id: dp, role: "pm", name: "Pat Manager" });
      await as("root@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: dp });
      await as("root@agency.mil", "PATCH", `/api/people/${ids.wes}`, { team_id: web, role: "pm" });
      const me = await as("pat@agency.mil", "GET", "/api/me");
      expect([me.person.name, me.person.role, me.team.name, me.team.size]).toEqual(["Pat Manager", "pm", "Data platform", 2]);
      await refused("root@agency.mil", "POST", "/api/teams", { name: "web" }, 400); // names are unique, any case
      await refused("root@agency.mil", "POST", "/api/teams", { name: "  " }, 400);
    },

    async test_4_display_name_shows_in_history() {
      const p = await as("pat@agency.mil", "POST", "/api/plans", { name: "Shared", data: plan() });
      expect(p.updated_by).toBe("Pat Manager");
    },

    async test_5_pm_manages_only_their_own_team() {
      const dp = teams["Data platform"], web = teams.Web;
      // adds someone with no team to their own team, and sets roles and names there
      await as("pat@agency.mil", "PATCH", `/api/people/${ids.sam}`, { team_id: dp, name: "Sam" });
      await as("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { role: "pm" });
      await as("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { role: "member" });
      await as("pat@agency.mil", "PATCH", `/api/teams/${dp}`, { name: "Data" });
      // but not into another team, not someone else's people, not admins
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.kim}`, { team_id: web });
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: web });
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.wes}`, { name: "Wes" });
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.wes}`, { role: "member" });
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { role: "admin" });
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.root}`, { team_id: dp });
      await refused("pat@agency.mil", "PATCH", `/api/teams/${web}`, { name: "Mine" });
      await refused("pat@agency.mil", "POST", "/api/teams", { name: "New" });
      await refused("pat@agency.mil", "DELETE", `/api/teams/${dp}`, {});
      const ps = await as("pat@agency.mil", "GET", "/api/people");
      const canOf = (id?: number) => ps.find((x: Json) => x.id === id).can;
      expect([canOf(ids.mo), canOf(ids.kim), canOf(ids.wes), canOf(ids.root)]).toEqual([["name", "team", "role", "capacity", "privs"], ["name", "team"], [], []]);
    },

    async test_6_member_changes_only_their_own_name() {
      await as("mo@agency.mil", "PATCH", `/api/people/${ids.mo}`, { name: "Mo" });
      await refused("mo@agency.mil", "PATCH", `/api/people/${ids.mo}`, { role: "pm" });
      await refused("mo@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: null });
      await refused("mo@agency.mil", "PATCH", `/api/people/${ids.sam}`, { name: "Sammy" });
      await refused("mo@agency.mil", "PATCH", `/api/teams/${teams["Data platform"]}`, { name: "Ours" });
      await refused("mo@agency.mil", "POST", "/api/teams", { name: "Mine" });
      const t = (await as("mo@agency.mil", "GET", "/api/teams")).find((x: Json) => x.id === teams["Data platform"]);
      expect([t.name, t.size, t.can]).toEqual(["Data", 3, []]);
    },

    async test_7_one_team_per_person() {
      await as("root@agency.mil", "PATCH", `/api/people/${ids.sam}`, { team_id: teams.Web });
      const ts = await as("root@agency.mil", "GET", "/api/teams");
      expect(ts.map((t: Json) => [t.name, t.size])).toEqual([["Data", 2], ["Web", 2]]);
      await refused("root@agency.mil", "PATCH", `/api/people/${ids.sam}`, { team_id: 999 }, 404);
      await refused("root@agency.mil", "PATCH", `/api/people/${ids.sam}`, { team_id: "Web" }, 400);
      await refused("root@agency.mil", "PATCH", `/api/people/${ids.sam}`, { role: "owner" }, 400);
    },

    async test_8_listed_admins_stay_admins() {
      await refused("root@agency.mil", "PATCH", `/api/people/${ids.root}`, { role: "member" }, 400);
      // an admin the list doesn't name may stop being one, by their own hand too: --admins always leaves an admin (#771)
      await as("root@agency.mil", "PATCH", `/api/people/${ids.kim}`, { role: "admin" });
      expect((await as("kim@agency.mil", "PATCH", `/api/people/${ids.kim}`, { role: "member" })).role).toBe("member");
      // someone listed who signs in later is an admin from the start
      expect((await as("other@agency.mil", "GET", "/api/me")).person.role).toBe("admin");
    },

    async test_9_plans_have_an_optional_team() {
      const p = await as("pat@agency.mil", "POST", "/api/plans", { name: "Team plan", data: plan() });
      expect(p.team).toBeNull();
      // members can't set it; a PM only between their own team and none; an admin anywhere
      await refused("mo@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams["Data platform"] });
      await refused("pat@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams.Web });
      const got = await as("pat@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams["Data platform"] });
      expect(got.team).toBe(teams["Data platform"]);
      await refused("wes@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams.Web });
      await refused("pat@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams.Web });
      expect((await as("mo@agency.mil", "GET", "/api/plans")).find((x: Json) => x.id === p.id).team).toBe(teams["Data platform"]);
      const ch = await as("mo@agency.mil", "GET", `/api/plans/${p.id}/changes`);
      expect([ch[0].field, ch[0].old, ch[0].new, ch[0].user]).toEqual(["Team", "", "Data", "Pat Manager"]);
      await refused("root@agency.mil", "PATCH", "/api/plans/" + p.id, { team: 999 }, 404);
      // a refused team leaves the rest of the request unapplied: nothing archived, nothing logged
      await refused("root@agency.mil", "PATCH", "/api/plans/" + p.id, { archived: true, team: 999 }, 404);
      expect((await as("mo@agency.mil", "GET", "/api/plans/" + p.id)).archived).toBe(false);
      expect((await as("mo@agency.mil", "GET", `/api/plans/${p.id}/changes`)).length).toBe(ch.length);
      await as("root@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams.Web });
      await as("root@agency.mil", "PATCH", "/api/plans/" + p.id, { team: teams["Data platform"] });
      // deleting the team leaves its plans and people with none
      await as("root@agency.mil", "DELETE", `/api/teams/${teams["Data platform"]}`);
      expect((await as("mo@agency.mil", "GET", "/api/plans/" + p.id)).team).toBeNull();
      expect((await as("mo@agency.mil", "GET", "/api/me")).person.team_id).toBeNull();
    },

    async test_9z_team_members_from_the_team() {
      // #489: membership changes from a team's dialog and the People tab are this same PATCH, one per person.
      const a = (await as("root@agency.mil", "POST", "/api/teams", { name: "Alpha" })).id, b = (await as("root@agency.mil", "POST", "/api/teams", { name: "Beta" })).id;
      await as("root@agency.mil", "PATCH", `/api/people/${ids.pat}`, { team_id: a, role: "pm" });
      await as("root@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: a });
      await as("root@agency.mil", "PATCH", `/api/people/${ids.kim}`, { team_id: a });
      // a PM can't move a member onto another team, only take them off theirs
      await refused("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: b });
      expect((await as("pat@agency.mil", "PATCH", `/api/people/${ids.mo}`, { team_id: null })).team_id).toBeNull();
      // an admin moves someone between teams; a PM who leaves their team becomes a member
      expect((await as("root@agency.mil", "PATCH", `/api/people/${ids.kim}`, { team_id: b })).team_id).toBe(b);
      const moved = await as("root@agency.mil", "PATCH", `/api/people/${ids.pat}`, { team_id: b });
      expect([moved.team_id, moved.role]).toEqual([b, "member"]);
      // unless the move names the role
      const back = await as("root@agency.mil", "PATCH", `/api/people/${ids.pat}`, { team_id: a, role: "pm" });
      expect([back.team_id, back.role]).toEqual([a, "pm"]);
      const self = await as("pat@agency.mil", "PATCH", `/api/people/${ids.pat}`, { team_id: null });
      expect([self.team_id, self.role]).toEqual([null, "member"]);
      // a PM with no team who joins one stays a PM
      await as("root@agency.mil", "PATCH", `/api/people/${ids.wes}`, { team_id: null, role: "pm" });
      const joined = await as("root@agency.mil", "PATCH", `/api/people/${ids.wes}`, { team_id: a });
      expect([joined.team_id, joined.role]).toEqual([a, "pm"]);
    },
  }, test);
});

describe("PeopleOffTest", () => {
  test("without a sign-in nothing changes and people and teams are hidden", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp);
    try {
      const [, me] = await request(srv.port, "GET", "/api/me");
      expect(me).toEqual({ signin: false, person: null, team: null, locked: [] });
      for (const [method, path] of [["GET", "/api/people"], ["GET", "/api/teams"], ["POST", "/api/teams"], ["PATCH", "/api/people/1"]]) {
        const [code] = await request(srv.port, method!, path!, method === "GET" ? undefined : { name: "x" });
        expect([path, code]).toEqual([path, 404]);
      }
      const [, p] = await request(srv.port, "POST", "/api/plans", { name: "P", data: plan() });
      expect(Object.keys(p)).not.toContain("team");
      const [code] = await request(srv.port, "PATCH", "/api/plans/" + p.id, { team: 1 });
      expect(code).toBe(400);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });

  test("--admins needs a sign-in", async () => {
    const tmp = tempDir();
    try {
      const r = await runServer(["--port", String(freePort()), "--data", tmp, "--admins", "a@b.c"]);
      expect(r.code).not.toBe(0);
      expect(r.stderr).toContain("--admins names people by their sign-in id");
    } finally {
      removeDir(tmp);
    }
  });

  test("--sign-out-url reaches the page only behind a sign-in", async () => {
    const tmp = tempDir();
    try {
      const plain = await startServer(tmp, ["--trust-user-header", "Remote-User"]);
      try {
        expect((await request(plain.port, "GET", "/api/health"))[1].sign_out).toBeUndefined();
      } finally {
        await stopServer(plain);
      }
      const srv = await startServer(tmp, ["--trust-user-header", "Remote-User"], { PLANNER_SIGN_OUT_URL: "/oauth2/sign_out" });
      try {
        expect((await request(srv.port, "GET", "/api/health"))[1].sign_out).toBe("/oauth2/sign_out");
      } finally {
        await stopServer(srv);
      }
      const alone = await runServer(["--port", String(freePort()), "--data", tmp, "--sign-out-url", "/oauth2/sign_out"]);
      expect([alone.code !== 0, alone.stderr.includes("--sign-out-url signs people out")]).toEqual([true, true]);
      const bad = await runServer(["--port", String(freePort()), "--data", tmp, "--trust-user-header", "Remote-User", "--sign-out-url", "javascript:alert(1)"]);
      expect([bad.code !== 0, bad.stderr.includes("--sign-out-url needs a path")]).toEqual([true, true]);
    } finally {
      removeDir(tmp);
    }
  });
});
