// The shell of a page that fills the main area in place of the plan (Standup, Ideas, Health check, the lobbies,
// Dashboard, Objectives, Portfolio, Calendar): the app bar with the rail toggle, the page's icon and title, its own
// controls and Search, then the scrolling content. docs/DESIGN.md, Parts.
import type { ReactNode } from 'react';
import { Ico } from '../ui/Icon';
import { AppBarStart } from './Main';
import { SearchBox } from './Search';

/** The app bar of a module page. bar sits after the title; end before Search, after a .grow. */
export function PageHeader({ icon, title, titleId, bar, end, search = true }: { icon: string; title: ReactNode; titleId?: string; bar?: ReactNode; end?: ReactNode; search?: boolean }) {
  return <header className="appbar">
    <AppBarStart /><h2 className="pg-ttl" id={titleId}><Ico n={icon} />{title}</h2>{bar}
    <span className="grow"></span>{end}{search ? <SearchBox /> : null}
  </header>;
}

/** A whole module page: <main> with its header and content. The content is centred in one of the two page widths
 * (docs/DESIGN.md, Parts): narrow, the reading column (--pg-w); wide, the wide one for tables and grids (--pg-w-wide).
 * The <main> is the skip link's target, so it takes focus without joining the Tab order. */
export function ToolPage({ id, className, narrow, wide, bodyClass, children, ...head }: Parameters<typeof PageHeader>[0] & { id: string; className?: string; narrow?: boolean; wide?: boolean; bodyClass?: string; children: ReactNode }) {
  return <main className={'main' + (className ? ' ' + className : '')} id={id} tabIndex={-1}>
    <PageHeader {...head} />
    <div className={'content' + (narrow ? ' pg-narrow' : wide ? ' pg-wide' : '') + (bodyClass ? ' ' + bodyClass : '')}>{children}</div>
  </main>;
}
