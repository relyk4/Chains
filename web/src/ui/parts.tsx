// Page parts every module draws the same way (docs/DESIGN.md, Parts; styles/parts.css). Each passes id, data-* and
// aria-* through, so tests keep their selectors. The page shell itself is surfaces/ToolPage.tsx: it needs the app bar.
import { useId, type HTMLAttributes, type ReactNode } from 'react';
import { Count, IconButton } from './controls';
import { Ico } from './Icon';
import { Menu } from './menus';

type Data = Partial<Record<`data-${string}`, string>>;
type Level = 2 | 3 | 4;
const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ');

/** A row of controls over a list: filters, segmented choices, sort, then (after a .grow) the page's actions. With a
 *  label it is a named group, so a screen reader hears what the controls act on. */
export function Toolbar({ label, className, children, ...rest }: { label?: string; className?: string; children: ReactNode } & Data & { id?: string }) {
  return <div {...rest} className={cx('tbar', className)} role={label ? 'group' : undefined} aria-label={label}>{children}</div>;
}

/** A section's heading row: a quiet heading, an optional count, and actions on the right. */
export function SectionHead({ title, level = 3, id, count, countLabel, children }: { title: ReactNode; level?: Level; id?: string; count?: number; countLabel?: string; children?: ReactNode }) {
  const H = `h${level}` as const;
  return <div className="sec-hd"><H className="sec-h" id={id}>{title}{count === undefined ? null : <Count n={count} label={countLabel} />}</H>{children}</div>;
}

/** A titled section: SectionHead over its content, labelled by its heading. */
export function Section({ title, level = 3, count, countLabel, actions, className, children, ...rest }: { title: ReactNode; level?: Level; count?: number; countLabel?: string; actions?: ReactNode; className?: string; children: ReactNode } & Data & { id?: string }) {
  const h = useId();
  return <section {...rest} className={cx('sec', className)} aria-labelledby={h}>
    <SectionHead title={title} level={level} id={h} count={count} countLabel={countLabel}>{actions}</SectionHead>
    {children}
  </section>;
}

/** A bordered card on the page ground. compact tightens it for boards and narrow columns. */
export function Card({ as: T = 'article', compact, className, children, ...rest }: { as?: 'article' | 'section' | 'div' | 'form' | 'li'; compact?: boolean; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLElement>, 'className' | 'children'> & Data) {
  return <T {...rest} className={cx('card', compact && 'compact', className)}>{children}</T>;
}

/** A list of cards, one per <li>, stacked. */
export function CardList({ id, children }: { id?: string; children: ReactNode }) {
  return <ul className="cards" id={id}>{children}</ul>;
}

/** A card's top line: what it is (give the name .card-t) and its chips and pickers. */
export function CardHead({ as: T = 'header', children }: { as?: 'header' | 'div'; children: ReactNode }) {
  return <T className="card-hd">{children}</T>;
}

/** A paragraph of a card's text, kept as typed (line breaks shown), with an optional quiet label above it. */
export function CardText({ label, children }: { label?: string; children: ReactNode }) {
  return <p className="card-p">{label ? <b>{label}</b> : null}{children}</p>;
}

/** A small muted line: who and when, a count, a hint beside an icon. */
export function Meta({ icon, as: T = 'p', className, children, ...rest }: { icon?: string; as?: 'p' | 'span'; className?: string; children: ReactNode } & Data & { id?: string }) {
  return <T {...rest} className={cx('meta', className)}>{icon ? <Ico n={icon} /> : null}{children}</T>;
}

/** Nothing to show. Inline: one muted line with an icon. With a title: a centred block with a heading, the reason
 *  and the way out (action), framed with a dashed border when it stands in for a list. */
export function Empty({ icon, title, level = 3, action, framed, id, className, children }: { icon?: string; title?: string; level?: Level; action?: ReactNode; framed?: boolean; id?: string; className?: string; children: ReactNode }) {
  const h = useId();
  if (!title) return <p className={cx('empty-state', className)} id={id}>{icon ? <Ico n={icon} /> : null}{children}</p>;
  const H = `h${level}` as const;
  return <section className={cx('empty-state', 'block', framed && 'framed', className)} id={id} aria-labelledby={h}>
    {icon ? <Ico n={icon} /> : null}<H id={h}>{title}</H><p>{children}</p>{action}
  </section>;
}

/** Something failed to load: what went wrong, said as an alert, and Try again. */
export function ErrorRetry({ onRetry, retryId, id, className, children }: { onRetry: () => void; retryId?: string; id?: string; className?: string; children: ReactNode }) {
  return <div className={cx('empty-state', 'block', 'err', className)} id={id} role="alert">
    <Ico n="alert" /><p>{children}</p>
    <button type="button" className="btn sm" id={retryId} onClick={onRetry}><Ico n="reset" />Try again</button>
  </div>;
}

/** A placeholder while something loads: a quiet pulsing block (still under reduced motion), announced by label.
 *  size 'fill' grows to its container (a widget); 'block' (default) holds a tile's height. */
export function Skeleton({ label, size = 'block', className }: { label: string; size?: 'block' | 'fill'; className?: string }) {
  return <div className={cx('skel', size, className)} role="status" aria-busy="true" aria-label={label} />;
}

/** A field made of several controls (a segmented choice, a list of rows): its label is a span. Children given as a
 *  function get that span's id, to name their group with aria-labelledby. */
export function FieldGroup({ label, hint, labelId, className, children }: { label: ReactNode; hint?: string; labelId?: string; className?: string; children: ReactNode | ((labelId: string) => ReactNode) }) {
  const own = useId(), id = labelId ?? own;
  return <div className={cx('field', 'fgroup', className)}><span id={id}>{label}{hint ? <span className="hint">{hint}</span> : null}</span>{typeof children === 'function' ? children(id) : children}</div>;
}

/** A thin bar showing how much of something is done or used. label is read with the value ("4 of 10 done"). tone
 *  colours the fill by state: done (ok), over (late), or the default accent. */
export function Meter({ value, max, label, tone, className }: { value: number; max: number; label: string; tone?: 'ok' | 'late'; className?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <span className={cx('meter', tone, className)} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
    <span className="meter-f" style={{ width: `${pct}%` }} />
  </span>;
}

/** A row's or card's ⋯ menu: a quiet icon button that opens a Menu. label names both (say whose: "Actions for Mo"). */
export function RowMenu({ id, label, tip, triggerId, className, open, onOpenChange, children, ...data }: { id: string; label: string; tip?: string; triggerId?: string; className?: string; open?: boolean; onOpenChange?: (o: boolean) => void; children: ReactNode } & Data) {
  return <Menu id={id} label={label} open={open} onOpenChange={onOpenChange}
    trigger={<IconButton {...data} icon="more" id={triggerId} className={cx('sm quiet', className)} label={label} tip={tip} />}>{children}</Menu>;
}
