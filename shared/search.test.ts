import { describe, expect, test } from "bun:test";
import { matches, parseQuery, snippet, type Fields } from "./search";

const item = (o: Partial<Fields> = {}): Fields => ({ type: "task", status: ["todo"], owner: "jo smith", release: "r2", plan: "data platform", hay: "load orders\nt-1\njo smith", notes: "waits on the vendor's export", ...o });

describe("parseQuery", () => {
  test("splits words from filters, with quoted values and late/at-risk", () => {
    expect(parseQuery('Orders type:task plan:"Data platform" late at-risk owner:jo')).toEqual({ words: ["orders"], f: { type: "task", plan: "data platform", owner: "jo" }, late: true, risk: true });
  });
  test("an unknown key is a word, an empty filter is ignored", () => {
    expect(parseQuery("foo:bar owner:")).toEqual({ words: ["foo:bar"], f: {}, late: false, risk: false });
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

describe("snippet", () => {
  test("shows the notes around a word found only there", () => {
    expect(snippet("Waits on the vendor's export", "load orders", ["vendor"])).toBe("Waits on the vendor's export");
    expect(snippet("Waits on the vendor's export", "vendor", ["vendor"])).toBe("");
    expect(snippet("x".repeat(100) + " vendor " + "y".repeat(100), "", ["vendor"], 40)).toMatch(/^…x{19} vendor y{13}…$/);
  });
});
