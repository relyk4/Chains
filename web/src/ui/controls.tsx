// Small shared controls (docs/DESIGN.md, Components). Each renders the classes the styles and tests know, and passes
// ids, data-* and aria-* through.
import { useId, type ButtonHTMLAttributes, type ComponentProps, type ReactNode, type Ref } from 'react';
import { Checkbox } from './fields';
import { Ico } from './Icon';
import { Info } from './Info';
import { Tip } from './Tip';

type Data = Partial<Record<`data-${string}`, string>>;

/** A square button showing one icon (.btn.icon). The label is its accessible name and, unless tip says more, its tooltip. */
export function IconButton({ icon, label, tip, className, ref, ...rest }: { icon: string; label: string; tip?: string; ref?: Ref<HTMLButtonElement> } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & Data) {
  return <Tip tip={tip ?? label}><button {...rest} ref={ref} className={'btn icon' + (className ? ' ' + className : '')} aria-label={label}><Ico n={icon} /></button></Tip>;
}

/** A count badge (.cnt): a small pill after a label ("Filter 2", "Removed 3", a section heading), in place of "(2)".
 *  tone 'late' fills it in --late, for a count of problems; 'inv' inverts the colours of what holds it, which sets
 *  --cnt-ink (the ground) and --cnt-ground (the text), as a retro column does. label says what the number counts to screen readers
 *  ("3 flagged"); without it the number is read as is, after the words it sits by. */
export function Count({ n, tone, label, id }: { n: number; tone?: 'late' | 'inv'; label?: string; id?: string }) {
  const cls = 'cnt' + (tone ? ' ' + tone : '');
  return label ? <span className={cls} id={id}><span aria-hidden="true">{n}</span><span className="vh">{label}</span></span> : <span className={cls} id={id}>{n}</span>;
}

/** A side panel's or panel-like dialog's header: its title and a close button. */
export function PanelHeader({ title, close }: { title: ReactNode; close: { label: string; onClick: () => void; ref?: Ref<HTMLButtonElement> } & Data }) {
  return <div className="panel-hd"><h2>{title}</h2><IconButton icon="x" tip="Close" {...close} /></div>;
}

interface Choice<K extends string> { v: K; label: ReactNode; tip?: string }
/**
 * Segmented control (.seg): one choice of a few, each a button with aria-pressed. `attr` names the data attribute each
 * button carries (its value, or `data` of it); onPick is left out where a parent listens for clicks on that attribute.
 */
export function Segmented<K extends string>({ choices, value, onPick, attr, data, className, ...group }: {
  choices: readonly Choice<K>[]; value: K; onPick?: (v: K) => void; attr: `data-${string}`; data?: (v: K) => string; className?: string;
  id?: string; hidden?: boolean; 'aria-label'?: string; 'aria-labelledby'?: string;
}) {
  return <div {...group} className={'seg' + (className ? ' ' + className : '')} role="group">
    {choices.map(c => <Tip key={c.v} tip={c.tip}><button type="button" {...{ [attr]: data ? data(c.v) : c.v }} aria-pressed={c.v === value} onClick={onPick && (() => onPick(c.v))}>{c.label}</button></Tip>)}
  </div>;
}

/** A checkbox with its words, the whole row a label (.fo in menus, .ckf in Settings, .pk in pick lists). */
export function CheckRow({ cls, inner, ...box }: { cls: string; inner: ReactNode } & ComponentProps<typeof Checkbox>) {
  return <label className={cls}><Checkbox {...box} />{inner}</label>;
}

/** A Settings row (#250): a short label with any longer help behind an Info button beside it, and its control. children
 *  may be a function of the label's id, for a control whose own words need the label to make sense ("Reset"). */
export function SetRow({ label, htmlFor, labelId, help, children, ...data }: { label: string; htmlFor?: string; labelId?: string; help?: ReactNode; children: ReactNode | ((labelId: string) => ReactNode) } & Data) {
  const own = useId(), lid = labelId ?? own;
  return <div className="aprow" {...data}>
    <div className="aprow-l">{htmlFor ? <label htmlFor={htmlFor} id={lid}>{label}</label> : <span id={lid}>{label}</span>}
      {help ? <Info label={'About ' + label.toLowerCase()} className="aphelp-b"><p className="infot">{help}</p></Info> : null}</div>
    <div className="aprow-c">{typeof children === 'function' ? children(lid) : children}</div>
  </div>;
}

/** A task whose owner is out while it's due or in progress (#200); tip: who, and when ("Alex is out Dec 8–12"). */
export const OwnerOut = ({ tip }: { tip: string }) => <Tip tip={tip}><i className="chip late rk" data-oo="">Owner out</i></Tip>;

/** The date flag of an item or release (.chip.late): overdue, else a late start, else at risk (dashed). Each tip is optional. */
export function LateFlag({ od, ls, rk, tips = {} }: { od?: number; ls?: number; rk?: number; tips?: { od?: string; ls?: string; rk?: string } }) {
  return od ? <Tip tip={tips.od}><i className="chip late">{`Overdue ${od}d`}</i></Tip>
    : ls ? <Tip tip={tips.ls}><i className="chip late">{`Late start ${ls}d`}</i></Tip>
      : rk ? <Tip tip={tips.rk}><i className="chip late rk">At risk</i></Tip> : null;
}
