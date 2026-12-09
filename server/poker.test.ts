import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Person } from "./access";
import type { Dict } from "./compat";
import { clock, consensus, DECKS, deckSp, routePoker, sessions } from "./poker";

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

test("the vote timer reveals for everyone at the server's end time, counted down in the view", () => {
  const mo = person(11, "Mo"), nia = person(12, "Nia");
  let t = 1_000_000;
  const real = clock.now;
  clock.now = () => t;
  try {
    const id = (call(mo, "POST", "", { name: "Timed" })[0] as Dict).id as string;
    let s = call(mo, "POST", `${id}/options`, { timer: 30 })[0] as Dict;
    // No story yet: nothing to time.
    expect(s.ends_in).toBeNull();
    s = call(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict;
    expect(s.ends_in).toBe(30);
    call(nia, "POST", `${id}/vote`, { card: "8", story: s.current });
    t += 29.5;
    s = call(mo, "GET", id)[0] as Dict;
    expect([s.revealed, s.ends_in]).toEqual([false, 0.5]);
    t += 1;
    // The first request after the end reveals, whoever sends it; a vote then is too late.
    s = call(mo, "GET", id)[0] as Dict;
    expect([s.revealed, s.ends_in]).toEqual([true, null]);
    expect(call(mo, "POST", `${id}/vote`, { card: "3", story: s.current })[1]).toBe(409);
    // Vote again restarts the timer from now; turning it off stops it.
    s = call(mo, "POST", `${id}/revote`, { story: s.current })[0] as Dict;
    expect(s.ends_in).toBe(30);
    s = call(nia, "POST", `${id}/options`, { timer: 0 })[0] as Dict;
    t += 60;
    s = call(mo, "GET", id)[0] as Dict;
    expect([s.revealed, s.ends_in]).toEqual([false, null]);
  } finally {
    clock.now = real;
  }
});

test("consensus: unanimous, within one card on the deck, and what falls back to picking by hand", () => {
  const fib = DECKS.fib;
  expect(consensus(["5", "5", "coffee"], fib, "same")).toBe(5);
  expect(consensus(["5", "8"], fib, "same")).toBeNull();
  expect(consensus(["5", "8", "8"], fib, "near")).toBe(8);
  expect(consensus(["5", "5", "8"], fib, "near")).toBe(5);
  expect(consensus(["5", "8"], fib, "near")).toBe(8);
  expect(consensus(["3", "8"], fib, "near")).toBeNull();
  expect(consensus(["5", "5", "?"], fib, "same")).toBeNull();
  expect(consensus(["5"], fib, "same")).toBeNull();
  expect(consensus(["4", "8"], DECKS.pow2, "near")).toBe(8);
  expect(consensus(["5", "5"], fib, "off")).toBeNull();
});

test("consensus on T-shirt sizes saves their points, or nothing with size_points off (#402)", () => {
  const on = deckSp({ deck: "tshirt", size_points: true }), off = deckSp({ deck: "tshirt", size_points: false });
  expect(consensus(["M", "M"], DECKS.tshirt, "same", on)).toBe(3);
  expect(consensus(["L", "XL", "XL"], DECKS.tshirt, "near", on)).toBe(8);
  expect(consensus(["M", "M"], DECKS.tshirt, "same", off)).toBeNull();
});

test("near on a team deck means next to each other in points, not in the deck's order (#403)", () => {
  const deck = ["8", "1", "3", "Day"], sp = [8, 1, 3, 5];
  expect(consensus(["3", "Day"], deck, "near", sp)).toBe(5);
  expect(consensus(["3", "8"], deck, "near", sp)).toBeNull();
  expect(consensus(["Day", "Day"], deck, "same", [8, 1, 3, null])).toBeNull();
});
