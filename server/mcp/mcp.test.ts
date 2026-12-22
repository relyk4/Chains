import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LEFT_OUT, PLANNED } from "./coverage";
import { TOOLS } from "./tools";

/** Each row of docs/API.md's endpoint table: its method cell and its first path, without the query. */
function apiRows(): string[] {
  const text = readFileSync(join(import.meta.dir, "..", "..", "docs", "API.md"), "utf8");
  return text.split("\n").flatMap(l => {
    const m = /^\| ([A-Za-z /]+) \| `([^`]*)`/.exec(l);
    return m ? [`${m[1]!.trim()} ${m[2]!.replace(/\?.*$/, "").trim()}`] : [];
  });
}

test("every endpoint in docs/API.md has a tool, is planned in a ticket, or is left out on purpose", () => {
  const rows = new Set(apiRows()), covered = new Set(TOOLS.flatMap(t => t.covers));
  expect(rows.size).toBeGreaterThan(100);
  const unmarked = [...rows].filter(r => !covered.has(r) && !Object.hasOwn(PLANNED, r) && !Object.hasOwn(LEFT_OUT, r));
  const twice = [...rows].filter(r => [covered.has(r), Object.hasOwn(PLANNED, r), Object.hasOwn(LEFT_OUT, r)].filter(Boolean).length > 1);
  const stale = [...covered, ...Object.keys(PLANNED), ...Object.keys(LEFT_OUT)].filter(r => !rows.has(r));
  expect({ unmarked, twice, stale }).toEqual({ unmarked: [], twice: [], stale: [] });
});

test("tools are named by area, once each, with arguments their schema lists", () => {
  const names = TOOLS.map(t => t.name);
  expect(new Set(names).size).toBe(names.length);
  for (const t of TOOLS) {
    expect([t.name, /^(whoami|(calendar|plan|team|admin)_[a-z_]+)$/.test(t.name)]).toEqual([t.name, true]);
    expect([t.name, (t.input.required ?? []).filter(k => !Object.hasOwn(t.input.properties, k))]).toEqual([t.name, []]);
    expect([t.name, t.writes || !t.destructive]).toEqual([t.name, true]);
  }
});
