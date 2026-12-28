// A row of tabs over one panel (docs/DESIGN.md, Tabs), on @radix-ui/react-tabs: the arrows, Home and End move along the
// row and show each tab as they reach it. The plan's view tabs (surfaces/Main.tsx) are their own, since they fold into More.
import * as T from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';

/** `id` starts the ids: `<id>-tab-<value>` for each tab, `<id>-p-<value>` for the panel, which holds `children`, the
 *  chosen tab's content. */
export function Tabs<K extends string>({ id, label, value, onPick, tabs, className, panelClass, children }: {
  id: string; label: string; value: K; onPick: (v: K) => void; tabs: readonly (readonly [K, string])[]; className?: string; panelClass?: string; children: ReactNode;
}) {
  const tab = (k: K) => `${id}-tab-${k}`, panel = (k: K) => `${id}-p-${k}`;
  return <T.Root className="tabs-r" value={value} onValueChange={v => onPick(v as K)}>
    <T.List className={'seg tabs' + (className ? ' ' + className : '')} aria-label={label}>
      {tabs.map(([k, l]) => <T.Trigger key={k} value={k} id={tab(k)} aria-controls={panel(k)}>{l}</T.Trigger>)}
    </T.List>
    {/* No Tab stop of its own: every panel has controls to land on. */}
    <T.Content value={value} className={panelClass} id={panel(value)} aria-labelledby={tab(value)} tabIndex={undefined}>{children}</T.Content>
  </T.Root>;
}
