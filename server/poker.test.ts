import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Person } from "./access";
import type { Dict } from "./compat";
import { routePoker, sessions } from "./poker";

const person = (id: number, name: string): Person => ({ id, login: name.toLowerCase(), name, proxy_name: "", team_id: null, role: "member", ext_id: null, created: 0, rev: 1, floating_allowance: null, capacity_pct: null, last_seen: null, groups: null });
// Typed and pasted stories never touch the database.
const con = {} as Database;
const call = (me: Person, method: string, path: string, b: Dict = {}) => routePoker(method, ["poker", ...path.split("/").filter(Boolean)], new Map(), b, con, me, me.name)!;

test("someone who voted keeps their seat and their card in the reveal while away; here counts only who is present", () => {
  const mo = person(1, "Mo"), nia = person(2, "Nia"), ann = person(3, "Ann");
  const s = call(mo, "POST", "", { name: "S" })[0] as Dict, id = s.id as string;
  const cur = (call(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict).current;
  call(mo, "POST", `${id}/vote`, { card: "13", story: cur });
  call(nia, "POST", `${id}/vote`, { card: "3", story: cur });
  call(ann, "POST", `${id}/join`);
  // Mo and Ann went to another tab a minute ago; only Mo had voted.
  for (const pid of [1, 3]) sessions.get(id)!.people.get(pid)!.seen -= 60;
  const r = call(nia, "POST", `${id}/reveal`, { story: cur })[0] as { here: number; people: { name: string; card?: string }[] };
  expect(r.here).toBe(1);
  expect(r.people.map(p => [p.name, p.card])).toEqual([["Mo", "13"], ["Nia", "3"]]);
});
