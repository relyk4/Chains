// The plan model on the server (#716, decision 190): the page's own code in web/src/model, imported as it is, so the
// server reads a stored plan exactly as the page does. norm() makes a stored or imported plan whole (the defaults every
// plan gets when it loads) and planCalc() works out what the page shows: each task's step, its state (done, ready,
// waiting, blocked), the blocked and held-up chains, the critical path, each release's figures and the date flags.
// Nothing here changes a plan.
import type { Computed, Plan } from "../web/src/model/types";
import { norm } from "../web/src/model/core";
import { planCalc } from "../web/src/model/compute";
import { today } from "../shared/dates";
import { CFG } from "./config";

export type { Computed, Plan };

/** A stored plan (the JSON text of plans.data, or its parsed value) made whole as the page loads it; null when it
 * isn't a plan. */
export function loadPlan(data: unknown): Plan | null {
  return norm(typeof data === "string" ? JSON.parse(data) : structuredClone(data));
}

/** A stored plan as the tools read and edit it: a new plan's data (only its title, until the page first saves it) as
 * a plan with no items yet. */
export function storedPlan(data: unknown): Plan {
  const d = typeof data === "string" ? JSON.parse(data) as unknown : data;
  return loadPlan(d) ?? loadPlan({ ...(d && typeof d === "object" ? d : {}), items: [] })!;
}

/** What the page computes for `S`, as of `day`: the plan's own as-of date when it has one, else today in the server's
 * time zone (the page uses its browser's). */
export function computePlan(S: Plan, day = today(CFG.timezone)): Computed {
  return planCalc(S.cal.asof ? S : { ...S, cal: { ...S.cal, asof: day } });
}
