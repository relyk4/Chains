import { describe, expect, test } from "bun:test";
import { lockedChange, normLocks } from "./locks";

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
});
