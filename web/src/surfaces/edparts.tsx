// Small pieces of the editor drawer (editor.js, actions.js, map.js, views.js and core.js helpers it draws with).
import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { days, fd, TYPES, tag } from '../model/core';
import { lateHeld, linkState, rkTxt, tasksUnder } from '../model/compute';
import { GRP_WARN, spanTxt } from '../model/grpDates';
import { actualSay } from '../model/taskDates';
import type { Computed, GrpDates, Item, Link, Plan, RelStat } from '../model/types';
import { beginEdit, soft } from '../state/store';
import { useCanEdit } from '../state/hooks';
import { CheckRow, Count, IconButton } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { Ico } from '../ui/Icon';
import { ItemLink, PagePlan } from './itemLink';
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
/** A linked item's owner, on an item's page only (#754): the panel has no room for it. */
export function RowOwner({ it }: { it: Item }) {
  return useContext(PagePlan) !== null && it.owner ? <span className="muted rown">{it.owner}</span> : null;
}
/** An item as a chip (docs/DESIGN.md, Item chip): status shape, ID and name opening it, optional link tag and meta. */
export function ItemChip({ C, d, all, pre, l, to, meta }: { C: Computed; d: string; all?: boolean; pre?: ReactNode; l?: Link; to?: string | null; meta?: ReactNode }) {
  const page = useContext(PagePlan) !== null;
  return <span className="irow" data-lkey={l && to ? `${l.id}>${to}` : undefined}>{pre ?? (all || C.isP(d) ? <KindGlyph C={C} n={C.map[d]!} /> : null)}<ItemLink className="lnk" d={d}>{nameOf(C, d)}</ItemLink>{l ? <Ltag l={l} /> : null}{page && l ? <span className={'dst ' + linkState(C, l).toLowerCase()}>{linkState(C, l)}</span> : null}{meta}{all ? <RowOwner it={C.map[d]!} /> : null}</span>;
}

const goBtns = (C: Computed, list: string[], cls: string) => list.map((d, i) => [i ? ', ' : '', <ItemLink className={cls} d={d}>{nameOf(C, d)}</ItemLink>]);
/** "Held up by overdue: …" (core.js lateTxt). */
export const lateTxt = (C: Computed, id: string): ReactNode[] => lateHeld(C, id) ? [<br />, <span className="ltc">Held up by overdue:</span>, ' ', goBtns(C, C.lateUp[id]!, 'lnk inl late')] : [];
export const heldTxt = (C: Computed, list: string[]): ReactNode[] => list.length ? [<br />, 'Held up by: ', goBtns(C, list, 'lnk inl bad')] : [];

/** Which links an item's status breaks, in words; '' when none. */
export function linkWarn(C: Computed, id: string): string {
  const w = C.warn[id] ?? [];
  return w.length ? `Status breaks ${w.length === 1 ? 'a link' : w.length + ' links'}: ${w.map(l => `this is ${l.type[1] === 'S' ? 'started' : 'done'} but ${C.lbl[l.id]} has not ${l.type[0] === 'S' ? 'started' : 'finished'} (${l.type})`).join('; ')}.` : '';
}

/** An objective's or feature's tasks' span and flags under its own dates (#557). */
function grpLines(C: Computed, g: GrpDates): ReactNode[][] {
  const l: ReactNode[][] = [], s = spanTxt(g), n = g.rk?.length ?? 0;
  if (s) l.push([`Its ${s}.`]);
  if (g.od) l.push([<b className="ltc">{`Overdue by ${days(g.od)}`}</b>, `: target end ${fd(g.due!)}.`]);
  if (g.run) l.push([<b className="ltc">Late:</b>, ` its tasks run to ${fd(g.to!)}, ${days(g.run)} past its target end.`]);
  if (n) l.push([<b className="ltc">At risk:</b>, ` ${g.rk!.map(id => C.lbl[id]).join(', ')} ${n === 1 ? 'ends' : 'end'} within ${days(GRP_WARN)} of its target end.`]);
  if (g.fl) l.push([`Finished ${days(g.fl)} after its target end.`]);
  return l;
}
/** The summary under an item's dates (map.js dateSay): a task's actual dates against its target ones, then the flags. */
export function DateSay({ C, it }: { C: Computed; it: Item }) {
  const f = C.df[it.id] || {}, g = C.gd[it.id], l: ReactNode[][] = g ? grpLines(C, g) : [], t = it.type === 'task', a = t ? actualSay(it, C.T) : '';
  if (a) l.push([a]);
  if (f.od) l.push([<b className="ltc">{`Overdue by ${days(f.od)}`}</b>, t ? `: target end ${fd(f.due!)}` : '', '.']);
  if (f.ls) l.push([<b className="ltc">Late start:</b>, ` its target start was ${fd(f.sb!)}, ${days(f.ls)} ago.`]);
  if (f.rk) l.push([<b className="ltc">At risk:</b>, ` ${rkTxt(C, f)}.`]);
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
  setTimeout(() => { if (b.disabled && document.activeElement !== b) document.querySelector<HTMLElement>(`:is(#dr,#itemp) [data-act="${PAIR[b.dataset.act!]}"]`)?.focus() });
}
/** A step or gate button: after its action, focus moves to its pair if a re-render disabled it. */
export const act = (a: string, fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { const b = e.currentTarget; fn(); if (PAIR[a]) pairFocus(b) };
/** A plan date field: typing a whole date or picking one edits softly, after the undo snapshot taken on focus. */
export function DateIn({ value, set, ...rest }: { value: string; set: (S: Plan, v: string) => void; label: ReactNode; id: string; 'aria-describedby'?: string; min?: string; max?: string; outside?: string; check?: (v: string) => string; required?: boolean; placeholder?: string; onRefuse?: (why: string) => void } & Record<`data-${string}`, string>) {
  return <DateField value={value} onFocus={beginEdit} onChange={v => soft(S => set(S, v))} {...rest} />;
}
/** A button that asks for a second click before it fires (Delete). quiet: until then it shows only its icon, the label
 * being its name and tooltip. */
export function Arm({ label, armed: alabel, onFire, tip, icon, quiet, className, ...rest }: { label: string; armed: string; onFire: () => void; tip?: string; icon?: string; quiet?: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & Record<`data-${string}`, string>) {
  const [on, setOn] = useState(false), t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const bare = quiet && !on;
  return <button data-tip={bare ? label : tip} aria-label={bare ? label : undefined} className={bare ? className + ' icon' : className} {...rest} data-armed={on ? '1' : undefined} onClick={() => { clearTimeout(t.current); if (on) { setOn(false); onFire(); return } setOn(true); t.current = setTimeout(() => setOn(false), 3500) }}>{icon ? <Ico n={icon} /> : null}{on ? alabel : bare ? null : label}</button>;
}

/** The items an entry of a plan-data log concerns (Decision log #330, Risks & issues #328), each opening in the plan, then
 * a search to link more; pre: the id prefix (`${pre}-links`, `-link`, `-iq`). only: the items it may link (a roadmap
 * bar #397: objectives and features); title: the field's name. */
export function LinkedItems({ C, ids, pre, link, only, title = 'Linked items' }: { C: Computed; ids: string[]; pre: string; link: (item: string, on: boolean) => void; only?: (t: Item) => boolean; title?: string }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), items = ids.filter(x => C.map[x]), box = useRef<HTMLDivElement>(null);
  // Esc in the open list closes the list alone. On the window, so it comes before the dialog's own Esc on the document.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !box.current?.contains(e.target as Node)) return;
      e.preventDefault(); e.stopPropagation(); setOpen(false);
      box.current.querySelector<HTMLElement>('[aria-expanded]')?.focus();
    };
    addEventListener('keydown', esc, true);
    return () => removeEventListener('keydown', esc, true);
  }, [open]);
  return <div ref={box} className="field ilinks" id={pre + '-links'}><span>{title}<Count n={items.length} /></span>
    {items.length ? <div className="ilist">{items.map(x => <ItemChip key={x} C={C} d={x} all meta={<IconButton icon="x" className="sm" data-unlink={x} label={`Unlink ${C.lbl[x]} ${C.map[x]!.name}`} onClick={() => link(x, false)} />} />)}</div> : null}
    <div className="btns"><button className="btn sm" id={pre + '-link'} aria-expanded={open} onClick={() => setOpen(!open)}><Ico n="link" />{open ? 'Done linking' : 'Link items'}</button></div>
    {open ? <div className="pickw"><span className="srch"><Ico n="search" /><input id={pre + '-iq'} type="search" aria-label="Find an item to link" placeholder="Search the plan's items" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span>
      <div className="pick"><Pick C={C} q={q} on={new Set(ids)} link={link} only={only} /></div></div> : null}
  </div>;
}
function Pick({ C, q, on, link, only }: { C: Computed; q: string; on: Set<string>; link: (item: string, on: boolean) => void; only?: (t: Item) => boolean }) {
  const ql = q.trim().toLowerCase(), order = useOutline(C);
  const list = order.filter(t => (!only || only(t)) && (!ql || `${C.lbl[t.id]} ${t.name}`.toLowerCase().includes(ql))).slice(0, 200);
  if (!list.length) return <p className="empty">Nothing matches.</p>;
  return <>{list.map(t => <CheckRow key={t.id} cls="pk" data-dlink={t.id} checked={on.has(t.id)} onChange={v => link(t.id, v)}
    inner={<><span className="cd">{C.lbl[t.id]}</span><span className="nm">{t.name}</span></>} />)}</>;
}
/** Every item in outline order: milestones, externals, then the tree. */
function useOutline(C: Computed): Item[] {
  return useMemo(() => { const out: Item[] = [...C.mss, ...C.exts], seen = new Set(out.map(i => i.id)); const walk = (p: string) => (C.kids[p] || []).forEach(n => { if (!seen.has(n.id)) { seen.add(n.id); out.push(n) } walk(n.id) }); walk('root'); return out }, [C]);
}

/** An editor's fields, turned off as one while the plan is view only for you (#375); the header's Close stays outside. */
export function EditOnly({ children }: { children: ReactNode }) {
  return <fieldset className="edfs" disabled={!useCanEdit()}>{children}</fieldset>;
}
