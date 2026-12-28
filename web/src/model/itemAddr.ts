// The address of an item's page (#754): #item/<plan id>/<item id>. The ids are the stored ones, not the codes, so a
// link still opens the same item after rows move.
export interface ItemAddr { plan: string; item: string }
const RE = /^#item\/([\w-]{1,64})\/([\w-]{1,64})$/;
/** The plan and item an address names, or null when it isn't an item's page. */
export function itemAddr(hash: string): ItemAddr | null {
  const m = RE.exec(hash);
  return m ? { plan: m[1]!, item: m[2]! } : null;
}
export const itemHash = (plan: string, item: string) => `#item/${plan}/${item}`;
