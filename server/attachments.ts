// Files attached to plan items (#417, decision 148): kept in their own table, not the plan JSON, like comments (#376),
// so an upload makes no rev, version or conflict, and planner.db's daily backups carry them. Keyed by plan and item id;
// an item deleted from the plan keeps its files (hidden, since the page asks only for items it has), so Undo brings them
// back. Served only as downloads: Content-Disposition attachment, a generic type and nosniff, so a file can't run as a
// page here. Reading needs view access to the plan; uploading and deleting need edit (the gate in routes.ts).
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import { loads, now, type Dict } from "./compat";
import type { PlanRow } from "./plans";
import { err, type Reply } from "./routes";
import { CFG } from "./config";

export const FILES_SCHEMA = `
CREATE TABLE IF NOT EXISTS item_files(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, item_id TEXT NOT NULL,
  name TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, by_name TEXT NOT NULL, created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_item_files ON item_files(plan_id, item_id, id);
`;

// The API tests set smaller caps through these, so a cap is reached without pushing megabytes; not for production use.
const envBytes = (k: string, def: number) => { const n = Number(process.env[k]); return Number.isInteger(n) && n > 0 ? n : def };
/** Largest file; most bytes across one plan's files; most files on one item. The server-wide cap is CFG.files_max. */
export const FILE_MAX = envBytes("PLANNER_TEST_FILE_MAX", 5 * 1024 * 1024), PLAN_FILES_MAX = envBytes("PLANNER_TEST_PLAN_FILES_MAX", 50 * 1024 * 1024), FILES_PER_ITEM = 50;
const MB = (n: number) => n >= 1024 * 1024 ? `${n / 1024 / 1024} MB` : `${n} bytes`;


/** A download the HTTP layer sends as bytes rather than JSON (http.ts). */
export class FileBody { constructor(readonly name: string, readonly data: Uint8Array) {} }

interface Row { id: number; item_id: string; name: string; size: number; by_name: string; created: number }
const COLS = "id, item_id, name, size, by_name, created";
const view = (f: Row) => ({ id: f.id, item: f.item_id, name: f.name, size: f.size, by_name: f.by_name, created: f.created });
const used = (con: Database, pid: string) => (con.query("SELECT COALESCE(SUM(size),0) AS n FROM item_files WHERE plan_id=?").get(pid) as { n: number }).n;

/** A stored file name: the last path part, no control characters, at most 200 characters; null when nothing is left. */
export function fileName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = (v.split(/[/\\]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return s && s !== "." && s !== ".." ? s : null;
}

/** /api/plans/<pid>/items/<item>/files and /api/plans/<pid>/files/<id>: null for other paths. */
export function routeFiles(method: string, rest: string[], plan: PlanRow, b: Dict, con: Database, user: string): Reply | null {
  const pid = plan.id;
  if (rest[0] === "items" && rest[2] === "files" && rest.length === 3) {
    const item = rest[1]!;
    if (!ID.test(item)) return err(400, "Item id must be 1 to 64 letters, digits, - or _");
    if (method === "GET") {
      const rows = con.query(`SELECT ${COLS} FROM item_files WHERE plan_id=? AND item_id=? ORDER BY id`).all(pid, item) as Row[];
      return [{ files: rows.map(view), used: used(con, pid), cap: PLAN_FILES_MAX, max: FILE_MAX }, 200];
    }
    if (method !== "POST") return err(404, "Unknown endpoint");
    const items: unknown = (loads(plan.data) as Dict).items;
    if (!Array.isArray(items) || !items.some(x => (x as Dict | null)?.id === item)) return err(404, "Item not found");
    const name = fileName(b.name);
    if (!name) return err(400, "A file needs a name");
    if (typeof b.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.data)) return err(400, "data must be the file in base64");
    const data = Buffer.from(b.data, "base64");
    if (!data.length) return err(400, "The file is empty");
    if (data.length > FILE_MAX) return err(413, `A file is up to ${MB(FILE_MAX)}`);
    if (used(con, pid) + data.length > PLAN_FILES_MAX) return err(413, `This plan's files are up to ${MB(PLAN_FILES_MAX)} in all; delete some first`);
    const all = (con.query("SELECT COALESCE(SUM(size),0) AS n FROM item_files").get() as { n: number }).n;
    if (all + data.length > CFG.files_max) return err(413, "The server has no room for more files; ask its admin");
    const n = (con.query("SELECT COUNT(*) AS n FROM item_files WHERE plan_id=? AND item_id=?").get(pid, item) as { n: number }).n;
    if (n >= FILES_PER_ITEM) return err(409, `An item holds up to ${FILES_PER_ITEM} files`);
    const id = con.query("INSERT INTO item_files(plan_id, item_id, name, size, data, by_name, created) VALUES (?,?,?,?,?,?,?)")
      .run(pid, item, name, data.length, data, user, now()).lastInsertRowid;
    return [view(con.query(`SELECT ${COLS} FROM item_files WHERE id=?`).get(id) as Row), 201];
  }
  if (rest[0] !== "files") return null;
  // Every file of the plan, for Plan settings' list of those on items no longer in it.
  if (rest.length === 1 && method === "GET") {
    const rows = con.query(`SELECT ${COLS} FROM item_files WHERE plan_id=? ORDER BY id`).all(pid) as Row[];
    return [{ files: rows.map(view), used: used(con, pid), cap: PLAN_FILES_MAX }, 200];
  }
  if (rest.length !== 2 || (method !== "GET" && method !== "DELETE")) return err(404, "Unknown endpoint");
  const fid = /^\d{1,15}$/.test(rest[1]!) ? Number(rest[1]) : 0;
  if (method === "DELETE") {
    const f = con.query(`SELECT ${COLS} FROM item_files WHERE plan_id=? AND id=?`).get(pid, fid) as Row | null;
    if (!f) return err(404, "File not found");
    con.query("DELETE FROM item_files WHERE id=?").run(f.id);
    return [{ deleted: f.id }, 200];
  }
  const f = con.query("SELECT name, data FROM item_files WHERE plan_id=? AND id=?").get(pid, fid) as { name: string; data: Uint8Array } | null;
  if (!f) return err(404, "File not found");
  return [new FileBody(f.name, f.data), 200];
}

/** The Content-Disposition of a download: always an attachment, with an ASCII fallback name and the real one encoded. */
export function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;
}
