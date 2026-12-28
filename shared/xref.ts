// Cross-plan dependencies (#380): an external item may follow an item in another plan (`xref: {plan, item}`). Its
// expected date, delivered date and status are that item's, read on the server each time the plan opens; the plan
// stores none of them (they'd go stale, and would show another plan's dates to people who can't view it).

import { ID } from "./dashboard";

export interface Xref { plan: string; item: string }
/** What an external shows of the item it follows. */
export interface Followed { status: string; due: string; doneOn: string }

/** The item's link, when it is a well-formed one on an external; else null. */
export function xrefOf(i: Record<string, unknown>): Xref | null {
  const x = i.xref;
  if (i.type !== "ext" || !x || typeof x !== "object") return null;
  const { plan, item } = x as Record<string, unknown>;
  return typeof plan === "string" && typeof item === "string" && ID.test(plan) && ID.test(item) ? { plan, item } : null;
}

/** The item types an external may follow: work with a date of its own. Not another external: chains aren't followed. */
export const FOLLOWS = ["task", "ms"] as const;

/** An external's status for the followed item's: done is delivered, a task in progress committed. */
export function followed(t: { type?: unknown; status?: unknown; due?: unknown; doneOn?: unknown }): Followed {
  const s = typeof t.status === "string" ? t.status : "", str = (v: unknown) => (typeof v === "string" ? v : "");
  const status = s === "done" ? "delivered" : s === "blocked" ? "blocked" : s === "doing" ? "committed" : "pending";
  return { status, due: str(t.due), doneOn: str(t.doneOn) };
}

/** The fields a following external takes from the item it follows: read only wherever they show. */
export const FOLLOWED_KEYS: readonly string[] = ["status", "due", "doneOn"];
/** The hint beside them. */
export const FOLLOWED_HINT = "Follows an item in another plan: its status and dates come from there";

/** What a following external keeps in the stored plan: none of the followed values. */
export const UNFOLLOWED: Followed = { status: "pending", due: "", doneOn: "" };
