// Chat and webhook posts (#415): plan changes, posted to one address the server's admin typed (a Slack or Teams
// incoming webhook, or any URL that takes JSON). Only with --integrations, only while the admin has it on, and only for
// plans open to everyone: a restricted plan's names never leave the server, not even once it
// is open again (#935). The address is a secret (anyone holding a
// Slack webhook can post to the channel): it lives in the secrets file, the page sees only its host, and errors name
// only the host. A plan posts its first change at once, then at most once a minute with what changed since.
import type { Database } from "bun:sqlite";
import { secretToken, setSecretToken, tx } from "../db";
import { setting } from "../groups";
import { now, BadValue, type Dict } from "../compat";
import { httpPost, IntError, webUrl, type IntCfg } from "./http";

const KEY = "webhook";
/** Seconds between two posts about one plan: a burst of autosaves is one message. */
const GAP = 60;
/** Change lines in one message; the rest are counted. */
const LINES = 10;
/** Longest message text, well under Slack's and Teams' limits. */
const MAX_TEXT = 3000;

interface HookAdmin { enabled: boolean; allow_http: boolean }

function adminCfg(con: Database): HookAdmin {
  const v = setting(con, KEY), c = v ? JSON.parse(v) as Partial<HookAdmin> : {};
  return { enabled: c.enabled === true, allow_http: c.allow_http === true };
}

/** The webhook part of GET /api/integrations: never the address, only its host. */
export const hookPublic = (con: Database): Dict => ({ ...adminCfg(con), host: webUrl(secretToken(KEY))?.host ?? "" });

/** PUT /api/integrations/webhook {enabled, url, allow_http}: the admin's settings (the caller checked the token).
 * An empty or absent url keeps the stored one. */
export function putHook(con: Database, b: Dict): Dict {
  const next = adminCfg(con);
  let url = secretToken(KEY);
  if (typeof b.url === "string" && b.url.trim()) {
    const u = webUrl(b.url.trim());
    if (!u) throw new BadValue("The address must be an http:// or https:// address with a host and no user name or password", "url");
    url = u.href;
  }
  if (Object.hasOwn(b, "allow_http")) next.allow_http = b.allow_http === true;
  if (Object.hasOwn(b, "enabled")) next.enabled = b.enabled === true;
  if (next.enabled && !url) throw new BadValue("Enter the webhook address before turning posts on", "url");
  if (next.enabled && url.startsWith("http:") && !next.allow_http) throw new BadValue("Only https:// addresses are allowed unless plain http is allowed", "url");
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(KEY, JSON.stringify(next));
  setSecretToken(KEY, url);
  return hookPublic(con);
}

async function post(cfg: HookAdmin, text: string, extra: Dict): Promise<void> {
  const c: IntCfg = { allow_http: cfg.allow_http, _deadline: now() + 15 };
  // `text` is what Slack and Teams show; a generic receiver also gets the structured fields. Slack reads &, < and > as
  // markup (<url|text> links, @-mentions), so plan text can't make one.
  const t = (text.length > MAX_TEXT ? text.slice(0, MAX_TEXT - 1) + "…" : text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await httpPost(c, secretToken(KEY), { text: t, ...extra });
}

/** POST /api/integrations/webhook/test: one test message; {ok, message}. */
export async function testHook(): Promise<Dict> {
  const cfg = tx(adminCfg);
  if (!cfg.enabled) return { ok: false, message: "Turn posts on first: the server makes no calls while they are off." };
  try {
    await post(cfg, "Relyk Chains can post here: plan changes will appear in this channel.", { event: "test" });
    return { ok: true, message: `Sent a test message to ${webUrl(secretToken(KEY))?.host ?? ""}.` };
  } catch (e) {
    if (!(e instanceof IntError)) throw e;
    return { ok: false, message: e.message };
  }
}

// Per plan: the last change already posted, and whether a post is waiting out the gap.
const seen = new Map<string, number>(), waiting = new Set<string>();

/** old is null where it may have been typed while the plan was restricted: the post leaves it out. */
type Change = { id: number; user: string; item_name: string; field: string; old: string | null; new: string };

/** After a save of plan `pid` (its changes logged): post them now, or after the gap when it posted lately. */
export function hookChanged(pid: string): void {
  // After the save's transaction: hookPost reads what it wrote.
  if (!waiting.has(pid)) setTimeout(() => void hookPost(pid), 0);
}

/** The changes of an open plan to post: those after `last`, the last one posted; with none posted since the server
 * started, this save's on. Never what changed while the plan was restricted (#935): it is open now, so its last access
 * change is the one that opened it, and nothing before that is posted, nor the value a field had then. */
export function unposted(con: Database, pid: string, last: number | undefined): Change[] {
  const max = (where: string, ...args: string[]) => (con.query(`SELECT max(id) AS m FROM changes WHERE plan_id=? AND ${where}`).get(pid, ...args) as { m: number | null }).m ?? 0;
  const from = last ?? max("rev<(SELECT rev FROM plans WHERE id=?)", pid), opened = max("item_type='plan' AND field='Access'");
  return con.query(`SELECT id, user, item_name, field, new,
    CASE WHEN ?1>0 AND id>?1 AND field<>'Deleted' AND NOT EXISTS (SELECT 1 FROM changes b
      WHERE b.plan_id=a.plan_id AND b.item_id=a.item_id AND b.field=a.field AND b.id>?1 AND b.id<a.id) THEN NULL ELSE old END AS old
    FROM changes a WHERE plan_id=?2 AND id>?3 AND id>=?1 ORDER BY id`).all(opened, pid, from) as Change[];
}

async function hookPost(pid: string): Promise<void> {
  const got = tx(con => {
    const cfg = adminCfg(con);
    if (!cfg.enabled || !secretToken(KEY)) return null;
    const p = con.query("SELECT name, access FROM plans WHERE id=?").get(pid) as { name: string; access: string | null } | null;
    // A restricted plan (#375) is never posted: whoever reads the channel may not be allowed to see it.
    if (!p || p.access !== null) return null;
    const rows = unposted(con, pid, seen.get(pid));
    return rows.length ? { cfg, name: p.name, rows } : null;
  });
  if (!got) return;
  seen.set(pid, got.rows.at(-1)!.id);
  waiting.add(pid);
  setTimeout(() => { waiting.delete(pid); if ((seen.get(pid) ?? 0) < lastId(pid)) void hookPost(pid) }, GAP * 1000);
  const who = [...new Set(got.rows.map(r => r.user || "Someone"))].join(", ");
  const line = (r: Change) => `• ${r.item_name ? r.item_name + ": " : ""}${r.field}${r.old === null ? `: ${r.new || "(none)"}` : r.old || r.new ? `: ${r.old || "(none)"} → ${r.new || "(none)"}` : ""}`;
  const more = got.rows.length - LINES;
  const text = [`${who} changed ${got.name}`, ...got.rows.slice(0, LINES).map(line), ...more > 0 ? [`…and ${more} more`] : []].join("\n");
  try {
    await post(got.cfg, text, { event: "plan_changed", plan: { id: pid, name: got.name }, by: who,
      changes: got.rows.slice(0, LINES).map(r => ({ item: r.item_name, field: r.field, old: r.old, new: r.new })), more: Math.max(0, more) });
  } catch (e) { // a failed post never fails the save; the admin sees why with Test
    if (!(e instanceof IntError)) process.stderr.write(`webhook post failed (${(e as Error)?.constructor?.name ?? "Error"})\n`);
  }
}

const lastId = (pid: string) => tx(con => (con.query("SELECT max(id) AS m FROM changes WHERE plan_id=?").get(pid) as { m: number | null }).m ?? 0);
