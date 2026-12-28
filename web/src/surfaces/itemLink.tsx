// A link to another item: in the panel it goes to that item in the view; on an item's page (#754) it is a real link to
// that item's page, so it can be opened in a new tab and works for someone who may only view the plan.
import { createContext, useContext, type ReactNode } from 'react';
import { itemHash } from '../model/itemAddr';
import { go } from '../state/items';
import { openItemPage } from '../state/itemRoute';

/** The open plan's id inside an item's page, null anywhere else. */
export const PagePlan = createContext<string | null>(null);
/** What opening another item does here: its page from an item's page, else the view's own selection. */
export const useOpenItem = () => useContext(PagePlan) === null ? go : openItemPage;

export function ItemLink({ d, className, children }: { d: string; className: string; children: ReactNode }) {
  const plan = useContext(PagePlan);
  return plan !== null ? <a className={className} data-go={d} href={itemHash(plan, d)}>{children}</a>
    : <button className={className} data-go={d} onClick={e => { e.preventDefault(); go(d) }}>{children}</button>;
}
