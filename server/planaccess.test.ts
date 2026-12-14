// Plan owner transfer (#419): who may hand a plan on.
import { afterEach, describe, expect, test } from "bun:test";
import type { Person, Role } from "./access";
import { CFG } from "./config";
import { canTransfer } from "./planaccess";

const person = (id: number, role: Role, team_id: number | null): Person => ({ id, login: `p${id}`, name: "", proxy_name: "", team_id, role, ext_id: null, created: 0, rev: 1, floating_allowance: null, capacity_pct: null, cap_counted: 1, last_seen: null, groups: null, pw_hash: null, pw_temp: 0 });

describe("canTransfer", () => {
  const was = CFG.user_header;
  afterEach(() => { CFG.user_header = was });
  test("an admin or the owner; with no owner recorded, whoever may change access", () => {
    CFG.user_header = "X-Forwarded-User";
    const admin = person(1, "admin", null), owner = person(2, "member", 5), pm = person(3, "pm", 5), other = person(4, "member", 5);
    const owned = { access: null, creator_id: 2, team_id: 5 }, orphan = { access: null, creator_id: null, team_id: 5 };
    expect([admin, owner, pm, other].map(p => canTransfer(p, owned))).toEqual([true, true, false, false]);
    expect([admin, owner, pm, other].map(p => canTransfer(p, orphan))).toEqual([true, false, true, false]);
    CFG.user_header = "";
    expect(canTransfer(admin, owned)).toBe(false);
  });
});
