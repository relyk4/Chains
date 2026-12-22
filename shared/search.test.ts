import { describe, expect, test } from "bun:test";
import { matches, parseQuery, snippet, type Fields } from "./search";

const item = (o: Partial<Fields> = {}): Fields => ({ type: "task", status: ["todo"], owner: "jo smith", release: "r2", plan: "data platform", hay: "load orders\nt-1\njo smith", notes: "waits on the vendor's export", ...o });

describe("parseQuery", () => {
  test("splits words from filters, with quoted values and late/at-risk", () => {
    expect(parseQuery('Orders type:task plan:"Data platform" late at-risk owner:jo')).toMatchObject({ words: ["orders"], f: { type: "task", plan: "data platform", owner: "jo" }, late: true, risk: true });
  });
  test("an unknown key is a word, an empty filter is ignored", () => {
    expect(parseQuery("foo:bar owner:")).toMatchObject({ words: ["foo:bar"], f: {}, late: false, risk: false });
  });
});

describe("matches", () => {
  test("words match the name or the notes; every filter must hold", () => {
    expect(matches(item(), parseQuery("vendor orders"))).toBe(true);
    expect(matches(item(), parseQuery("type:feature orders"))).toBe(false);
    expect(matches(item(), parseQuery("type:tasks owner:jo release:r2 status:to"))).toBe(true);
    expect(matches(item(), parseQuery("plan:other"))).toBe(false);
    expect(matches(item({ labels: ["backend", "quality"] }), parseQuery("label:qual"))).toBe(true);
    expect(matches(item({ labels: ["backend"] }), parseQuery("label:design"))).toBe(false);
    expect(matches(item(), parseQuery("label:backend"))).toBe(false);
    expect(matches(item(), parseQuery("late"))).toBe(false);
    expect(matches(item({ late: true }), parseQuery("late"))).toBe(true);
  });
});

describe("AND, OR, NOT, parentheses and comparisons (#387)", () => {
  const x = item({ labels: ["backend"], sprint: "Sprint 4", pi: "PI 2", due: "2027-01-10", start: "2027-01-02", sp: 5 });
  const m = (q: string, f = x) => matches(f, parseQuery(q));
  test("OR, NOT and parentheses; adjacent terms are AND; only upper-case operators join", () => {
    expect(m("owner:kim OR owner:jo")).toBe(true);
    expect(m("owner:kim OR NOT label:backend")).toBe(false);
    expect(m("(owner:kim OR label:back) AND type:task")).toBe(true);
    expect(m("NOT (owner:jo AND label:backend)")).toBe(false);
    expect(m("orders and")).toBe(false);
    expect(m("(owner:jo")).toBe(true);
  });
  test("dates and story points compare; none finds the unset; a bad value is reported, not matched", () => {
    expect([m("due<2027-01-15"), m("due>2027-01-15"), m("due:2027-01-10"), m("start>=2027-01-02"), m("sp>=5"), m("sp>5")]).toEqual([true, false, true, true, true, false]);
    expect([m("due:none"), m("due:none", item()), m("sp<3", item())]).toEqual([false, true, false]);
    expect(parseQuery("due<soon").err).toContain("due<soon");
    // #685: a day that doesn't exist is refused like any other bad date, not compared as text.
    expect(parseQuery("due<2027-13-45")).toMatchObject({ expr: null, err: "Not understood: due<2027-13-45. Dates are YYYY-MM-DD; sp takes a number." });
    expect([parseQuery("due<2027-02-31").err, parseQuery("start>=2027-02-30").err].map(Boolean)).toEqual([true, true]);
    expect([m("due<2028-02-29"), parseQuery("due<2028-02-29").err]).toEqual([true, ""]);
    // #562: started: is the actual start, done: the actual end; due: and start: (target end and start) are as before.
    const y = item({ due: "2027-01-10", start: "2027-01-02", started: "2027-01-03", done: "2027-01-09" }), my = (q: string) => m(q, y);
    expect([my("started>2027-01-02"), my("started:2027-01-03"), my("started<2027-01-03"), my("started:none"), m("started:none")]).toEqual([true, true, false, false, true]);
    expect([my("done<=2027-01-09"), my("done>2027-01-09"), my("start:2027-01-02"), my("due:2027-01-10")]).toEqual([true, false, true, true]);
    expect(parseQuery("(".repeat(500))).toMatchObject({ expr: null, err: "A search can be at most 200 characters and 10 words" });
  });
  test("sprint: and pi: match part of the name; adv marks a query with operators or comparisons", () => {
    expect([m('sprint:"sprint 4"'), m("pi:3")]).toEqual([true, false]);
    expect([parseQuery("a b").adv, parseQuery("a OR b").adv, parseQuery("sp>1").adv]).toEqual([false, true, true]);
    expect(parseQuery("owner:jo OR NOT label:x").f).toEqual({ owner: "jo" });
  });
});

describe("snippet", () => {
  test("shows the notes around a word found only there", () => {
    expect(snippet("Waits on the vendor's export", "load orders", ["vendor"])).toBe("Waits on the vendor's export");
    expect(snippet("Waits on the vendor's export", "vendor", ["vendor"])).toBe("");
    expect(snippet("x".repeat(100) + " vendor " + "y".repeat(100), "", ["vendor"], 40)).toMatch(/^…x{19} vendor y{13}…$/);
  });
});

test("an objective's or feature's own Start, Due and late flag match like a task's (#557)", () => {
  const f = item({ type: "feat", start: "2027-01-01", due: "2027-02-01", late: true });
  expect(matches(f, parseQuery("type:feature due<2027-03-01 start>=2027-01-01 late"))).toBe(true);
  expect(matches(item({ type: "obj", due: "" }), parseQuery("due:none"))).toBe(true);
  expect(matches(item({ type: "obj", due: "2027-02-01" }), parseQuery("due>2027-02-01"))).toBe(false);
});
