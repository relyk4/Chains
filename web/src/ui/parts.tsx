// Page parts every module draws the same way (docs/DESIGN.md, Parts; styles/parts.css). Each takes id, className,
// data-* and aria-* and puts them on its outer element, so tests keep their selectors. The page shell itself is
// surfaces/ToolPage.tsx: it needs the app bar.
import { useId, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from 'react';
import { toHeading } from './back';
import { Count, IconButton } from './controls';
import { cx } from './cx';
import { Ico } from './Icon';
import { Menu } from './menus';

type Data = Partial<Record<`data-${string}` | `aria-${string}`, string>>;
/** What every part passes through to its outer element. */
type Pass = { id?: string; className?: string; role?: string } & Data;
type Level = 2 | 3 | 4;

/** A row of controls over a list: filters, segmented choices, sort, then (after a .grow) the page's actions. With a
 *  label it is a named group, so a screen reader hears what the controls act on. */
export function Toolbar({ label, className, children, ...rest }: Pass & { label?: string; children: ReactNode }) {
  return <div {...rest} className={cx('tbar', className)} role={label ? 'group' : undefined} aria-label={label}>{children}</div>;
}

/** A section's heading row: a quiet heading, an optional count, and actions on the right. id goes on the row;
 *  headingId on the heading (to label something by it). */
export function SectionHead({ title, level = 3, headingId, count, countLabel, className, children, ...rest }: Pass & { title: ReactNode; level?: Level; headingId?: string; count?: number; countLabel?: string; children?: ReactNode }) {
  const H = `h${level}` as const;
  return <div {...rest} className={cx('sec-hd', className)}><H className="sec-h" id={headingId}>{title}{count === undefined ? null : <Count n={count} label={countLabel} />}</H>{children}</div>;
}

/** A titled section: SectionHead over its content, labelled by its heading. */
export function Section({ title, level = 3, count, countLabel, actions, className, children, ...rest }: Pass & { title: ReactNode; level?: Level; count?: number; countLabel?: string; actions?: ReactNode; children: ReactNode }) {
  const h = useId();
  return <section aria-labelledby={h} {...rest} className={cx('sec', className)}>
    <SectionHead title={title} level={level} headingId={h} count={count} countLabel={countLabel}>{actions}</SectionHead>
    {children}
  </section>;
}

/** A bordered card on the page ground. compact tightens it for boards and narrow columns. */
export function Card({ as: T = 'article', compact, className, children, ...rest }: { as?: 'article' | 'section' | 'div' | 'form' | 'li'; compact?: boolean; className?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLElement>, 'className' | 'children'> & Data) {
  return <T {...rest} className={cx('card', compact && 'compact', className)}>{children}</T>;
}

/** A list of cards, one per <li>, stacked. */
export function CardList({ className, children, ...rest }: Pass & { children: ReactNode }) {
  return <ul {...rest} className={cx('cards', className)}>{children}</ul>;
}

/** A card's top line: what it is (give the name .card-t) and its chips and pickers. */
export function CardHead({ as: T = 'header', className, children, ...rest }: Pass & { as?: 'header' | 'div'; children: ReactNode }) {
  return <T {...rest} className={cx('card-hd', className)}>{children}</T>;
}

/** A paragraph of a card's text, kept as typed (line breaks shown), with an optional quiet label above it. */
export function CardText({ label, className, children, ...rest }: Pass & { label?: string; children: ReactNode }) {
  return <p {...rest} className={cx('card-p', className)}>{label ? <b>{label}</b> : null}{children}</p>;
}

/** A small muted line: who and when, a count, a hint beside an icon. */
export function Meta({ icon, as: T = 'p', className, children, ...rest }: Pass & { icon?: string; as?: 'p' | 'span'; children: ReactNode }) {
  return <T {...rest} className={cx('meta', className)}>{icon ? <Ico n={icon} /> : null}{children}</T>;
}

/** Nothing to show. Inline: one muted line with an icon. With a title: a centred block (a <div>, not a landmark)
 *  with a heading, the reason and the way out (action), framed with a dashed border when it stands in for a list.
 *  children go inside a <p>, so they must be inline content (text, links, <b>), never blocks. */
export function Empty({ icon, title, level = 3, action, framed, className, children, ...rest }: Pass & { icon?: string; title?: string; level?: Level; action?: ReactNode; framed?: boolean; children: ReactNode }) {
  if (!title) return <p {...rest} className={cx('empty-state', className)}>{icon ? <Ico n={icon} /> : null}{children}</p>;
  const H = `h${level}` as const;
  return <div {...rest} className={cx('empty-state', 'empty-block', framed && 'framed', className)}>
    {icon ? <Ico n={icon} /> : null}<H>{title}</H><p>{children}</p>{action}
  </div>;
}

/** Something failed to load: what went wrong, said as an alert, and Try again. children are inline (inside a <p>). busy: asked
 *  again, and waiting; the button keeps the focus meanwhile, and once it goes its section's heading has it. */
export function ErrorRetry({ onRetry, retryId, busy, className, children, ...rest }: Pass & { onRetry: () => void; retryId?: string; busy?: boolean; children: ReactNode }) {
  const btn = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const b = btn.current!, d = b.ownerDocument, near = b.closest('section, [role="dialog"], main');
    return () => { if (d.activeElement === b) queueMicrotask(() => { if (d.activeElement === d.body) toHeading(d, near) }) };
  }, []);
  return <div role="alert" {...rest} className={cx('empty-state', 'empty-block', 'err', className)}>
    <Ico n="alert" /><p>{children}</p>
    <button type="button" className="btn sm" id={retryId} ref={btn} aria-disabled={busy || undefined} onClick={busy ? undefined : onRetry}><Ico n="reset" />Try again</button>
  </div>;
}

/** A placeholder while something loads: a quiet pulsing block (still under reduced motion), its label read as a
 *  status. size 'fill' grows to its container (a widget); 'block' (default) holds a tile's height. */
export function Skeleton({ label, size = 'block', className, ...rest }: Pass & { label: string; size?: 'block' | 'fill' }) {
  return <div role="status" {...rest} className={cx('skel', 'skel-' + size, className)}><span className="vh">{label}</span></div>;
}

/** Waiting for `of` (state/useLoad.ts), or why it failed with Try again, over what an earlier read brought; nothing once it
 *  is in. what: as in "Couldn't load the workload". */
export function LoadState({ of, what, size, ...rest }: Pass & { retryId?: string; of: { data: unknown; err: string; busy: boolean; retry: () => void }; what: string; size?: 'block' | 'fill' }) {
  return of.err ? <ErrorRetry {...rest} busy={of.busy} onRetry={of.retry}>{`Couldn't load ${what}: ${of.err}`}</ErrorRetry>
    : of.data === null ? <Skeleton label={`Loading ${what}`} size={size} /> : null;
}

/** A field made of several controls (a segmented choice, a list of rows): its label is a span. Children given as a
 *  function get that span's id, to name their group with aria-labelledby. */
export function FieldGroup({ label, hint, labelId, className, children, ...rest }: Pass & { label: ReactNode; hint?: string; labelId?: string; children: ReactNode | ((labelId: string) => ReactNode) }) {
  const own = useId(), id = labelId ?? own;
  return <div {...rest} className={cx('field', 'fgroup', className)}><span id={id}>{label}{hint ? <span className="hint">{hint}</span> : null}</span>{typeof children === 'function' ? children(id) : children}</div>;
}

/** A thin bar showing how much of something is done or used. label names it; the value is clamped to the track for
 *  aria-valuenow, and over the top is said in aria-valuetext. tone colours the fill: done (ok), over (late), or
 *  the default accent. */
export function Meter({ value, max, label, tone, className, ...rest }: Pass & { value: number; max: number; label: string; tone?: 'ok' | 'late' }) {
  const top = max > 0 ? max : 1, now = max > 0 ? Math.max(0, Math.min(max, value)) : 0, pct = (now / top) * 100;
  return <span role="meter" aria-valuenow={now} aria-valuemin={0} aria-valuemax={top} aria-valuetext={max > 0 && value > max ? `${value} of ${max}, over` : `${value} of ${max}`}
    aria-label={label} {...rest} className={cx('meter', tone, className)}>
    <span className="meter-f" style={{ width: `${pct}%` }} />
  </span>;
}

/** A row's or card's ⋯ menu: a quiet icon button that opens a Menu. label names both (say whose: "Actions for Mo").
 *  className, triggerId and data-* go on the trigger button (tests find it by them); menuClass on the pop-up. */
export function RowMenu({ id, label, tip, triggerId, size = 'sm', className, menuClass, disabled, open, onOpenChange, children, ...data }: { id: string; label: string; tip?: string; triggerId?: string; size?: 'sm' | 'md'; className?: string; menuClass?: string; disabled?: boolean; open?: boolean; onOpenChange?: (o: boolean) => void; children: ReactNode } & Data) {
  return <Menu id={id} label={label} className={menuClass ? 'menu ' + menuClass : undefined} open={open} onOpenChange={onOpenChange}
    trigger={<IconButton {...data} icon="more" id={triggerId} className={cx(size === 'sm' && 'sm', 'quiet', className)} label={label} tip={tip} disabled={disabled} />}>{children}</Menu>;
}
