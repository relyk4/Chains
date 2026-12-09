// Teams from sign-in groups and People & teams at scale (#212). The groups come from --groups-header, set by the same
// sign-in proxy as --trust-user-header (oauth2-proxy's X-Forwarded-Groups), or with --demo-users from the sample people.
// An admin maps a group to a team, and optionally a group whose members are that team's PMs; a team whose mode is
// "group" then follows the group on every sign-in. The admin's list settings (hide inactive people, list only people
// in a mapped group) live in team_settings.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { logTeamChange } from "./changes";
import { CFG } from "./config";
import { head, loads, now, strip, type Dict } from "./compat";
import { audit } from "./audit";
import { err, type Reply } from "./routes";

/** How a team's members are decided: by hand in Chains, or from its group at each sign-in. */
export type Source = "chains" | "group";

/** The groups a sign-in header carries. Proxies send a list as one value with commas, or as repeated headers, which Bun
 * joins with ", "; either way each group is one comma-separated part. Group paths can't hold a comma here. */
export function parseGroups(raw: string): string[] {
  const out = new Set<string>();
  for (const g of raw.split(",")) {
    const s = head(strip(g), 200);
    if (s) out.add(s);
    if (out.size >= 500) break;
  }
  return [...out];
}

/** The stored groups of a person, as their last sign-in sent them. */
const storedGroups = (p: Person): string[] => {
  if (!p.groups) return [];
  const v = loads(p.groups);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
};

/** Does team membership follow groups at all? Only while the server reads a groups header; a team set to "group" on a
 * server started without one is managed in Chains again, so it never gets stuck. */
export const groupsOn = () => CFG.groups_header !== "";

const INACTIVE = "people.inactive_days", MAPPED = "people.mapped_only";

interface ListSettings { inactive_days: number; mapped_only: boolean }

export const setting = (con: Database, key: string) => (con.query("SELECT value FROM team_settings WHERE key=?").get(key) as { value: string } | null)?.value;

function listSettings(con: Database): ListSettings {
  const days = Number(setting(con, INACTIVE) ?? 0);
  return { inactive_days: Number.isInteger(days) && days > 0 ? days : 0, mapped_only: setting(con, MAPPED) === "1" };
}

/** Every group mapped to a team, in either mode: "in a mapped group" means one an admin has named. */
function mappedGroups(con: Database): Set<string> {
  const rows = con.query("SELECT grp, pm_grp FROM teams").all() as { grp: string | null; pm_grp: string | null }[];
  return new Set(rows.flatMap(r => [r.grp, r.pm_grp]).filter((g): g is string => !!g));
}

/** A filter for the people list: false for someone the admin's settings hide. Whoever asks always sees themselves;
 * History and the team tools are not filtered. */
export function listedFilter(con: Database, me: Person): (p: Person) => boolean {
  const s = listSettings(con);
  const cutoff = s.inactive_days ? now() - s.inactive_days * 86400 : null;
  const mapped = s.mapped_only && groupsOn() ? mappedGroups(con) : null;
  return p => {
    if (p.id === me.id) return true;
    // Never hides the viewer's own team: its tools list them anyway.
    if (cutoff !== null && (p.team_id === null || p.team_id !== me.team_id) && (p.last_seen ?? p.created) < cutoff) return false;
    return !mapped || p.team_id !== null || storedGroups(p).some(g => mapped.has(g));
  };
}

/** GET and PATCH /api/teams/settings: anyone signed in reads them, only an admin changes them. */
export function routeListSettings(method: string, b: Dict, con: Database, me: Person): Reply {
  const reply = (): Reply => [{ ...listSettings(con), groups: groupsOn() }, 200];
  if (method === "GET") return reply();
  if (method !== "PATCH") return err(404, "Unknown endpoint");
  if (me.role !== "admin") return err(403, "Only an admin can change who People & teams lists");
  const before = listSettings(con), set: [string, string][] = [];
  if (Object.hasOwn(b, "inactive_days")) {
    const d = b.inactive_days;
    if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 3650) return err(400, "inactive_days must be a whole number of days from 0 (off) to 3650");
    set.push([INACTIVE, String(d)]);
  }
  if (Object.hasOwn(b, "mapped_only")) {
    if (typeof b.mapped_only !== "boolean") return err(400, "mapped_only must be true or false");
    set.push([MAPPED, b.mapped_only ? "1" : "0"]);
  }
  const put = con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1");
  for (const [k, v] of set) put.run(k, v);
  const after = listSettings(con);
  if (before.inactive_days !== after.inactive_days || before.mapped_only !== after.mapped_only) {
    logTeamChange(con, me, "people_list", "settings", null, { ...before }, { ...after }, now());
    const say = (s: typeof before) => `Hide inactive after ${s.inactive_days || "never"}${s.inactive_days ? " days" : ""}; ${s.mapped_only ? "only people in mapped groups" : "everyone"}`;
    audit(con, me, "list_settings", "Who People & teams lists", say(before), say(after));
  }
  return reply();
}

/** A group name from a team's PATCH: text up to 200 characters, or null (blank or null) for none. */
export function groupArg(v: unknown, what: string): string | null | Reply {
  if (v === null) return null;
  if (typeof v !== "string") return err(400, `${what} must be text or null`);
  if (v.includes(",")) return err(400, `${what} can't contain a comma`);
  return head(strip(v), 200) || null;
}
