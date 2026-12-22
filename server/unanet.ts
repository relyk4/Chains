// Reads Unanet's People Accrual Summary as CSV (#758): a row per person with the hours AVAILABLE on the report's end
// date, which Time off's reconcile sets balances from. The file has a header row naming its columns (Person, Hire Date
// and Period Hours Available among them, as Unanet's CSV export names them, or PERSON and AVAILABLE as the printed
// report does) and people as "Last, First (USERNAME)". The export has no date in it; a printed report's text may have
// "Totals for…" rows and its range in a line above the table ("Date Range: 1/1/2026 - 12/22/2026"). Pure: no database.
import { parseCSV, pdate } from "../web/src/model/import";

export interface UnanetRow { name: string; key: string; hours: number; hire: string | null }
export interface UnanetReport { day: string | null; rows: UnanetRow[] }

const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** A name as compared: "Last, First (USER)" and "First Last" give the same key, whatever the case and accents. */
export function nameKey(name: string): string {
  const s = name.replace(/\([^)]*\)/g, " "), i = s.indexOf(",");
  return words(i < 0 ? s : `${s.slice(i + 1)} ${s.slice(0, i)}`);
}
const PERSON = new Set(["person", "person name", "name", "employee"]), AVAILABLE = new Set(["period hours available", "available", "available hours", "available balance"]);

/** The report, or what's wrong with the file in words. */
export function readUnanet(text: string): UnanetReport | string {
  const rows = parseCSV(text), head = rows.findIndex(r => r.some(c => PERSON.has(words(c))) && r.some(c => AVAILABLE.has(words(c))));
  if (head < 0) return "This isn't a People Accrual Summary: it has no row naming the Person and Period Hours Available columns";
  const h = rows[head]!.map(words), col = (set: ReadonlySet<string>) => h.findIndex(c => set.has(c));
  const person = col(PERSON), available = col(AVAILABLE), hire = h.indexOf("hire date");
  const range = /date range:?\s*\S+\s*(?:-|–|to)\s*(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(rows.slice(0, head).map(r => r.join(" ")).join(" "));
  const out: UnanetRow[] = [];
  for (const r of rows.slice(head + 1)) {
    const name = (r[person] ?? "").trim(), n = (r[available] ?? "").replace(/[,\s]/g, "");
    if (!name || /^(grand )?totals?\b/i.test(name) || !/^-?\d+(\.\d+)?$/.test(n)) continue;
    out.push({ name, key: nameKey(name), hours: Math.round(+n * 100) / 100, hire: hire < 0 ? null : pdate(r[hire]) || null });
  }
  if (!out.length) return "The file names its columns but has no people under them";
  return { day: range ? pdate(range[1]) || null : null, rows: out };
}
