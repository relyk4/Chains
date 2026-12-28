// Links in text (`[[item:…]]`, #353) written out as words, where a reader has no plan to look them up in: a poker
// story's description (#809) and an inbox entry's comment (#693). The words are the ones the page shows.
import { GONE, LINK_RE } from "../shared/links";
import { get, head, isDict, strip, type Dict } from "./compat";

const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");

/** text with each link as what it points at in `data`: an item's key and name, a decision's or RAID entry's type and
 * title. itemOf finds an item by id. */
export function linkWords(text: string, data: unknown, itemOf: (id: string) => Dict | undefined): string {
  const entry = (list: unknown, id: string) => (Array.isArray(list) ? list : []).filter(isDict).find(x => x.id === id);
  return text.replace(LINK_RE, (_, kind: "item" | "dec" | "raid", id: string) => {
    if (kind === "item") {
      const it = itemOf(id);
      if (!it) return `(${GONE.item})`;
      const key = txt(it.type === "ext" ? it.ref : it.key, 40).trim(), name = txt(it.name, 200) || "Untitled";
      return key ? `${key} ${name}` : name;
    }
    const e = entry(get(data, kind === "dec" ? "decisions" : "raid", []), id);
    if (!e) return `(${GONE[kind]})`;
    const type = kind === "dec" ? "Decision" : txt(e.type, 20).replace(/^./, c => c.toUpperCase());
    return `${type}: ${txt(e.title, 200) || (kind === "dec" ? "Untitled decision" : "Untitled")}`;
  });
}
