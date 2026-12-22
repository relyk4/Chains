import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Person } from "./access";
import type { Dict } from "./compat";
import { clock, consensus, DECKS, deckSp, loadPokerArchive, POKER_SCHEMA, routePoker, sessions } from "./poker";

const person = (id: number, name: string): Person => ({ id, login: name.toLowerCase(), name, proxy_name: "", team_id: null, role: "member", ext_id: null, created: 0, rev: 1, floating_allowance: null, capacity_pct: null, cap_counted: 1, last_seen: null, groups: null, pw_hash: null, pw_temp: 0 });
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

test("only whoever started the session or an admin reveals by hand, and anyone does once they're gone (#781)", () => {
  const mo = person(21, "Mo"), nia = person(22, "Nia"), ada = { ...person(23, "Ada"), role: "admin" as const };
  const id = (call(mo, "POST", "", { name: "S" })[0] as Dict).id as string;
  const cur = (call(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict).current;
  call(nia, "POST", `${id}/vote`, { card: "3", story: cur });
  const [r, code] = call(nia, "POST", `${id}/reveal`, { story: cur }) as [Dict, number];
  expect([code, r.error, (r.session as Dict).revealed, (r.session as Dict).lead, (r.session as Dict).can_reveal]).toEqual([403, "Only Mo or an admin can reveal the cards", false, "Mo", false]);
  expect((call(ada, "POST", `${id}/reveal`, { story: cur })[0] as Dict).revealed).toBe(true);
  call(mo, "POST", `${id}/revote`, { story: cur });
  // Mo went to another tab a minute ago: nobody is in charge, so Nia reveals.
  sessions.get(id)!.people.get(21)!.seen -= 60;
  const s = call(nia, "POST", `${id}/reveal`, { story: cur })[0] as Dict;
  expect([s.revealed, s.lead, s.can_reveal]).toEqual([true, null, true]);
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

test("anyone starts the 3, 2, 1 countdown, which turns the cards over at its end and never moves the end back (#819)", () => {
  const mo = person(31, "Mo"), nia = person(32, "Nia");
  let t = 1_000_500;
  const real = clock.now;
  clock.now = () => t;
  try {
    const id = (call(mo, "POST", "", { name: "Count" })[0] as Dict).id as string;
    let s = call(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict;
    const cur = s.current;
    // A new session shows no clock and runs no timer.
    expect([(s.options as Dict).clock, s.ends_in]).toEqual([false, null]);
    call(nia, "POST", `${id}/vote`, { card: "8", story: cur });
    // Nia isn't in charge: Reveal cards is refused, the countdown is hers to start.
    expect(call(nia, "POST", `${id}/reveal`, { story: cur })[1]).toBe(403);
    s = call(nia, "POST", `${id}/countdown`, { story: cur })[0] as Dict;
    expect([s.revealed, s.ends_in]).toEqual([false, 3]);
    // A card picked while it counts still lands; starting it again doesn't start it over.
    t += 2;
    expect(call(mo, "POST", `${id}/vote`, { card: "5", story: cur })[1]).toBe(200);
    s = call(mo, "POST", `${id}/countdown`, { story: cur })[0] as Dict;
    expect([s.revealed, s.ends_in]).toEqual([false, 1]);
    t += 1.5;
    s = call(nia, "GET", id)[0] as Dict;
    expect([s.revealed, s.ends_in, (s.people as Dict[]).map(p => p.card)]).toEqual([true, null, ["5", "8"]]);
    // Once revealed there is nothing to count down to; a countdown for a story the round has left is refused.
    expect((call(nia, "POST", `${id}/countdown`, { story: cur })[0] as Dict).ends_in).toBeNull();
    expect(call(nia, "POST", `${id}/countdown`, { story: "gone" })[1]).toBe(409);
    // With a vote timer running it brings the end forward to three seconds; with less than that left, it leaves it.
    call(mo, "POST", `${id}/options`, { timer: 30 });
    s = call(mo, "POST", `${id}/revote`, { story: cur })[0] as Dict;
    expect(s.ends_in).toBe(30);
    expect((call(nia, "POST", `${id}/countdown`, { story: cur })[0] as Dict).ends_in).toBe(3);
    t += 2.5;
    expect((call(nia, "POST", `${id}/countdown`, { story: cur })[0] as Dict).ends_in).toBe(0.5);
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

test("a round left open reveals at its time, not when everyone here has voted, and is kept until then (#404)", () => {
  const db = new Database(":memory:");
  db.run(POKER_SCHEMA);
  const mo = person(21, "Mo"), nia = person(22, "Nia");
  let t = 1_000_500;
  const real = clock.now;
  clock.now = () => t;
  const go = (me: Person, method: string, path: string, b: Dict = {}) => routePoker(method, ["poker", ...path.split("/").filter(Boolean)], new Map(), b, db, me, me.name)!;
  try {
    const id = (go(mo, "POST", "", { name: "Async" })[0] as Dict).id as string;
    const cur = (go(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict).current;
    expect(go(mo, "POST", `${id}/options`, { reveal_at: t + 15 * 86400 })[1]).toBe(400);
    go(mo, "POST", `${id}/options`, { reveal_at: t + 2 * 86400, auto_reveal: true });
    expect((go(mo, "POST", `${id}/vote`, { card: "5", story: cur })[0] as Dict).revealed).toBe(false);
    // A day later, after a restart: the session and Mo's vote are back; Nia votes; still waiting past the idle sweep.
    t += 86400;
    sessions.delete(id);
    loadPokerArchive(db);
    go(nia, "POST", `${id}/vote`, { card: "8", story: cur });
    t += 86400 + 1;
    const s = go(nia, "GET", id)[0] as Dict;
    expect([s.revealed, (s.options as Dict).reveal_at]).toEqual([true, null]);
    expect((s.people as Dict[]).map(p => p.card)).toEqual(["5", "8"]);
    expect(db.query("SELECT COUNT(*) n FROM poker_open").get()).toEqual({ n: 0 });
  } finally {
    clock.now = real;
  }
});

test("a due open round reveals and auto-points on the sweep, with nobody opening it; a revealed round can't be left open (#404)", () => {
  const db = new Database(":memory:");
  db.run(POKER_SCHEMA);
  const mo = person(31, "Mo"), nia = person(32, "Nia");
  let t = 3_000_000;
  const real = clock.now;
  clock.now = () => t;
  const go = (me: Person, method: string, path: string, b: Dict = {}) => routePoker(method, ["poker", ...path.split("/").filter(Boolean)], new Map(), b, db, me, me.name)!;
  try {
    const id = (go(mo, "POST", "", { name: "Sweep" })[0] as Dict).id as string;
    const cur = (go(mo, "POST", `${id}/stories`, { stories: [{ title: "T" }] })[0] as Dict).current;
    go(mo, "POST", `${id}/options`, { reveal_at: t + 86400, auto_point: "same", timer: 60 });
    expect((go(mo, "GET", id)[0] as Dict).ends_in).toBeNull();
    go(mo, "POST", `${id}/vote`, { card: "5", story: cur });
    go(nia, "POST", `${id}/vote`, { card: "5", story: cur });
    t += 86400 + 13 * 3600;
    // Only the list is asked: the sweep reveals the round, saves the agreed 5 and keeps the session.
    const list = go(nia, "GET", "")[0] as { sessions: Dict[] };
    expect(list.sessions.find(x => x.id === id)?.reveal_at).toBeNull();
    const s = sessions.get(id)!;
    expect([s.revealed, s.stories[0]!.sp]).toEqual([true, 5]);
    expect(go(mo, "POST", `${id}/options`, { reveal_at: t + 3600 })).toEqual([{ error: "Leave a round open while it's being voted on" }, 409]);
  } finally {
    clock.now = real;
  }
});
