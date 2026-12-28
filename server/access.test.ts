// can() and canSee(): the one permission rule for shared team data (#135), over every kind of person and record.
import { describe, expect, test } from "bun:test";
import { can, canPriv, canSee, type Need, type Person, type Role, type Scope } from "./access";

const T1 = 1, T2 = 2;
const person = (id: number, role: Role, team_id: number | null): Person => ({ id, login: `p${id}`, name: "", proxy_name: "", team_id, role, ext_id: null, created: 0, rev: 1, floating_allowance: null, capacity_pct: null, cap_counted: 1, last_seen: null, groups: null, pw_hash: null, pw_temp: 0 });

const ADMIN = person(1, "admin", null), PM1 = person(2, "pm", T1), PM2 = person(3, "pm", T2), MEMBER = person(4, "member", T1);
const OTHER = person(5, "member", T1), LONER = person(6, "member", null), PM0 = person(7, "pm", null);

// Records: a member's own record in team 1, someone else's in team 1, a team 2 record, a team-wide team 1 record.
const OWN = { team_id: T1, person_id: MEMBER.id }, OTHERS = { team_id: T1, person_id: OTHER.id };
const T2REC = { team_id: T2, person_id: PM2.id }, TEAM1 = { team_id: T1 }, LONERS = { team_id: null, person_id: LONER.id };

describe("can", () => {
  const cases: [string, Person, Need, Scope, boolean][] = [
    ["admin, anything", ADMIN, "admin", TEAM1, true],
    ["admin, another team's record", ADMIN, "team", T2REC, true],
    ["admin, someone's own record", ADMIN, "self", OWN, true],
    ["PM of the team, a member's record", PM1, "self", OWN, true],
    ["PM of the team, the team", PM1, "team", TEAM1, true],
    ["PM of the team, admin-only", PM1, "admin", TEAM1, false],
    ["PM of another team, a member's record", PM2, "self", OWN, false],
    ["PM of another team, the team", PM2, "team", TEAM1, false],
    ["PM with no team manages nothing", PM0, "team", { team_id: null }, false],
    ["member, own record", MEMBER, "self", OWN, true],
    ["member, someone else's record", MEMBER, "self", OTHERS, false],
    ["member, the team", MEMBER, "team", TEAM1, false],
    ["member, another team's record", MEMBER, "self", T2REC, false],
    ["no team, own record", LONER, "self", LONERS, true],
    ["no team, a team's record", LONER, "self", OWN, false],
    ["no team, the team", LONER, "team", TEAM1, false],
  ];
  for (const [name, me, need, rec, want] of cases) test(name, () => expect(can(me, need, rec)).toBe(want));
});

// Manage sprints (#748) on team 1: by role, or by a grant for that very team.
describe("canPriv", () => {
  const on = (team_id: number) => [{ team_id, priv: "sprints" as const }];
  const cases: [string, Person, boolean, boolean][] = [["admin", ADMIN, true, true], ["PM of the team", PM1, true, true], ["PM of another team", PM2, false, true], ["PM with no team", PM0, false, true],
    ["member", MEMBER, false, true], ["no team", LONER, false, true]];
  for (const [name, me, without, granted] of cases) test(name, () => expect([canPriv(me, "sprints", T1, []), canPriv(me, "sprints", T1, on(T1)), canPriv(me, "sprints", T1, on(T2))]).toEqual([without, granted, without]));
  test("no team is nobody's but an admin's", () => expect([canPriv(MEMBER, "sprints", null, on(T1)), canPriv(PM0, "sprints", null, [])]).toEqual([false, false]));
});

describe("canSee", () => {
  const cases: [string, Person, Scope, boolean][] = [
    ["admin, any team", ADMIN, T2REC, true],
    ["PM of the team", PM1, OWN, true],
    ["PM of another team", PM2, OWN, false],
    ["member, own team", MEMBER, OTHERS, true],
    ["member, another team", MEMBER, T2REC, false],
    ["no team, own record", LONER, LONERS, true],
    ["no team, a team's record", LONER, TEAM1, false],
  ];
  for (const [name, me, rec, want] of cases) test(name, () => expect(canSee(me, rec)).toBe(want));
});
