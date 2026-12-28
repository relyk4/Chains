// A GitLab issue's merge requests (#542), read on demand for the open item: related_merge_requests and closed_by,
// one list. Never part of the pull: it would cost two calls per issue per pull.
import { get, isDict, now, or, quote, str, type Dict, type JsonVal } from "../compat";
import { og, pages, refKey } from "./common";
import { http, IntError, webUrl, type IntCfg } from "./http";

const TTL = 60, MAX_CACHED = 200, MAX_MRS = 50;
const cache = new Map<string, { ts: number; more: number; mrs: Dict[] }>();

/** The base URL's origin and path, so a link elsewhere (another host, or outside a sub-path install) is dropped. */
function onBase(cfg: IntCfg, url: unknown): string {
  const base = webUrl(str(or(cfg.base_url, "")));
  const u = typeof url === "string" ? webUrl(url) : null;
  if (!base || !u || u.origin !== base.origin) return "";
  const pre = base.pathname.replace(/\/+$/, "");
  return !pre || u.pathname.startsWith(pre + "/") ? u.href : "";
}

function mr(cfg: IntCfg, m: JsonVal): Dict | null {
  if (!isDict(m)) return null;
  const url = onBase(cfg, get(m, "web_url"));
  const iid = get(m, "iid");
  if (!url || typeof iid !== "number" || !Number.isInteger(iid)) return null;
  const st = str(or(get(m, "state"), ""));
  const merged = get(m, "merged_at");
  return { ref: str(or(og(get(m, "references"), "full"), "")) || `!${iid}`,
    title: str(or(get(m, "title"), "")), state: ["opened", "merged", "closed", "locked"].includes(st) ? st : "opened", url,
    merged_at: typeof merged === "string" ? merged : null };
}

/** Merge requests for group/project#iid, at most MAX_MRS, and how many more there are; cached TTL seconds per base URL and key. */
export async function gitlabMrs(cfg: IntCfg, key: string): Promise<{ mrs: Dict[]; more: number }> {
  const ref = refKey(key);
  if (!ref) throw new IntError(`${key} is not a GitLab issue key`);
  const ck = `${str(or(cfg.base_url, ""))}\n${key.toLowerCase()}`;
  const hit = cache.get(ck);
  if (hit && now() - hit.ts < TTL) return { mrs: hit.mrs, more: hit.more };
  const base = str(or(cfg.base_url, "")).replace(/\/+$/, "") + "/api/v4/projects/" + quote(ref[0], "") + "/issues/" + ref[1] + "/";
  const head = { "PRIVATE-TOKEN": str(or(cfg.token, "")) };
  const seen = new Set<string>(), mrs: Dict[] = [];
  for (const path of ["related_merge_requests", "closed_by"]) {
    const got = await pages(page => http(cfg, "GET", `${base}${path}?per_page=100&page=${page}`, head), "GitLab sent a merge request list the server could not read");
    for (const m of got) {
      const x = mr(cfg, m);
      if (x && !seen.has(x.url as string)) {
        seen.add(x.url as string);
        mrs.push(x);
      }
    }
  }
  const out = { mrs: mrs.slice(0, MAX_MRS), more: Math.max(0, mrs.length - MAX_MRS) };
  cache.delete(ck);
  cache.set(ck, { ts: now(), ...out });
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return out;
}
