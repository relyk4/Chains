// What a plan change caused (#717), worked out by the page's own compute() before and after: items whose state, step,
// held-up chain or date flags changed, and releases newly at risk or overdue. Words are the server's own; the item's
// outline number (or ticket key, as the plan shows it) names it, and its name is a separate field.
import { held, heldUp, itemState, stateSay } from "../web/src/model/compute";
import type { Computed, Item, Plan } from "../web/src/model/types";

export interface Effect { id: string; label: string; name: string; text: string }

/** At most this many lines: a change to a busy plan can move a great deal. */
const MAX = 50;
const dayWord = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** What holds an item up: blocked work, or only its own external blocker. */
const holds = (C: Computed, n: Item) => held(C, n.id) ? "work" : heldUp(C, n) ? "ext" : "";

/** One line per thing that changed for an item that was there before and after. */
function itemLines(C0: Computed, C1: Computed, id: string): string[] {
  const out: string[] = [], n0 = C0.map[id]!, n1 = C1.map[id]!, said = stateSay(C1, n1);
  if (itemState(C0, n0) !== itemState(C1, n1)) out.push(`is now ${said.toLowerCase()}`);
  const h0 = holds(C0, n0), h1 = holds(C1, n1);
  if (h0 !== h1 && !(h1 === "ext" && said.endsWith("held up"))) out.push(h1 === "work" ? "is now held up by blocked work" : h1 ? "is now held up by an external blocker" : "is no longer held up");
  const s0 = C0.step[id], s1 = C1.step[id];
  if (C1.isN(id) && s0 !== undefined && s1 !== undefined && s0 !== s1) out.push(`now lands in step ${s1} (was ${s0})`);
  const f0 = C0.df[id] ?? {}, f1 = C1.df[id] ?? {};
  if (!C1.done(id)) {
    if ((f1.od ?? 0) > 0 && !f0.od) out.push(`is now overdue by ${dayWord(f1.od!)}`);
    if ((f1.ls ?? 0) > 0 && !f0.ls) out.push(`now starts late by ${dayWord(f1.ls!)}`);
    if ((f1.rk ?? 0) > 0 && !f0.rk) out.push("is now at risk: what it waits on ends after it should start or be done");
    if (f0.rk && !f1.rk) out.push("is no longer at risk");
    const u0 = C0.lateUp[id]?.length ?? 0, u1 = C1.lateUp[id]?.length ?? 0;
    if (u1 && !u0) out.push("is now held up by overdue work");
  }
  return out;
}

/** What changed from C0 (the plan before) to (S1, C1), item by item, then release by release. */
export function caused(C0: Computed, S1: Plan, C1: Computed): Effect[] {
  const out: Effect[] = [];
  for (const it of S1.items) {
    if (!C0.map[it.id] || it.type === "obj" || it.type === "feat") continue;
    for (const line of itemLines(C0, C1, it.id)) out.push({ id: it.id, label: C1.lbl[it.id] ?? "", name: it.name, text: `${C1.lbl[it.id]} ${line}` });
  }
  for (const r1 of C1.rel) {
    const r0 = C0.rel.find(x => x.r.id === r1.r.id);
    if (!r0) continue;
    const say = (t: string) => out.push({ id: r1.r.id, label: "", name: r1.r.name, text: `The release ${t}` });
    if ((r1.rk ?? 0) > 0 && !r0.rk) say(`is now at risk: ${r1.rk} of its tasks or externals end after its due date`);
    if ((r1.od ?? 0) > 0 && !r0.od) say(`is now overdue by ${dayWord(r1.od!)}`);
    if (r1.blk > r0.blk) say(`now has ${r1.blk} blocked or held-up ${r1.blk === 1 ? "task" : "tasks"}`);
  }
  return out.slice(0, MAX);
}
