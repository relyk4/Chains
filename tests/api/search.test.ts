// SearchTest: GET /api/search (#242), across plans (notes included), plans by name and people, as each person may see.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, MO, NIA, PAT, type Json } from "./helpers";

describe("SearchTest", () => {
  const { as, call } = demoServer();
  const q = (who: string, s: string, more = "") => as(who, "GET", `/api/search?q=${encodeURIComponent(s)}${more}`);
  const data = (title: string) => ({
    title,
    releases: [{ id: "r1", name: "R2 spring", status: "planned", notes: "" }],
    items: [
      { id: "o1", type: "obj", parent: null, name: "Orders", rel: "r1", deps: [] },
      // An objective's release is its own (#565): this feature's task isn't in it, as on the page.
      { id: "f2", type: "feat", parent: "o1", name: "Returns", deps: [] },
      { id: "t3", type: "task", parent: "f2", name: "Print slips", deps: [] },
      { id: "f1", type: "feat", parent: "o1", name: "Checkout", rel: "r1", deps: [] },
      { id: "t1", type: "task", parent: "f1", name: "Load orders", owner: "Jo Smith", status: "blocked", key: "UDM-7", due: "2029-05-01", notes: "Waits on the vendor's nightly export", deps: [] },
      { id: "t2", type: "task", parent: "f1", name: "Ship labels", owner: "Kim", status: "todo", labels: ["Backend"], deps: [] },
    ],
  });
  let a = "", b = "";

  test("finds other plans' items by name, key and notes, with the plan and a notes snippet", async () => {
    a = (await as(PAT, "POST", "/api/plans", { name: "Data platform", data: data("Data platform") })).id;
    b = (await as(PAT, "POST", "/api/plans", { name: "Web shop", data: data("Web shop") })).id;
    const r = await q(MO, "vendor", `&exclude=${a}`);
    expect(r.items.map((x: Json) => [x.plan, x.plan_name, x.id, x.type, x.key, x.owner, x.status])).toEqual([[b, "Web shop", "t1", "task", "UDM-7", "Jo Smith", "blocked"]]);
    expect(r.items[0].snippet).toContain("vendor's nightly export");
    expect(r.items_total).toBe(1);
    expect((await q(MO, "udm-7")).items[0].snippet).toBe("");
  });

  test("filters: type, status, owner, release (a task in its feature's), plan, label", async () => {
    const ids = async (s: string) => (await q(MO, s)).items.map((x: Json) => `${x.plan_name}/${x.id}`).sort();
    expect(await ids("type:task owner:jo")).toEqual(["Data platform/t1", "Web shop/t1"]);
    expect(await ids('status:todo plan:"web shop"')).toEqual(["Web shop/t2"]);
    expect(await ids("release:r2 type:task plan:data")).toEqual(["Data platform/t1", "Data platform/t2"]);
    expect(await ids("type:release")).toEqual(["Data platform/r1", "Web shop/r1"]);
    expect(await ids("label:back plan:web")).toEqual(["Web shop/t2"]);
    // #387: OR, NOT, parentheses and comparisons, and plans match only plain words
    expect(await ids('plan:web (owner:jo OR label:backend) AND NOT status:blocked')).toEqual(["Web shop/t2"]);
    expect(await ids("plan:data due<2030-01-01")).toEqual(["Data platform/t1"]);
    expect((await q(MO, "owner:jo OR data")).plans).toEqual([]);
    // A long run of brackets is refused or read, never a 500.
    expect((await call(MO, "GET", "/api/search?q=" + encodeURIComponent("(".repeat(5000))))[0]).toBe(400);
    expect((await call(MO, "GET", "/api/search?q=" + encodeURIComponent("(".repeat(200))))[0]).toBe(200);
    // late and at-risk need computed dates, which only the open plan has
    expect(await ids("late")).toEqual([]);
  });

  test("plans by name; archived plans are left out", async () => {
    expect((await q(MO, "web")).plans).toEqual([{ id: b, name: "Web shop" }]);
    await as(PAT, "PATCH", `/api/plans/${b}`, { archived: true });
    const r = await q(MO, "web");
    expect([r.plans, r.items.filter((x: Json) => x.plan === b)]).toEqual([[], []]);
    await as(PAT, "PATCH", `/api/plans/${b}`, { archived: false });
  });

  test("people only as the Calendar shows them: your team and yourself, everyone for an admin", async () => {
    const names = async (who: string, s: string) => (await q(who, s)).people.map((p: Json) => p.name);
    expect(await names(MO, "member")).toEqual(["Mo Member", "Sam Member"]);
    expect(await names(MO, "nia")).toEqual([]);
    expect(await names(NIA, "nia")).toEqual(["Nia Newcomer"]);
    expect(await names(ADA, "nia")).toEqual(["Nia Newcomer"]);
    // an item filter asks for items only
    expect(await names(ADA, "type:task member")).toEqual([]);
  });

  test("a query is capped at 200 characters and 10 words", async () => {
    const msg = "A search can be at most 200 characters and 10 words";
    expect(await call(MO, "GET", `/api/search?q=${"a".repeat(201)}`)).toEqual([400, { error: msg }]);
    expect(await call(MO, "GET", `/api/search?q=${encodeURIComponent("w ".repeat(11))}`)).toEqual([400, { error: msg }]);
    expect((await q(MO, "zq ".repeat(10))).items_total).toBe(0);
  });

  test("a renamed or edited plan is searched as it is now", async () => {
    await as(PAT, "PATCH", `/api/plans/${a}`, { name: "Data lake" });
    expect((await q(MO, "lake")).plans).toEqual([{ id: a, name: "Data lake" }]);
    expect((await q(MO, "plan:lake type:task owner:jo")).items.map((x: Json) => x.plan_name)).toEqual(["Data lake"]);
  });

  test("an empty query finds nothing; limit caps the items but not the count", async () => {
    expect(await q(MO, "  ")).toEqual({ plans: [], items: [], items_total: 0, people: [] });
    const r = await q(MO, "type:task", "&limit=1");
    expect([r.items.length, r.items_total]).toEqual([1, 6]);
  });

  test("decisions (#330): found by a word in the reason; off, Search leaves them out and plans keep them", async () => {
    const dec = { id: "d1", title: "Use the vendor feed", date: "2030-01-10", by: "Jo Smith", decision: "Take the nightly feed", why: "Cheaper than a bespoke extract", options: "", status: "decided", items: ["t1"] };
    const c = await as(PAT, "POST", "/api/plans", { name: "Decided", data: { ...data("Decided"), decisions: [dec] } });
    const r = await q(MO, "bespoke");
    expect(r.items.map((x: Json) => [x.plan, x.id, x.type, x.name, x.owner, x.status])).toEqual([[c.id, "d1", "dec", "Use the vendor feed", "Jo Smith", "decided"]]);
    expect(r.items[0].snippet).toContain("bespoke extract");
    expect((await q(MO, "type:decision status:decided")).items_total).toBe(1);
    expect((await call(PAT, "PUT", `/api/plans/${c.id}`, { data: { ...data("Decided"), decisions: "x" }, base_rev: c.rev }))).toEqual([400, { error: "Plan decisions must be a list" }]);
    expect((await call(PAT, "PUT", `/api/plans/${c.id}`, { data: { ...data("Decided"), decisions: [{ title: "No id" }] }, base_rev: c.rev }))).toEqual([400, { error: "Each decision must be an object with an id" }]);
    await as(ADA, "PATCH", "/api/modules/decisions", { on: false });
    try {
      expect((await q(MO, "bespoke")).items_total).toBe(0);
      const next = { ...data("Decided"), decisions: [{ ...dec, why: "Cheaper still" }] };
      await as(PAT, "PUT", `/api/plans/${c.id}`, { data: next, base_rev: c.rev });
      expect((await as(PAT, "GET", `/api/plans/${c.id}`)).data.decisions).toEqual(next.decisions);
      const log = await as(PAT, "GET", `/api/plans/${c.id}/changes`);
      expect(log.map((x: Json) => [x.item_id, x.item_type, x.field, x.old, x.new])).toContainEqual(["d1", "decision", "Why", "Cheaper than a bespoke extract", "Cheaper still"]);
    } finally { await as(ADA, "PATCH", "/api/modules/decisions", { on: true }) }
    expect((await q(MO, "still")).items.map((x: Json) => x.id)).toEqual(["d1"]);
  });

  test("RAID entries (#328): found by a word in their notes; off, Search leaves them out and plans keep them", async () => {
    const r = { id: "r1", type: "risk", title: "Vendor slips", owner: "Jo Smith", due: "2030-01-10", impact: "high", likelihood: "low", status: "open", roam: "owned", notes: "The nightly zebrafeed may slip", items: ["t1"] };
    const c = await as(PAT, "POST", "/api/plans", { name: "Risky", data: { ...data("Risky"), raid: [r] } });
    const hits = await q(MO, "zebrafeed");
    expect(hits.items.map((x: Json) => [x.plan, x.id, x.type, x.name, x.owner, x.status])).toEqual([[c.id, "r1", "raid", "Vendor slips", "Jo Smith", "owned"]]);
    expect((await q(MO, "type:raid status:owned")).items_total).toBe(1);
    expect((await call(PAT, "PUT", `/api/plans/${c.id}`, { data: { ...data("Risky"), raid: [{ title: "No id" }] }, base_rev: c.rev }))).toEqual([400, { error: "Each RAID entry must be an object with an id" }]);
    await as(ADA, "PATCH", "/api/modules/raid", { on: false });
    try {
      expect((await q(MO, "zebrafeed")).items_total).toBe(0);
      const next = { ...data("Risky"), raid: [{ ...r, status: "closed" }] };
      await as(PAT, "PUT", `/api/plans/${c.id}`, { data: next, base_rev: c.rev });
      expect((await as(PAT, "GET", `/api/plans/${c.id}`)).data.raid).toEqual(next.raid);
      const log = await as(PAT, "GET", `/api/plans/${c.id}/changes`);
      expect(log.map((x: Json) => [x.item_id, x.item_type, x.field, x.old, x.new])).toContainEqual(["r1", "raid", "Status", "Open", "Closed"]);
    } finally { await as(ADA, "PATCH", "/api/modules/raid", { on: true }) }
  });

  test("RAID entries (#328): the change log names fields and values in words; checkPlan caps and checks ids", async () => {
    const r = { id: "r9", type: "risk", title: "Feed slips", owner: "Jo", due: "", impact: "low", likelihood: "low", status: "open", notes: "", items: [] };
    const c = await as(PAT, "POST", "/api/plans", { name: "Logged", data: { ...data("Logged"), raid: [r] } });
    const put = (raid: unknown, rev = c.rev) => call(PAT, "PUT", `/api/plans/${c.id}`, { data: { ...data("Logged"), raid }, base_rev: rev });
    const [, ok] = await put([{ ...r, type: "issue", impact: "high", roam: "mitigated", items: ["t1"] }]);
    const log = (await as(PAT, "GET", `/api/plans/${c.id}/changes`)).filter((x: Json) => x.item_type === "raid").map((x: Json) => [x.item_id, x.field, x.old, x.new]);
    expect(log).toEqual(expect.arrayContaining([["r9", "Type", "Risk", "Issue"], ["r9", "Impact", "Low", "High"], ["r9", "ROAM", "", "Mitigated"]]));
    expect(log).toContainEqual(["r9", "Linked items", "", "Load orders"]);
    const [, r2] = await put([], ok.rev);
    expect((await as(PAT, "GET", `/api/plans/${c.id}/changes`)).map((x: Json) => [x.item_id, x.item_type, x.field])).toContainEqual(["r9", "raid", "Deleted"]);
    expect(await put(Array.from({ length: 1001 }, (_, i) => ({ id: "x" + i })))).toEqual([400, { error: "A plan can hold at most 1000 RAID entries" }]);
    for (const bad of [{ id: "" }, { id: null }, { id: [1] }, "r1"]) expect(await put([bad])).toEqual([400, { error: "Each RAID entry must be an object with an id" }]);
    expect((await put(Array.from({ length: 1000 }, (_, i) => ({ id: i })), r2.rev))[0]).toBe(200);
  });
});
