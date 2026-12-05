// Small pieces of the editor drawer (editor.js, actions.js, map.js, views.js and core.js helpers it draws with).
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { days, fd, TYPES, tag } from '../model/core';
import { lateHeld, rkTxt, tasksUnder, upOf } from '../model/compute';
import type { Computed, Item, Link, Plan, RelStat } from '../model/types';
import { beginEdit, soft } from '../state/store';
import { go } from '../state/items';
import { DateField } from '../ui/DateField';
import { Ico } from '../ui/Icon';
import { featDone, featLate, KindGlyph } from './rowbits';

/** Children with neighbouring strings joined into one, so each run of text is one text node as in the classic markup
 * (web/ARCHITECTURE.md, Markup parity). Falsy parts are dropped. */
export function J(...p: ReactNode[]): ReactNode[] {
  const out: ReactNode[] = [];
  const walk = (x: ReactNode) => {
    if (x == null || x === false || x === true || x === '') return;
    if (Array.isArray(x)) { x.forEach(walk); return }
    if (typeof x === 'string' || typeof x === 'number') { const n = out.length - 1; if (typeof out[n] === 'string') out[n] += String(x); else out.push(String(x)); return }
    out.push(x);
  };
  p.forEach(walk);
  // J's pieces are a fixed sequence for each call, so a piece's place is its identity.
  // eslint-disable-next-line @eslint-react/no-array-index-key
  return out.map((x, i) => typeof x === 'string' ? x : <Fragment key={i}>{x}</Fragment>);
}


export const nameOf = (C: Computed, d: string) => `${C.lbl[d]} ${C.map[d]!.name}`;
function Ltag({ l }: { l: Link }) { return <i data-tip={TYPES[l.type]} className={`tp ${l.type}${l.st === 'blocked' ? ' bk' : ''}`}>{tag(l)}</i> }
/** A feature's state as a status dot, so feature rows line up with task rows. */
export function FeatDot({ C, f }: { C: Computed; f: Item }) {
  return <span className={'dot ' + (featDone(C, f) ? 'done' : featLate(C, f) ? 'blocked' : tasksUnder(C, f).some(t => t.status === 'doing' || t.status === 'done') ? 'doing' : '')}></span>;
}
/** An item as a chip (docs/DESIGN.md, Item chip): status shape, ID and name opening it, optional link tag and meta. */
export function ItemChip({ C, d, all, pre, l, meta }: { C: Computed; d: string; all?: boolean; pre?: ReactNode; l?: Link; meta?: ReactNode }) {
  return <span className="irow">{pre ?? (all || C.isP(d) ? <KindGlyph C={C} n={C.map[d]!} /> : null)}<button className="lnk" data-go={d} onClick={e => { e.preventDefault(); go(d) }}>{nameOf(C, d)}</button>{l ? <Ltag l={l} /> : null}{meta}</span>;
}

const goBtns = (C: Computed, list: string[], cls: string) => list.map((d, i) => [i ? ', ' : '', <button className={cls} data-go={d} onClick={() => go(d)}>{nameOf(C, d)}</button>]);
/** "Held up by overdue: …" (core.js lateTxt). */
export const lateTxt = (C: Computed, id: string): ReactNode[] => lateHeld(C, id) ? [<br />, <span className="ltc">Held up by overdue:</span>, ' ', goBtns(C, C.lateUp[id]!, 'lnk inl late')] : [];
export const heldBy = (C: Computed, id: string) => [...upOf(C, [id])].filter(d => C.eff[d] === 'blocked');
export const heldTxt = (C: Computed, list: string[]): ReactNode[] => list.length ? [<br />, 'Held up by: ', goBtns(C, list, 'lnk inl bad')] : [];

/** Date flags under an item's dates (map.js dateSay). */
export function DateSay({ C, it }: { C: Computed; it: Item }) {
  const f = C.df[it.id] || {}, l: ReactNode[][] = [];
  if (f.od) l.push([<b className="ltc">{`Overdue by ${days(f.od)}`}</b>, it.type === 'task' ? `: due ${fd(f.due!)}` : '', '.']);
  if (f.ls) l.push([<b className="ltc">Late start:</b>, ` should have started by ${fd(f.sb!)}, ${days(f.ls)} ago.`]);
  if (f.rk) l.push([<b className="ltc">At risk:</b>, ` ${rkTxt(C, f)}.`]);
  if (f.sl) l.push([`Started ${days(f.sl)} after its start-by date.`]);
  if (f.fl) l.push([`Finished ${days(f.fl)} after its due date.`]);
  return l.length ? <p className="dsay">{J(l.map((x, i) => [i ? <br /> : null, x]))}</p> : null;
}
/** A release's overdue and at-risk lines (views.js relSay). */
export function RelSay({ C, x }: { C: Computed; x: RelStat }) {
  const after = x.after || [], xl = x.xlate || [];
  const why = [after.length ? `${after.map(t => C.lbl[t.id]).join(', ')} ${after.length === 1 ? 'is' : 'are'} due after the release date` : '', xl.length ? `it waits on ${xl.map(d => C.lbl[d]).join(', ')}, expected after the release date` : ''].filter(Boolean).join('; ');
  return <>{x.od ? <p className="dsay"><b className="ltc">{`Overdue by ${days(x.od)}`}</b>.</p> : null}{x.rk ? <p className="dsay"><b className="ltc">At risk:</b>{` ${why}.`}</p> : null}</>;
}

/** An input that commits on the native change event (blur or Enter).
 * It keeps what's typed until then and shows the plan's value again when it changes or a change is refused. */
export function CommitInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string, el: HTMLInputElement) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue'> & Record<`data-${string}`, string>) {
  const ref = useRef<HTMLInputElement>(null), cur = useRef(value), cb = useRef(onCommit);
  useLayoutEffect(() => { cur.current = value; cb.current = onCommit });
  useEffect(() => { const el = ref.current!; if (el.value !== value) el.value = value }, [value]);
  useEffect(() => {
    const el = ref.current!;
    let t: number | undefined;
    el.onchange = () => { cb.current(el.value, el); clearTimeout(t); t = window.setTimeout(() => { if (el.isConnected && document.activeElement !== el && el.value !== cur.current) el.value = cur.current }) };
    return () => { clearTimeout(t); el.onchange = null };
  }, []);
  return <input ref={ref} defaultValue={value} {...rest} />;
}

// ------------------------------------------------------------------ shared by the item and release editors
/** An action button that a re-render disabled (Move up at the top…) hands focus to its pair. */
const PAIR: Record<string, string> = { up: 'down', down: 'up', mvl: 'mvr', mvr: 'mvl', 'rg-l': 'rg-r', 'rg-r': 'rg-l' };
function pairFocus(b: HTMLButtonElement) {
  setTimeout(() => { if (b.disabled && document.activeElement !== b) document.querySelector<HTMLElement>(`#dr [data-act="${PAIR[b.dataset.act!]}"]`)?.focus() });
}
/** A step or gate button: after its action, focus moves to its pair if a re-render disabled it. */
export const act = (a: string, fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { const b = e.currentTarget; fn(); if (PAIR[a]) pairFocus(b) };
/** A plan date field: typing a whole date or picking one edits softly, after the undo snapshot taken on focus. */
export function DateIn({ value, set, ...rest }: { value: string; set: (S: Plan, v: string) => void; label: ReactNode; id: string; 'aria-describedby'?: string } & Record<`data-${string}`, string>) {
  return <DateField value={value} onFocus={beginEdit} onChange={v => soft(S => set(S, v))} {...rest} />;
}
/** A button that asks for a second click before it fires (Delete). */
export function Arm({ label, armed: alabel, onFire, tip, icon, ...rest }: { label: string; armed: string; onFire: () => void; tip?: string; icon?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & Record<`data-${string}`, string>) {
  const [on, setOn] = useState(false), t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return <button data-tip={tip} {...rest} data-armed={on ? '1' : undefined} onClick={() => { clearTimeout(t.current); if (on) { setOn(false); onFire(); return } setOn(true); t.current = setTimeout(() => setOn(false), 3500) }}>{icon ? <Ico n={icon} /> : null}{on ? alabel : label}</button>;
}
