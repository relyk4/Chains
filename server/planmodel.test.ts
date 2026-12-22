import { afterAll, beforeAll, expect, test } from "bun:test";
import { appSample } from "../web/src/model/appSample";
import { planCalc } from "../web/src/model/compute";
import { dn, norm } from "../web/src/model/core";
import type { Computed, Plan } from "../web/src/model/types";
import { CFG } from "./config";
import { computePlan, loadPlan } from "./planmodel";

const zone = CFG.timezone;
// The server's today is its --timezone's; the page's is its browser's. Make them the same day for the comparison.
beforeAll(() => { CFG.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone });
afterAll(() => { CFG.timezone = zone });

/** Everything the page reads from compute(), per item: plain values, with sets sorted and functions called. */
function readout(S: Plan, C: Computed) {
  const per = Object.fromEntries(S.items.map(n => [n.id, {
    code: C.code[n.id], lbl: C.lbl[n.id], step: C.step[n.id], eff: C.eff[n.id], chain: C.chain[n.id], rank: C.rank[n.id], rel: C.relOf[n.id],
    flags: C.df[n.id], warn: C.warn[n.id], lateUp: C.lateUp[n.id], succ: C.succ[n.id], end: C.endOf(n.id), links: C.links(n),
    ...(C.isN(n.id) ? { done: C.done(n.id), started: C.started(n.id), min: C.minOf(n.id), why: C.whyMin(n.id) } : {}),
    crit: C.crit.has(n.id), critE: C.critE.has(n.id), grp: C.gd[n.id],
  }]));
  return { N: C.N, T: C.T, rel: C.rel, per };
}

test("the server reads a stored plan as the page does: the same defaults and the same computed plan", () => {
  // The page builds the sample, saves it as JSON, and loads what it saved through norm(); the server reads that JSON.
  const stored = JSON.stringify(appSample());
  const page = norm(JSON.parse(stored))!, server = loadPlan(stored)!;
  expect(server).toEqual(page);
  const a = readout(page, planCalc(page)), b = readout(server, computePlan(server));
  expect(Object.keys(a.per).length).toBeGreaterThan(20);
  expect(b).toEqual(a);
  // Something to compare: the sample has blocked and held-up work, late flags and a critical path.
  expect(Object.values(a.per).some(x => x.eff === "blocked") && Object.values(a.per).some(x => x.crit)).toBe(true);
  expect(Object.values(a.per).some(x => x.flags?.od) && a.rel.length > 0).toBe(true);
});

test("a plan's own as-of date wins over the server's today", () => {
  const S = loadPlan({ ...appSample(), cal: { ...appSample().cal, asof: "2030-06-03" } })!;
  expect([computePlan(S, "2001-01-01").T, computePlan(S).T]).toEqual([dn("2030-06-03"), dn("2030-06-03")]);
  const open = loadPlan(appSample())!;
  expect(computePlan(open, "2030-06-03").T).toBe(dn("2030-06-03"));
});

test("not a plan: null, as for the page", () => {
  expect([loadPlan("{}"), loadPlan({ items: "no" }), loadPlan(null)]).toEqual([null, null, null]);
});
