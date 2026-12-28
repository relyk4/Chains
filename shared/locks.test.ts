import { describe, expect, test } from "bun:test";
import { lockedChange, lockedSay, normLocks } from "./locks";

const plan = (items: Record<string, unknown>[]) => ({ items });
const t = (o: Record<string, unknown> = {}) => ({ id: "t1", type: "task", parent: "f1", name: "T", status: "todo", due: "", deps: [], ...o });

describe("field locks (#421)", () => {
  test("normLocks keeps known keys once, in order", () => {
    expect(normLocks(["status", "x", "dates", "status"])).toEqual(["dates", "status"]);
    expect(normLocks("dates")).toEqual([]);
  });
  test("a change to a locked group is named; other fields and blank-to-blank are free", () => {
    const a = plan([t()]);
    expect(lockedChange(a, plan([t({ due: "2030-01-01" })]), ["dates"])).toBe("Planned dates");
    expect(lockedChange(a, plan([t({ name: "New", notes: "x" })]), ["dates", "status", "owner"])).toBeNull();
    expect(lockedChange(a, plan([t({ owner: "" })]), ["owner"])).toBeNull();
    expect(lockedChange(a, plan([t({ status: "done" })]), [])).toBeNull();
  });
  test("structure: adding, removing or moving an item", () => {
    const a = plan([t()]);
    expect(lockedChange(a, plan([t(), t({ id: "t2" })]), ["structure"])).toBe("Adding, removing and moving items");
    expect(lockedChange(a, plan([]), ["structure"])).toBe("Adding, removing and moving items");
    expect(lockedChange(a, plan([t({ parent: "f2" })]), ["structure"])).toBe("Adding, removing and moving items");
    expect(lockedChange(a, plan([t(), t({ id: "t2", due: "2030-01-01" })]), ["dates"])).toBe("Planned dates");
    expect(lockedChange(a, plan([t(), t({ id: "t2" })]), ["dates", "status"])).toBeNull();
    expect(lockedChange(plan([t(), t({ id: "t2" })]), plan([t({ id: "t2" }), t()]), ["structure"])).toBe("Adding, removing and moving items");
    expect(lockedChange(a, plan([t({ type: "ms" })]), ["structure"])).toBe("Adding, removing and moving items");
  });
  test("dependencies (#628): a new item with no dependencies is free; adding or removing one is locked", () => {
    const a = plan([t()]), d = ["links"];
    expect(lockedChange(a, plan([t(), t({ id: "t2" })]), d)).toBeNull();
    expect(lockedChange(a, plan([t({ deps: undefined })]), d)).toBeNull();
    expect(lockedChange(a, plan([t(), t({ id: "t2", deps: [{ id: "t1" }] })]), d)).toBe("Dependencies");
    expect(lockedChange(a, plan([t({ deps: [{ id: "t0" }] })]), d)).toBe("Dependencies");
    expect(lockedChange(plan([t({ deps: [{ id: "t0" }] })]), plan([t()]), d)).toBe("Dependencies");
  });
  test("a deleted or moved item is named as that, not by the links and dates it takes along (#630)", () => {
    const all = ["dates", "links", "structure"], a = plan([t(), t({ id: "t2", due: "2030-01-01", deps: [{ id: "t1" }] })]);
    expect(lockedChange(a, plan([t({ id: "t2", due: "2030-01-01" })]), all)).toBe("Adding, removing and moving items");
    expect(lockedChange(plan([t()]), plan([t({ parent: "f2", due: "2030-01-01" })]), all)).toBe("Adding, removing and moving items");
    expect(["Planned dates", "Status", "Adding, removing and moving items"].map(n => lockedSay(n))).toEqual([
      "Planned dates are locked on this plan: only its managers can change them", "Status is locked on this plan: only its managers can change it",
      "Adding, removing and moving items are locked on this plan: only its managers can do that"]);
  });
  // The five stored shapes of the ticket, and the old short form (just the id): the page fills every one in to FULL.
  const FULL = { id: "t0", type: "FS", lag: 0, st: "auto", note: "" };
  const SHAPES: unknown[] = [{ id: "t0" }, { id: "t0", type: "FS" }, { id: "t0", type: "FS", lag: 0 }, { id: "t0", type: "FS", lag: 0, st: "auto" }, { id: "t0", type: "FS", lag: 0, note: "" }, "t0"];
  const linked = (l: unknown, o: Record<string, unknown> = {}) => plan([t({ deps: [l], ...o })]);
  test("dependencies (#769): a link field the stored plan leaves out is its default, both ways", () => {
    for (const s of SHAPES) {
      expect([s, lockedChange(linked(s), linked(FULL, { name: "Renamed" }), ["links"])]).toEqual([s, null]);
      expect([s, lockedChange(linked(FULL), linked(s, { name: "Renamed" }), ["links"])]).toEqual([s, null]);
    }
    // null where a field would be, and the fields written in another order, read the same too
    expect(lockedChange(linked({ note: null, st: null, lag: null, type: null, id: "t0" }), linked(FULL), ["links"])).toBeNull();
    expect(lockedChange(linked({ note: "", st: "auto", lag: 0, type: "FS", id: "t0" }), linked(FULL), ["links"])).toBeNull();
  });
  test("dependencies (#769): a real change is still locked, from a field left out and to one left out", () => {
    const CHANGES: [string, unknown][] = [["type", "SS"], ["lag", 2], ["lag", -1], ["st", "blocked"], ["note", "waits on the vendor"]];
    for (const s of SHAPES) for (const [f, v] of CHANGES) {
      const was = typeof s === "string" ? { id: s } : s as Record<string, unknown>, set = { ...FULL, [f]: v }, left = Object.fromEntries(Object.entries(FULL).filter(([k]) => k !== f));
      // stored without the field (or with its default), saved with another value
      expect([s, f, v, lockedChange(linked(s), linked(set), ["links"])]).toEqual([s, f, v, "Dependencies"]);
      // stored with another value, saved in the short shape or with the field left out
      expect([s, f, v, lockedChange(linked({ ...was, [f]: v }), linked(s), ["links"])]).toEqual([s, f, v, "Dependencies"]);
      expect([f, v, lockedChange(linked(set), linked(left), ["links"])]).toEqual([f, v, "Dependencies"]);
    }
    // another item, a link added, removed or reordered, and a moved line are changes as before
    expect(lockedChange(linked({ id: "t0" }), linked({ ...FULL, id: "t9" }), ["links"])).toBe("Dependencies");
    expect(lockedChange(linked({ id: "t0" }), plan([t({ deps: [FULL, { ...FULL, id: "t9" }] })]), ["links"])).toBe("Dependencies");
    expect(lockedChange(plan([t({ deps: [{ id: "t0" }, { id: "t9" }] })]), plan([t({ deps: [{ ...FULL, id: "t9" }, FULL] })]), ["links"])).toBe("Dependencies");
    expect(lockedChange(linked({ id: "t0" }), linked({ ...FULL, nudge: { x: 8 } }), ["links"])).toBe("Dependencies");
    expect(lockedChange(linked({ id: "t0" }), plan([t()]), ["links"])).toBe("Dependencies");
    // only the Dependencies lock reads links
    expect(lockedChange(linked({ id: "t0" }), linked({ ...FULL, type: "SS" }), ["status", "dates"])).toBeNull();
  });
  test("status (#769): a status the stored item leaves out is the one it starts in, both ways", () => {
    const item = (type: string, o: Record<string, unknown> = {}) => plan([{ id: "x1", type, parent: null, name: "X", ...o }]), s = ["status"];
    for (const [type, def, other] of [["task", "todo", "done"], ["ms", "todo", "done"], ["obj", "todo", "doing"], ["feat", "todo", "blocked"], ["ext", "pending", "delivered"]] as const) {
      for (const none of [{}, { status: "" }, { status: null }]) {
        expect([type, none, lockedChange(item(type, none), item(type, { status: def, name: "Renamed" }), s)]).toEqual([type, none, null]);
        expect([type, none, lockedChange(item(type, { status: def }), item(type, { ...none, name: "Renamed" }), s)]).toEqual([type, none, null]);
        expect([type, none, lockedChange(item(type, none), item(type, { status: other }), s)]).toEqual([type, none, "Status"]);
        expect([type, none, lockedChange(item(type, { status: other }), item(type, none), s)]).toEqual([type, none, "Status"]);
      }
      expect(lockedChange(item(type, { status: def }), item(type, { status: other }), s)).toBe("Status");
    }
    // an external's default is not a task's
    expect(lockedChange(item("ext"), item("ext", { status: "todo" }), s)).toBe("Status");
    expect(lockedChange(item("task"), item("task", { status: "pending" }), s)).toBe("Status");
  });
});
