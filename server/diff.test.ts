import { describe, expect, test } from "bun:test";
import { clip, diff } from "./diff";
import { dumps, loads, type Dict } from "./compat";

const plan = (over: Dict = {}, items: Dict[] = []): Dict => ({
  title: "P",
  releases: [{ id: "r1", name: "R1" }],
  items: [
    { id: "o1", type: "obj", parent: null, name: "Obj", deps: [] },
    { id: "t1", type: "task", parent: "o1", name: "Task", status: "todo", deps: [] },
    { id: "t2", type: "task", parent: "o1", name: "Two", key: "UDM-2", deps: [] },
    ...items,
  ],
  ...over,
});

const rows = (a: Dict, b: Dict) => diff(a, b).map(c => [c[0], c[3], c[4], c[5]]);

describe("diff", () => {
  test("field edits use labels and the readable status, parent and release names", () => {
    const b = plan();
    const t1 = (b.items as Dict[])[1]!;
    Object.assign(t1, { status: "doing", parent: "t2", rel: "r1", owner: "" });
    expect(rows(plan(), b)).toEqual([
      ["t1", "Parent", "Obj", "Two"],
      ["t1", "Status", "Not started", "In progress"],
      ["t1", "Release", "", "R1"],
    ]);
  });

  test("dates read Target/Actual start and end; a milestone's Due and an external's Expected and Delivered keep their words (#562)", () => {
    const xs = [{ id: "m1", type: "ms", name: "M", deps: [] }, { id: "x1", type: "ext", name: "X", deps: [] }];
    const b = plan({}, xs.map(x => ({ ...x }))), it = (id: string) => (b.items as Dict[]).find(i => i.id === id)!;
    Object.assign(it("t1"), { startBy: "2030-01-01", due: "2030-01-05", startedOn: "2030-01-02", doneOn: "2030-01-04" });
    Object.assign(it("o1"), { due: "2030-02-01" });
    Object.assign(it("m1"), { due: "2030-03-01" });
    Object.assign(it("x1"), { due: "2030-04-01", doneOn: "2030-04-02" });
    expect(rows(plan({}, xs), b).map(r => [r[0], r[1]])).toEqual([
      ["o1", "Target end"],
      ["t1", "Target start"], ["t1", "Target end"], ["t1", "Actual start"], ["t1", "Actual end"],
      ["m1", "Due"], ["x1", "Expected"], ["x1", "Delivered"],
    ]);
  });

  test("a plan's own status (#389) and labels (#382) show by name", () => {
    const sts = [{ id: "rev", name: "In review", cat: "doing" }], b = plan({ statuses: sts });
    Object.assign((b.items as Dict[])[1]!, { status: "doing", st: "rev", labels: ["ui", "api"] });
    expect(rows(plan({ statuses: sts }), b)).toEqual([
      ["t1", "Status", "Not started", "In progress"],
      ["t1", "Plan status", "", "In review"],
      ["t1", "Labels", "", "ui, api"],
    ]);
  });

  test("a checklist (#400) logs as its progress and steps", () => {
    const a = plan(), b = plan();
    (a.items as Dict[])[1]!.check = [{ id: "x", t: "One" }, { id: "y", t: "Two" }];
    (b.items as Dict[])[1]!.check = [{ id: "x", t: "One", done: true }, { id: "y", t: "Two" }];
    expect(rows(a, b)).toEqual([["t1", "Checklist", "0 of 2 done: One, Two", "1 of 2 done: One, Two"]]);
    expect(rows(plan(), a)).toEqual([["t1", "Checklist", "", "0 of 2 done: One, Two"]]);
  });

  test("a blank that becomes another blank is not a change, and a new plan logs only its items", () => {
    const b = plan();
    (b.items as Dict[])[1]!.owner = null;
    expect(rows(plan(), b)).toEqual([]);
    expect(rows(null as unknown as Dict, plan()).map(r => r[1])).toEqual(["Created", "Created", "Created", "Created"]);
  });

  test("links: added, changed with lag and note, removed, and a nudge alone is a line position", () => {
    const withDep = (dep: Dict | null) => plan({}, [{ id: "t3", type: "task", name: "Next", deps: dep ? [dep] : [] }]);
    const base = { id: "t1", type: "FS", lag: 0, st: "auto" };
    expect(rows(withDep(null), withDep(base))).toEqual([["t3", "Link added", "", "Task FS"]]);
    expect(rows(withDep(base), withDep({ ...base, lag: -2, note: "why" }))).toEqual([["t3", "Link changed", "Task FS", "Task FS-2 (why)"]]);
    expect(rows(withDep(base), withDep({ ...base, lag: 1.5, st: "blocked" }))).toEqual([["t3", "Link changed", "Task FS", "Task FS+1.5 blocked"]]);
    expect(rows(withDep(base), withDep({ ...base, nudge: { x: 8 } }))).toEqual([["t3", "Line position", "Task FS, automatic", "Task FS, adjusted"]]);
    expect(rows(withDep(base), withDep(null))).toEqual([["t3", "Link removed", "Task FS", ""]]);
  });

  test("priority: one moved task is one line on it, a reorder is one plan line", () => {
    const p = (prio: string[]) => plan({ prio }, [{ id: "t3", type: "task", name: "Three", deps: [] }]);
    expect(rows(p([]), p(["t1", "t2", "t3"]))).toEqual([["plan", "Priority order", "None", "1 Task, 2 UDM-2, 3 Three"]]);
    // Two neighbours swapping: the one that went up is logged.
    expect(rows(p(["t1", "t2", "t3"]), p(["t1", "t3", "t2"]))).toEqual([["t3", "Priority", "3", "2"]]);
    expect(rows(p(["t1", "t3", "t2"]), p(["t1", "t3"]))).toEqual([["t2", "Priority", "3", "Not prioritized"]]);
    expect(rows(p(["t1", "t2", "t3"]), p(["t3", "t2", "t1"]))).toEqual([["plan", "Priority order", "1 Task, 2 UDM-2, 3 Three", "1 Three, 2 UDM-2, 3 Task"]]);
    // Ids that aren't tasks, repeats and deleted tasks are left out.
    expect(rows(p(["t1"]), p(["t1", "t1", "o1", "zz"]))).toEqual([]);
  });

  test("a milestone's row place (#175) is one Position line, named by the row it follows", () => {
    const at = (m: Dict) => plan({}, [{ id: "m1", type: "ms", name: "Gate", deps: [], ...m }]);
    expect(rows(at({ parent: null }), at({ parent: "o1", after: "t1" }))).toEqual([["m1", "Parent", "", "Obj"], ["m1", "Position", "Top section", "After Task"]]);
    expect(rows(at({ parent: "o1", after: "t1" }), at({ parent: "o1", after: "" }))).toEqual([["m1", "Position", "After Task", "First"]]);
    expect(rows(at({ parent: "o1", after: "t1" }), at({ parent: "o1" }))).toEqual([["m1", "Position", "After Task", "Last"]]);
    expect(rows(at({ parent: null }), at({ parent: null, after: "o1" }))).toEqual([["m1", "Position", "Top section", "Between objectives, after Obj"]]);
  });

  test("plan settings: step widths in step order, task box, live sync, ticket links, ids, as-of date", () => {
    const b = plan({ title: "P2", stepW: { "12": 200, "3": 420 }, taskW: 140, taskLabel: "key", sync: { int: "jira", scope: "x" },
      ticketUrl: "https://j/browse/", itemIds: "key", cal: { asof: "2027-01-05" } });
    expect(rows(plan(), b).map(r => r.slice(1))).toEqual([
      ["Plan name", "P", "P2"],
      ["Step 3 width", "default", "420px"],
      ["Step 12 width", "default", "200px"],
      ["Task box width", "Fill the step", "140px"],
      ["Task box shows", "ID and name", "Ticket key only"],
      ["Live sync", "", "jira: x"],
      ["Ticket link address", "", "https://j/browse/"],
      ["Item IDs", "Outline numbers", "Ticket keys"],
      ["As-of date", "", "2027-01-05"],
    ]);
  });

  test("shared Grid views: added, renamed, changed and removed, by id", () => {
    const v = (id: string, name: string, group = "tree") => ({ id, name, cols: [{ k: "name" }], sort: [], filt: {}, group });
    const a = plan({ gridViews: [v("g1", "Mine"), v("g2", "Due"), v("g3", "Old")] });
    const b = plan({ gridViews: [v("g1", "Open tasks"), v("g2", "Due", "owner"), v("g4", "New")] });
    expect(rows(a, b).map(r => r.slice(1))).toEqual([
      ["Shared Grid view renamed", "Mine", "Open tasks"],
      ["Shared Grid view changed", "Due", "Due"],
      ["Shared Grid view added", "", "New"],
      ["Shared Grid view removed", "Old", ""],
    ]);
  });

  test("custom values by field name, custom fields, automation rules and scoring are logged (#622)", () => {
    const reach = { id: "f1", name: "Reach", type: "number" }, tier = { id: "f2", name: "Tier", type: "select", options: ["A", "B"] };
    const rule = (id: string, off?: true) => ({ id, when: "status", wv: "done", then: "unsprint", tv: "", ...(off ? { off } : {}) });
    const a = plan({ fields: [reach, tier], rules: [rule("r1"), rule("r2")], score: { model: "rice", f: { reach: "f1" } } },
      [{ id: "t3", type: "task", parent: "o1", name: "Three", deps: [], custom: { f1: 100, f2: "A" } }]);
    const b = plan({ fields: [{ ...reach, type: "text" }], rules: [rule("r1", true), { id: "r3", when: "label", wv: "ux", then: "status", tv: "blocked" }], score: { model: "rice", f: { reach: "sp" } } },
      [{ id: "t3", type: "task", parent: "o1", name: "Three", deps: [], custom: { f1: 555 } }]);
    expect(rows(a, b)).toEqual([
      ["plan", "Custom field changed", "Reach (Number)", "Reach (Text)"],
      ["plan", "Custom field removed", "Tier (Choice from a list: A, B), 1 value", ""],
      ["plan", "Automation rule changed", "When its status becomes Done, take it out of its sprint", "When its status becomes Done, take it out of its sprint (off)"],
      ["plan", "Automation rule added", "", "When it gets the label ux, set its status to Blocked"],
      ["plan", "Automation rule removed", "When its status becomes Done, take it out of its sprint", ""],
      ["plan", "Scoring", "RICE: Reach = Reach", "RICE: Reach = Story points"],
      ["t3", "Reach", "100", "555"],
    ]);
    expect(rows(plan(), plan({ fields: [reach], score: { model: "custom", w: { f1: 2 } } })).map(r => r.slice(1))).toEqual([
      ["Custom field added", "", "Reach (Number)"], ["Scoring", "None", "Weighted fields: Reach × 2"]]);
  });

  test("dict and list values read as sorted JSON, and long text is clipped in code points", () => {
    const b = plan();
    (b.items as Dict[])[1]!.color = { b: [1, 2.5], a: "é" };
    expect(rows(plan(), b)).toEqual([["t1", "Color", "", '{"a": "\\u00e9", "b": [1, 2.5]}']]);
    expect(clip("😀".repeat(700))).toBe("😀".repeat(599) + "…");
    expect(clip(null)).toBe("");
  });
});

describe("JSON as stored plans and replies write it", () => {
  test("separators, ensure_ascii and float repr", () => {
    expect(dumps({ a: [1, 2.5, 1e-7, 1.5e300, null, true], "é": "\u2028😀" })).toBe(
      '{"a": [1, 2.5, 1e-07, 1.5e+300, null, true], "\\u00e9": "\\u2028\\ud83d\\ude00"}');
    expect(dumps({ a: { b: 1 } }, { compact: true })).toBe('{"a":{"b":1}}');
  });

  test("objects keep their written key order, integer-like keys included", () => {
    const d = loads('{"stepW": {"10": 5, "2": 3}, "title": "x"}') as Dict;
    expect(dumps(d)).toBe('{"stepW": {"10": 5, "2": 3}, "title": "x"}');
    const copy = { ...(d.stepW as Dict), "1": 9 };
    expect(dumps(copy)).toBe('{"10": 5, "2": 3, "1": 9}');
  });
});

describe("roadmap (#397)", () => {
  const rm = (over: Dict = {}): Dict => ({ lanes: [{ id: "l1", name: "Customers", color: "#0588f0" }],
    entries: [{ id: "e1", lane: "l1", kind: "bar", label: "", start: "2030-01-01", end: "2030-02-01", links: ["t1"] }], ...over });
  test("lanes, entries and the overall status are logged in words; the view isn't", () => {
    const b = rm({ rag: "red", zoom: "quarter", lanes: [{ id: "l1", name: "Clients", color: "#0588f0" }, { id: "l2", name: "Ops", color: "#0d9b8a" }],
      entries: [{ id: "e1", lane: "l2", kind: "bar", label: "", start: "2030-01-08", end: "2030-02-01", links: ["t1", "r1"], rag: "amber" },
        { id: "e2", lane: "l1", kind: "dec", label: "Pick a tool", start: "2030-03-01", end: "", dec: "open" }] });
    expect(diff(plan({ roadmap: rm() }), plan({ roadmap: b })).map(c => [c[0], c[1], c[3], c[4], c[5]])).toEqual([
      ["l1", "roadmap lane", "Name", "Customers", "Clients"], ["l2", "roadmap lane", "Created", "", "Ops"],
      ["e1", "roadmap", "Lane", "Clients", "Ops"], ["e1", "roadmap", "Start", "2030-01-01", "2030-01-08"], ["e1", "roadmap", "Linked to", "Task", "Task, R1"], ["e1", "roadmap", "Status", "", "Amber"],
      ["e2", "roadmap", "Created", "", "Pick a tool"],
      ["plan", "plan", "Roadmap status", "From the entries", "Red"],
    ]);
  });
  test("a roadmap that isn't one logs nothing and doesn't fail the save", () => {
    expect(diff(plan({ roadmap: { lanes: 5, entries: [{ id: { x: 1 } }, "x"] } }), plan({ roadmap: rm() })).map(c => c[3])).toEqual(["Created", "Created"]);
    expect(diff(plan(), plan())).toEqual([]);
  });
  test("a key date's short name (#571) is logged under its own name", () => {
    const e = { id: "e1", lane: "l1", kind: "ms", label: "Accreditation package submitted", start: "2030-01-01", end: "" };
    expect(diff(plan({ roadmap: rm({ entries: [e] }) }), plan({ roadmap: rm({ entries: [{ ...e, short: "Accreditation" }] }) })).map(c => [c[0], c[1], c[2], c[3], c[4], c[5]]))
      .toEqual([["e1", "roadmap", "Accreditation package submitted", "Short name", "", "Accreditation"]]);
  });
  test("a roadmap-only release marked released (#571) is logged as Done", () => {
    const e = { id: "e1", lane: "l1", kind: "rel", label: "Beta", start: "2030-01-01", end: "" };
    expect(diff(plan({ roadmap: rm({ entries: [e] }) }), plan({ roadmap: rm({ entries: [{ ...e, done: true }] }) })).map(c => [c[0], c[1], c[2], c[3], c[4], c[5]])).toEqual([["e1", "roadmap", "Beta", "Done", "", "Yes"]]);
  });
  test("how an entry looks (#554) is logged in words, a move only when it's placed by hand or put back, and arrows by the entries they join", () => {
    const look = rm({ lanes: [{ id: "l1", name: "Customers", color: "#0588f0", fill: "#3e9b4f", h: 200 }],
      entries: [{ id: "e1", lane: "l1", kind: "bar", label: "Build", start: "2030-01-01", end: "2030-02-01", y: 40, h: 52, shape: "rect", fill: "hatch", lp: "above", dates: true },
        { id: "e2", lane: "l1", kind: "sym", label: "", start: "2030-01-15", end: "" }],
      arrows: [{ id: "a1", from: "e1", to: "e2", route: "down" }] });
    const moved = rm({ ...look, entries: [{ ...(look.entries as Dict[])[0], y: 90 }, (look.entries as Dict[])[1]] });
    const two = (c: unknown[]) => [c[0], c[1], c[2], c[3], c[4], c[5]];
    expect(diff(plan({ roadmap: rm({ entries: [{ id: "e1", lane: "l1", kind: "bar", label: "Build", start: "2030-01-01", end: "2030-02-01" }] }) }), plan({ roadmap: look })).map(two)).toEqual([
      ["l1", "roadmap lane", "Customers", "Background", "", "#3e9b4f"], ["l1", "roadmap lane", "Customers", "Height", "Automatic", "Set by hand"],
      ["e1", "roadmap", "Build", "Place", "Automatic", "Placed by hand"], ["e1", "roadmap", "Build", "Size", "", "52"], ["e1", "roadmap", "Build", "Shape", "", "Box"],
      ["e1", "roadmap", "Build", "Fill", "", "Hatched"], ["e1", "roadmap", "Build", "Name position", "", "Above"], ["e1", "roadmap", "Build", "Dates shown", "", "Yes"],
      ["e2", "roadmap", "Symbol", "Created", "", "Symbol"],
      ["a1", "roadmap arrow", "Build to Symbol", "Created", "", "Build to Symbol"],
    ]);
    expect(diff(plan({ roadmap: look }), plan({ roadmap: moved }))).toEqual([]);
  });
});
