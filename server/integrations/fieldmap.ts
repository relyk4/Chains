// Jira field mappings (#360): an admin maps a Jira field, by id (customfield_10042) or by its name, to a custom field
// on plan items. A pull fills it; Send changes writes it back only for mappings the admin marked writable.
import { BadValue, isDict, type Dict } from "../compat";

export const FIELD_TYPES = ["text", "number", "date", "select"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export interface FieldMapRow { jira: string; name: string; type: FieldType; write: boolean }

const MAX_MAPS = 30;
const CTRL_RE = /[\x00-\x1f\x7f]/;
/** A Jira field id rather than a name: customfield_N, or a system field's lower camel case id (environment). */
export const JIRA_ID_RE = /^(?:customfield_\d{1,12}|[a-z][A-Za-z]{0,40})$/;

const clean = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";

/** The stored mappings, made safe: anything malformed is skipped, so a hand-edited row never breaks a pull. */
export function fieldMapOf(cfg: Dict): FieldMapRow[] {
  const out: FieldMapRow[] = [], seen = new Set<string>();
  for (const r of Array.isArray(cfg.field_map) ? cfg.field_map : []) {
    if (!isDict(r)) continue;
    const jira = clean(r.jira, 100), name = clean(r.name, 80), type = FIELD_TYPES.find(t => t === r.type);
    if (!jira || !name || !type || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ jira, name, type, write: r.write === true });
    if (out.length === MAX_MAPS) break;
  }
  return out;
}

/** The mappings a settings PUT sends, checked; a refusal names what to fix. */
export function parseFieldMap(v: unknown): FieldMapRow[] {
  if (!Array.isArray(v)) throw new BadValue("field_map must be a list of mappings");
  if (v.length > MAX_MAPS) throw new BadValue(`At most ${MAX_MAPS} field mappings`);
  const out: FieldMapRow[] = [], seen = new Set<string>();
  for (const r of v) {
    if (!isDict(r)) throw new BadValue("Each field mapping needs a Jira field and a plan field name");
    const jira = clean(r.jira, 101), name = clean(r.name, 81);
    if (!jira || !name) throw new BadValue("Each field mapping needs a Jira field and a plan field name");
    if (jira.length > 100 || CTRL_RE.test(jira)) throw new BadValue("A Jira field is its id, like customfield_10042, or its name, up to 100 characters");
    if (name.length > 80 || CTRL_RE.test(name)) throw new BadValue("A plan field name is up to 80 characters on one line");
    const type = FIELD_TYPES.find(t => t === (r.type ?? "text"));
    if (!type) throw new BadValue("A field's type must be text, number, date or select");
    if (seen.has(name.toLowerCase())) throw new BadValue(`Two mappings fill the plan field ${name}`);
    seen.add(name.toLowerCase());
    out.push({ jira, name, type, write: r.write === true });
  }
  return out;
}
