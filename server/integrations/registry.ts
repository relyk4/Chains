// Live links to issue trackers. Nothing here opens a connection unless the server was started with --integrations
// (CFG.integrations); http() checks it again on every call. Each provider has one row in `integrations` (its kind
// is its id). Tokens live in the secrets file (secretToken()), never in that table: intPublic() never returns them,
// only has_token. Pulls are cached per (provider, scope) in int_pulls so every browser sees the same result.
import type { Database } from "bun:sqlite";
import { secretToken } from "../db";
import { text } from "../plans";
import { loads, strip, truthy, BadValue, type Dict } from "../compat";
import { isFile } from "../static";
import { allow, type Provider } from "./common";
import { fieldMapOf, parseFieldMap } from "./fieldmap";
import { GitHub } from "./github";
import { GitLab } from "./gitlab";
import { webUrl, type IntCfg } from "./http";
import { Jira } from "./jira";

export const INT_KINDS = new Map<string, Provider>([["jira", Jira], ["github", GitHub], ["gitlab", GitLab]]);
// Settings a provider row keeps besides its token. All optional except base_url (required to turn it on).
const INT_CFG = ["deployment", "base_url", "email", "start_field", "epic_field", "sp_field", "sprint_field", "project", "issue_type", "ca_file",
  "insecure", "allow", "allow_http"];
// On-premises transport options. A cloud deployment never uses them; they stay stored for switching back.
const INT_ONPREM = ["ca_file", "insecure", "allow_http"];
export const INT_INTERVALS = [0, 5, 15, 30, 60, 240, 1440]; // minutes between background pulls; 0 = off
const CFG_MAX = 2000; // characters in one setting
const CTRL_RE = /[\x00-\x1f\x7f]/;

interface IntRow { id: string; enabled: number; can_write: number; can_create: number; interval: number; cfg: string;
  token: string; updated: number | null; updated_by: string | null; tested: string | null }

export const intRow = (con: Database, kind: string) => con.query("SELECT * FROM integrations WHERE id=?").get(kind) as IntRow | null;

/** "cloud" or "server": the stored choice or, for settings saved before there was one, a guess from the base URL. */
function intDeployment(kind: string, cfg: Dict): string {
  const d = cfg.deployment;
  if (d === "cloud" || d === "server") return d;
  const host = (webUrl(truthy(cfg.base_url) ? String(cfg.base_url) : "")?.hostname ?? "").replace(/\.$/, "");
  return !host || INT_KINDS.get(kind)!.cloud_hosts.some(h => host === h || host.endsWith("." + h)) ? "cloud" : "server";
}

/** The settings provider calls use: only the chosen deployment's, so on-premises options never reach a cloud. */
export function intEffective(kind: string, cfg: Dict): IntCfg {
  const p = INT_KINDS.get(kind)!;
  const c: IntCfg = { ...cfg };
  c.deployment = intDeployment(kind, c);
  if (c.deployment === "cloud") {
    Object.assign(c, { ca_file: "", insecure: false, allow_http: false });
    if (p.cloud_base) c.base_url = p.cloud_base;
  }
  p.effective?.(c);
  return c;
}

/** Settings plus token, for provider calls only. */
export function intCfg(r: IntRow): IntCfg {
  const c = intEffective(r.id, loads(r.cfg || "{}") as Dict);
  c.token = secretToken(r.id);
  return c;
}

/** The allow-list with each entry once, in the order typed, whatever the case. */
function allowed(c: Dict): string[] {
  const seen = new Set<string>();
  return allow(c).filter(a => { const k = a.toLowerCase(); return !seen.has(k) && !!seen.add(k) });
}

/** What is wrong with a tracker's address, to follow "The base URL", or "" when nothing is. */
function urlSay(url: string): string {
  const u = webUrl(url);
  if (u) return u.search || /\?/.test(url) ? "can't have a ? part" : u.hash || url.includes("#") ? "can't have a # part" : "";
  let bare: URL | null = null;
  try { bare = new URL(url) } catch { /* no address at all */ }
  return bare && (bare.username || bare.password) ? "can't have a user name or password in it" : "must be a full https:// address";
}

/** What the browser may see: never the token itself. Stored values of the other deployment are kept and shown. */
export function intPublic(kind: string, r: IntRow | null): Dict {
  const p = INT_KINDS.get(kind)!;
  const c = r ? (loads(r.cfg) as Dict) : {};
  const out: Dict = {
    kind, label: p.label, scope_hint: p.scope_hint, fields: [...p.fields], hints: p.hints,
    enabled: !!(r && r.enabled), can_write: !!(r && r.can_write), can_create: !!(r && r.can_create),
    interval: r ? r.interval : 0, has_token: !!secretToken(kind),
    updated: r ? r.updated : null, updated_by: r ? r.updated_by : null,
    tested: r && r.tested ? loads(r.tested) : null,
    deployments: p.deployments.map(d => [...d]), cloud_base: p.cloud_base, owns: p.owns(intEffective(kind, c)),
  };
  for (const k of INT_CFG) out[k] = k === "allow" ? allowed(c).join(", ") : Object.hasOwn(c, k) ? c[k] : k === "insecure" || k === "allow_http" ? false : "";
  out.deployment = intDeployment(kind, c);
  if (p.fields.includes("field_map")) out.field_map = fieldMapOf(c);
  return out;
}

/** Validated settings from a PUT body, on top of the stored ones. Returns [cfg, new token or null, moved], where
 * moved says the address calls go to changed scheme or host, so a stored token must not follow it there. */
export function intSettings(kind: string, old: Dict, b: Dict): [Dict, string | null, boolean] {
  const p = INT_KINDS.get(kind)!;
  const cfg: Dict = { ...old };
  for (const k of INT_CFG) {
    if (Object.hasOwn(b, k)) {
      const v = b[k];
      if (k === "insecure" || k === "allow_http") cfg[k] = truthy(v);
      else if (k === "allow") cfg[k] = v !== null && v !== undefined ? text(v, k) : ""; // its length is checked below
      else cfg[k] = v !== null && v !== undefined ? Array.from(strip(text(v, k) as string)).slice(0, CFG_MAX).join("") : "";
    }
  }
  // An entry that can match nothing is refused here, where the admin can fix it, not at some PM's sync (#664).
  // One stored before this check matches nothing either way, and the card sends it with every Save, so it may stay.
  const had = new Set(allow(old));
  const bad = Object.hasOwn(b, "allow") ? allow(cfg).find(a => !had.has(a) && !p.entry_ok(a)) : undefined;
  if (bad !== undefined) throw new BadValue(`${p.hints.allow_label}: "${Array.from(bad).slice(0, 80).join("")}" can't match anything. Use ${p.hints.allow_say!.replace(/^Project/, "project")}`, "allow");
  // Refused, never cut (#669): a cut could turn owner/repo into the whole owner. Stored with single spaces, so a list
  // that fits still fits when the card sends it back with commas.
  const list = allowed(cfg).join(" ");
  if (Array.from(list).length > CFG_MAX) throw new BadValue(`${p.hints.allow_label}: the list is too long, at most ${CFG_MAX} characters.${kind === "jira" ? "" : kind === "github" ? " Allow an owner instead of its repositories one by one." : " Allow a group instead of its projects one by one."}`, "allow");
  cfg.allow = list;
  if (Object.hasOwn(b, "field_map")) {
    if (!p.fields.includes("field_map")) throw new BadValue(`${p.label} has no field mappings`);
    cfg.field_map = parseFieldMap(b.field_map);
  }
  if (!Object.hasOwn(b, "deployment")) {
    // Kept if stored; rows saved before deployments existed, and callers that don't say, get it from the base URL.
    cfg.deployment = intDeployment(kind, cfg);
  }
  if (cfg.deployment !== "cloud" && cfg.deployment !== "server") throw new BadValue("Deployment must be cloud or server");
  if (cfg.deployment === "cloud" && INT_ONPREM.some(k => truthy(b[k]))) {
    const name = p.cloud_base ? p.deployments[0]![1] : `${p.label} ${p.deployments[0]![1]}`;
    throw new BadValue(`${name} always uses checked https. A CA bundle, self-signed certificates and plain http are only for ${p.deployments[1]![1]}.`);
  }
  const eff = intEffective(kind, cfg);
  const baseUrl = String(eff.base_url ?? "");
  // The same parser fetch() uses (webUrl), so the host checked here is the host called.
  const u = webUrl(baseUrl);
  const why = baseUrl ? urlSay(baseUrl) : "";
  if (why) throw new BadValue(`The base URL ${why}. Enter it like ${cfg.deployment === "cloud" && p.hints.cloud_url || p.hints.base_url}.`, "base_url");
  if (u?.protocol === "http:" && !truthy(eff.allow_http)) {
    throw new BadValue(`The base URL must start with https://. Plain http:// can only be allowed for ${p.deployments[1]![1]}, in a test setup.`, "base_url");
  }
  if (truthy(eff.ca_file) && !isFile(String(eff.ca_file))) throw new BadValue("No CA bundle at that path on the server", "ca_file");
  if (CTRL_RE.test(truthy(cfg.email) ? String(cfg.email) : "")) {
    throw new BadValue("The email can't contain line breaks or control characters", "email");
  }
  let tok = text(b.token ?? null, "Token") as string | null;
  tok = tok && strip(tok) ? strip(tok) : null;
  if (tok && CTRL_RE.test(tok)) throw new BadValue("The token can't contain line breaks or control characters", "token");
  const ob = String(intEffective(kind, old).base_url ?? "");
  const o = webUrl(ob);
  const moved = !!ob && (o?.protocol !== u?.protocol || o?.host !== u?.host);
  return [cfg, tok, moved];
}
