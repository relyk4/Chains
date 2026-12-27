// EditsTest: POST /api/plans/{id}/edits (#717): small edits to a plan applied together as one save, with the page's
// own rules, all or nothing, under per-plan access and field locks, and with what the change caused.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, plan, SAM, today, type Json } from "./helpers";

describe("EditsTest", () => {
  const { call, as } = demoServer();
  let pid = "";
  const id: Record<string, number> = {};
  const get = async () => (await as(PAT, "GET", `/api/plans/${pid}`));
  const item = async (iid: string) => (await get()).data.items.find((i: Json) => i.id === iid);

  inOrder({
    async test_1_set_fields_as_the_page_does() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      const p = await as(PAT, "POST", "/api/plans", { name: "Edits", data: plan() });
      pid = p.id;
      const r = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t1", set: { name: "Write the importer", status: "doing", owner: "Sam", sp: 3, due: "2031-01-10", labels: ["Backend", "backend"] } }] });
      expect(r).toMatchObject({ rev: p.rev + 1, changes: expect.any(Number), added: [], items: ["t1"] });
      expect(await item("t1")).toMatchObject({ name: "Write the importer", status: "doing", startedOn: today(), owner: "Sam", sp: 3, due: "2031-01-10", labels: ["Backend"] });
      const ch = await as(PAT, "GET", `/api/plans/${pid}/changes`);
      expect(ch.map((c: Json) => c.field)).toEqual(expect.arrayContaining(["Name", "Status", "Owner", "Story points"]));
      expect(ch[0].user).toBe("Pat Manager");
    },

    async test_2_add_link_move_and_release_in_one_request() {
      const r = await as(PAT, "POST", `/api/plans/${pid}/edits`, { note: "Ingest", edits: [
        { op: "add", type: "feat", id: "f2", parent: "o1", set: { name: "Ingest" } },
        { op: "add", type: "task", id: "t2", parent: "f2", set: { name: "Parse files", owner: "Mo" } },
        { op: "add", type: "task", parent: "f2" },
        { op: "link", id: "t2", on: "t1", type: "FS", lag: 1 },
        { op: "add", kind: "release", id: "r1", set: { name: "R1", due: "2031-02-01" } },
        { op: "set", id: "t2", set: { rel: "r1" } },
        { op: "add", kind: "decision", set: { title: "Parse CSV first", status: "decided", items: ["t2"] } },
      ] });
      expect(r.added.slice(0, 2)).toEqual(["f2", "t2"]);
      expect(r.added).toHaveLength(5);
      const d = (await get()).data;
      expect(d.items.find((i: Json) => i.id === "t2")).toMatchObject({ parent: "f2", rel: "r1", deps: [{ id: "t1", type: "FS", lag: 1, st: "auto" }] });
      expect(d.items.find((i: Json) => i.id === r.added[2])).toMatchObject({ type: "task", parent: "f2", name: "New task" });
      expect(d.releases.map((x: Json) => [x.id, x.name, x.due])).toEqual([["r1", "R1", "2031-02-01"]]);
      expect(d.decisions.map((x: Json) => [x.title, x.status, x.items])).toEqual([["Parse CSV first", "decided", ["t2"]]]);
      // A note makes it a named version.
      expect((await as(PAT, "GET", `/api/plans/${pid}/versions`))[0]).toMatchObject({ note: "Ingest", user: "Pat Manager" });
      // A restore's note says the version's time as the page wrote it, or a 12-hour one of the server's (#623).
      const vs = await as(PAT, "GET", `/api/plans/${pid}/versions`);
      await as(PAT, "POST", `/api/plans/${pid}/restore`, { version_id: vs[0].id, when: "Nov 10 7:00 AM" });
      await as(PAT, "POST", `/api/plans/${pid}/restore`, { version_id: vs[0].id });
      const notes = (await as(PAT, "GET", `/api/plans/${pid}/versions`)).map((v: Json) => v.note);
      expect(notes[1]).toBe("Restored version from Nov 10 7:00 AM");
      expect(notes[0]).toMatch(/^Restored version from [A-Z][a-z]{2} \d{1,2} \d{1,2}:\d\d [AP]M$/);
      // Moving the third task first under the original feature.
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "move", id: r.added[2], parent: "f1", after: null }] });
      const items = (await get()).data.items.filter((i: Json) => i.parent === "f1").map((i: Json) => i.id);
      expect(items).toEqual([r.added[2], "t1"]);
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "delete", id: r.added[2] }] });
      expect(await item(r.added[2])).toBeUndefined();
    },

    async test_3_all_or_nothing_naming_the_edit() {
      const before = (await get()).rev;
      const bad = async (edits: Json[], code = 400) => { const [c, r] = await call(PAT, "POST", `/api/plans/${pid}/edits`, { edits }); expect(c).toBe(code); return r };
      expect(await bad([{ op: "set", id: "t1", set: { name: "Changed" } }, { op: "set", id: "zz", set: { name: "x" } }]))
        .toEqual({ error: 'Edit 2: There\'s no item "zz" in this plan', edit: 1 });
      expect((await item("t1")).name).toBe("Write the importer");
      expect((await bad([{ op: "set", id: "t1", set: { status: "finished" } }])).error).toBe("Edit 1: status must be one of: todo, doing, blocked, done");
      expect((await bad([{ op: "link", id: "t1", on: "t2" }])).error).toBe("Edit 1: That link would create a loop");
      expect((await bad([{ op: "link", id: "t2", on: "f1" }])).error).toBe("Edit 1: Link its tasks, not the feature");
      expect((await bad([{ op: "set", id: "f1", set: { status: "done" } }])).error).toBe("Edit 1: The status of a feature comes from its tasks");
      expect((await bad([{ op: "add", type: "task", parent: "o1" }])).error).toBe("Edit 1: A task goes under a feature");
      expect((await bad([{ op: "set", id: "t1", set: { due: "next week" } }])).error).toBe("Edit 1: due must be a date, YYYY-MM-DD, or empty");
      expect((await bad([{ op: "set", id: "t1", set: { colour: "red" } }])).error).toBe("Edit 1: An item has no field colour that edits can set");
      expect((await bad([{ op: "add", kind: "raid", set: { type: "worry", title: "x" } }])).error).toBe('Edit 1: type can\'t be "worry"');
      expect((await bad([{ op: "fly", id: "t1" }])).error).toBe("Edit 1: op must be one of: add, set, move, delete, link, unlink");
      expect((await bad([])).error).toBe("edits must be a list of at least one edit");
      expect((await get()).rev).toBe(before);
    },

    async test_4_base_rev_conflicts_as_a_full_save_does() {
      const cur = await get();
      const [c, r] = await call(PAT, "POST", `/api/plans/${pid}/edits`, { base_rev: cur.rev - 1, edits: [{ op: "set", id: "t1", set: { notes: "x" } }] });
      expect([c, r]).toEqual([409, { error: "conflict", rev: cur.rev, updated: cur.updated, updated_by: "Pat Manager" }]);
      expect((await as(PAT, "POST", `/api/plans/${pid}/edits`, { base_rev: cur.rev, edits: [{ op: "set", id: "t1", set: { notes: "x" } }] })).rev).toBe(cur.rev + 1);
    },

    async test_5_what_it_caused() {
      const r = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t1", set: { status: "blocked" } }] });
      expect(r.caused.map((x: Json) => [x.id, x.text])).toEqual(expect.arrayContaining([["t1", "1.1.1 is now blocked"], ["t2", "1.2.1 is now held up by blocked work"]]));
      expect(r.caused.find((x: Json) => x.id === "t2").name).toBe("Parse files");
      // Done: the dates follow, the blocker clears, and the hold lifts.
      const d = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t1", set: { status: "done" } }] });
      expect(d.caused.map((x: Json) => x.text)).toEqual(expect.arrayContaining(["1.2.1 is no longer held up"]));
      expect(await item("t1")).toMatchObject({ status: "done", doneOn: today() });
      const late = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { due: "2020-01-01" } }] });
      expect(late.caused.map((x: Json) => x.text)).toEqual([expect.stringMatching(/^1\.2\.1 is now overdue by \d+ days$/)]);
      // Due after its release's due date (2031-02-01): the release is at risk.
      const rel = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { due: "2031-03-01" } }] });
      expect(rel.caused.find((x: Json) => x.id === "r1")).toEqual({ id: "r1", label: "", name: "R1", text: "The release is now at risk: 1 of its tasks or externals end after its due date" });
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { due: "" } }] });
    },

    async test_6_view_state_stays_as_stored() {
      const cur = await get();
      await as(PAT, "PUT", `/api/plans/${pid}`, { data: { ...cur.data, view: "grid", items: cur.data.items.map((i: Json) => (i.id === "f2" ? { ...i, collapsed: true } : i)) }, base_rev: cur.rev });
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { notes: "still collapsed" } }] });
      const d = (await get()).data;
      expect([d.view, d.items.find((i: Json) => i.id === "f2").collapsed]).toEqual(["grid", true]);
    },

    async test_6b_the_roadmap_s_lanes_and_entries() {
      const r = await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [
        { op: "add", kind: "roadmap_lane", id: "ln1", set: { name: "Delivery" } },
        { op: "add", kind: "roadmap_entry", id: "e1", set: { lane: "ln1", kind: "bar", label: "Build", start: "2031-01-05", end: "2031-02-20", links: ["f2"] } },
      ] });
      expect(r.added).toEqual(["ln1", "e1"]);
      const rm = (await get()).data.roadmap;
      expect([rm.lanes.map((l: Json) => l.name), rm.entries.map((e: Json) => [e.lane, e.label, e.links])]).toEqual([["Delivery"], [["ln1", "Build", ["f2"]]]]);
      const bad = await call(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", kind: "roadmap_entry", id: "e1", set: { lane: "nope" } }] });
      expect(bad).toEqual([400, { error: 'Edit 1: There\'s no roadmap lane "nope"', edit: 0 }]);
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "delete", kind: "roadmap_lane", id: "ln1" }] });
      expect((await get()).data.roadmap).toEqual({ lanes: [], entries: [] });
    },

    async test_6c_a_decision_replaced_by_another() {
      const edits = (es: Json[]) => call(PAT, "POST", `/api/plans/${pid}/edits`, { edits: es }), set = (iid: string, f: Json) => ({ op: "set", kind: "decision", id: iid, set: f });
      const dec = async (iid: string) => (await get()).data.decisions.find((d: Json) => d.id === iid);
      const ok = async (es: Json[]) => { const r = await edits(es); expect(r[0], JSON.stringify(r[1])).toBe(200) };
      await ok([{ op: "add", kind: "decision", id: "decF", set: { title: "F", status: "decided" } }, { op: "add", kind: "decision", id: "decG", set: { title: "G", status: "decided" } }]);
      // #827: naming the replacement alone marks the decision superseded, as the page does; so does adding one with it.
      await ok([set("decG", { supersededBy: "decF" })]);
      expect(await dec("decG")).toMatchObject({ status: "superseded", supersededBy: "decF" });
      await ok([{ op: "add", kind: "decision", id: "decH", set: { title: "H", status: "superseded", supersededBy: "decG" } }]);
      expect(await dec("decH")).toMatchObject({ status: "superseded", supersededBy: "decG" });
      // Another field leaves it alone.
      await ok([set("decG", { title: "G2" })]);
      expect(await dec("decG")).toMatchObject({ title: "G2", supersededBy: "decF" });
      const why = async (e: Json) => { const [c, r] = await edits([e]); expect(c).toBe(400); return r.error };
      for (const by of ["decG", "decH"]) expect(await why(set("decF", { supersededBy: by }))).toContain("would make a loop");
      expect(await why(set("decF", { supersededBy: "decF" }))).toBe("Edit 1: A decision can't be replaced by itself");
      expect(await why(set("decF", { supersededBy: "nope" }))).toBe('Edit 1: There\'s no decision "nope" in this plan');
      expect(await why(set("decG", { status: "decided", supersededBy: "decF" }))).toBe("Edit 1: supersededBy goes only with the status superseded");
      // Cleared, or in force again: the name goes, and the way round is free.
      await ok([set("decH", { supersededBy: "" }), set("decG", { status: "decided" }), set("decF", { supersededBy: "decG" })]);
      expect((await dec("decH")).status).toBe("superseded");
      for (const d of ["decG", "decH"]) expect(await dec(d)).not.toHaveProperty("supersededBy");
      expect((await dec("decF")).supersededBy).toBe("decG");
    },

    async test_7_access_and_field_locks() {
      await as(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: id[MO], level: "edit" }, { person: id[SAM], level: "view" }] });
      await as(PAT, "PUT", `/api/plans/${pid}/locks`, { locks: ["status"] });
      expect(await call(SAM, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { name: "x" } }] }))
        .toEqual([403, { error: "You can only view this plan; ask one of its managers for edit access" }]);
      expect(await call(MO, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { name: "Parse CSV" } }, { op: "set", id: "t2", set: { status: "doing" } }] }))
        .toEqual([403, { error: "Edit 2: Status is locked on this plan: only its managers can change it", edit: 1 }]);
      expect((await as(MO, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { name: "Parse CSV" } }] })).items).toEqual(["t2"]);
      expect((await call(ADA, "POST", "/api/plans/nope/edits", { edits: [{ op: "set", id: "t2", set: {} }] }))[0]).toBe(404);
      expect((await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t2", set: { status: "doing" } }] })).items).toEqual(["t2"]);
    },
  }, test);
});
