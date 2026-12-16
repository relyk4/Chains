// The timeline's milestone and external dependency lines (#564): drawn behind the bars from model/tlLinks.ts, with stubs
// naming the ends that aren't drawn; the picker a click on a milestone or external opens, to tick the tasks it connects
// to; and dragging from the dot at a bar's end onto a milestone, or from the dot under an external onto a bar.
import { FOLLOWED_HINT } from '../../../shared/xref';
import { Fragment, useState, type PointerEvent as RPointerEvent, type ReactElement } from 'react';
import { downOf, upOf } from '../model/compute';
import { arrowD, pathD, setHold, setNeeds, type TlLine, type TlStubs } from '../model/tlLinks';
import type { Computed, Item, Link } from '../model/types';
import { usePlan, useStore } from '../state/hooks';
import { canEdit, mutate, store, toast, toastClear, VIEW_ONLY } from '../state/store';
import { CheckRow, Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { openItem } from './QuickEdit';

const px = (n: number) => n + 'px';
const nm = (C: Computed, id: string) => `${C.lbl[id]} ${C.map[id]?.name || 'Untitled'}`;

/** The lines, under the bars: each a wide unseen stroke to hover for its tooltip, the line and its arrowhead. */
export function TlLines({ lines, w, h }: { lines: TlLine[]; w: number; h: number }) {
  return <svg className="tlk" width={w} height={h} aria-hidden="true">
    {lines.map(l => <g key={l.key} className={l.late ? 'tlkl late' : 'tlkl'} data-tip={l.tip} data-tlk={l.key} data-at={l.at}>
      <path className="tlkh" d={pathD(l.pts, false)} /><path className="tlkp" d={pathD(l.pts, l.arrow)} />{l.arrow ? <path className="tlka" d={arrowD(l.pts)} /> : null}
    </g>)}
  </svg>;
}
/** Beside a marker, the tasks at the other end of its lines that aren't drawn: the first three, each opening its task. */
export function TlStubTags({ C, stubs }: { C: Computed; stubs: TlStubs[] }) {
  return stubs.map(s => <span key={s.id} className="tlstub" style={{ left: px(s.x), top: px(s.y + 6) }}>
    {s.ends.slice(0, 3).map(e => <button type="button" key={e.id} className="lnk inl" data-id={e.id} data-tip={`Open ${nm(C, e.id)}`}>{e.txt}</button>)}
    {s.ends.length > 3 ? <span className="muted" data-tip={s.ends.slice(3).map(e => e.txt).join(', ')}>{`+${s.ends.length - 3} more`}</span> : null}
  </span>);
}

// ---------------------------------------------------------------- the picker
const AT = [{ v: 's', label: 'Start', tip: 'It can\'t start until this is delivered' }, { v: 'f', label: 'Finish', tip: 'It can\'t finish until this is delivered' }] as const;

/** A milestone's or external's marker (trigger), opening its picker on click. */
export function MarkPick({ n, trigger }: { n: Item; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  return <Pop id={'tlpk-' + n.id} labelledBy={'tlpk-h-' + n.id} className="menu tlpk" trigger={trigger} open={open} onOpenChange={setOpen}>
    <PickBody id={n.id} close={() => setOpen(false)} />
  </Pop>;
}

/** The plan's tasks by feature, ticked when the milestone requires them (or the external holds them up), each tick one
 * Undo step; for an external, whether each ticked task can't start or can't finish until it's delivered. */
function PickBody({ id, close }: { id: string; close: () => void }) {
  const { C } = usePlan(), edit = useStore(canEdit), [q, setQ] = useState(''), n = C.map[id];
  if (!n) return null;
  const ms = n.type === 'ms', ro = !edit ? VIEW_ONLY : n.xref ? FOLLOWED_HINT : '', ql = q.trim().toLowerCase();
  // A task the milestone's own work waits on can't be required by it, nor can a task the external waits on wait on it.
  const loop = ms ? downOf(C, [id]) : upOf(C, [id]);
  const linkOf = (t: Item) => ms ? n.deps.find(l => l.id === t.id) : C.links(t).find(l => l.id === id);
  const on = C.order.filter(t => linkOf(t)), nd = on.filter(t => t.status === 'done').length, groups = new Map<string, Item[]>();
  for (const t of C.order) if (!ql || `${C.lbl[t.id]} ${C.code[t.id]} ${t.name}`.toLowerCase().includes(ql)) { const g = groups.get(t.parent!); if (g) g.push(t); else groups.set(t.parent!, [t]) }
  return <div className="tlpk-b">
    <h3 id={'tlpk-h-' + id}>{ms ? 'Achieved when these tasks are done' : 'Tasks held up until it\'s delivered'}</h3>
    <p className="tlpk-s"><span className="nm">{nm(C, id)}</span><span className="muted" data-tlpk-n="">{`${nd} of ${on.length} done`}</span></p>
    {ro ? <p className="hint">{ro}</p> : null}
    {C.order.length > 8 ? <span className="srch"><Ico n="search" /><input type="search" aria-label="Find a task" placeholder="Search tasks" value={q} autoComplete="off" onChange={e => setQ(e.target.value)} /></span> : null}
    <div className="pick tlpk-l">{groups.size ? [...groups].map(([f, ts]) => <Fragment key={f}>
      <p className="tlpk-g">{nm(C, f)}</p>
      {ts.map(t => <PickRow key={t.id} C={C} n={n} t={t} l={linkOf(t)} ro={ro} loop={loop.has(t.id)} />)}
    </Fragment>) : <p className="empty">{C.order.length ? 'Nothing matches.' : 'No tasks yet.'}</p>}</div>
    <div className="btns"><button type="button" className="btn sm" data-tlpk-open={id} onClick={() => { close(); openItem(id) }}><Ico n="pencil" />{`Open ${C.lbl[id]}`}</button></div>
  </div>;
}

function PickRow({ C, n, t, l, ro, loop }: { C: Computed; n: Item; t: Item; l: Link | undefined; ro: string; loop: boolean }) {
  // A feature's link holds up every task in it: changed on the feature, not here.
  const ms = n.type === 'ms', inh = !ms && !!l && !t.deps.includes(l), off = !!ro || inh || (!l && loop), at = l && l.type[1] === 'F' ? 'f' : 's';
  return <div className="tlpk-r" data-tlpk-r={t.id}>
    <CheckRow cls={'pk' + (off ? ' off' : '')} data-tlpk={t.id} checked={!!l} disabled={off} onChange={v => mutate(S => { if (ms) setNeeds(S, n.id, t.id, v); else setHold(S, n.id, t.id, v ? 's' : null) })}
      inner={<><span className="cd">{C.lbl[t.id]}</span><span className="nm">{t.name || 'Untitled'}</span>{!l && loop ? <em>would create a loop</em> : inh ? <em>{`set on feature ${C.lbl[t.parent!]}`}</em> : null}</>} />
    {ms || !l ? null : ro || inh ? <span className="muted tlpk-at">{at === 's' ? 'Start' : 'Finish'}</span>
      : <Segmented className="tlpk-at" aria-label={`What ${C.lbl[t.id]} waits on it to do`} attr="data-tlat" value={at} onPick={v => mutate(S => setHold(S, n.id, t.id, v))} choices={AT} />}
  </div>;
}

// ---------------------------------------------------------------- drag to connect
interface Cn { from: string; ext: boolean; tlp: HTMLElement; sx: number; sy: number; svg: SVGSVGElement; path: SVGPathElement; to: HTMLElement | null; at: 's' | 'f'; on: boolean; took: () => void }
let cn: Cn | null = null, cnOn = false;
const SVG = 'http://www.w3.org/2000/svg';

/** What dropping here does, in words. */
function cnSay(C: Computed, c: Cn): string {
  if (!c.to) return c.ext ? 'Drop on a task\'s bar: its start half if it can\'t start until this is delivered, its end half if it can\'t finish' : 'Drop on a milestone this task helps achieve';
  const to = c.to.dataset.id!;
  return c.ext ? `${nm(C, to)} can't ${c.at === 's' ? 'start' : 'finish'} until ${nm(C, c.from)} is delivered` : `${nm(C, to)} is achieved when ${nm(C, c.from)} is done`;
}
/** The target under the pointer (c.to, and for a bar which half, c.at), marked; true when it changed. Everything under
 * the pointer counts, not just the top: the toast saying what a drop does can sit over a bar. */
function cnAim(c: Cn, e: PointerEvent): boolean {
  const C = store.get().plan.C, sel = c.ext ? '.tk[data-id]' : '.tmk[data-id]';
  const to = document.elementsFromPoint(e.clientX, e.clientY).map(el => el.closest<HTMLElement>(sel)).find(el => el && c.tlp.contains(el) && (c.ext ? C.isT(el.dataset.id!) : C.isM(el.dataset.id!))) ?? null;
  let at: 's' | 'f' = 's';
  if (to && c.ext) { const b = to.getBoundingClientRect(); if (e.clientX > b.left + b.width / 2) at = 'f' }
  if (to === c.to && at === c.at) return false;
  c.to?.classList.remove('cnto'); to?.classList.add('cnto'); c.to = to; c.at = at;
  return true;
}
function cnMove(e: PointerEvent) {
  const c = cn; if (!c) return;
  const r = c.tlp.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, was = c.on;
  if (!c.on) { if (Math.hypot(x - c.sx, y - c.sy) < 4) return; c.on = true; c.tlp.appendChild(c.svg) }
  e.preventDefault();
  if (cnAim(c, e) || !was) toast(cnSay(store.get().plan.C, c));
  // Square corners, as the lines are drawn: down from an external then across, across from a bar's end then up.
  c.path.setAttribute('d', c.ext ? `M${c.sx} ${c.sy}V${y}H${x}` : `M${c.sx} ${c.sy}H${x}V${y}`);
}
/** Ends a connect drag at the pointer's last place (e); Esc or a drop off a target adds nothing. Each link added is
 * one mutate(). */
function cnEnd(e: PointerEvent | null) {
  const c = cn; if (!c) return; cn = null;
  if (c.on && e) cnAim(c, e);
  c.svg.remove(); c.to?.classList.remove('cnto');
  if (!c.on) return;
  c.took();
  if (!e || !c.to) { toastClear(); return }
  const C = store.get().plan.C, to = c.to.dataset.id!, mk = c.ext ? c.from : to, t = c.ext ? to : c.from, task = C.map[t]!, say = cnSay(C, c);
  if (c.ext) {
    const l = C.links(task).find(x => x.id === mk);
    if (l && !task.deps.includes(l)) { toast(`${C.lbl[t]} already waits on ${C.lbl[mk]} through feature ${C.lbl[task.parent!]}.`); return }
    if (l && (l.type[1] === 'S') === (c.at === 's')) { toast(`Already linked: ${say}.`); return }
    if (!l && upOf(C, [mk]).has(t)) { toast(`That would make a loop: ${C.lbl[mk]} already waits on ${C.lbl[t]}.`); return }
    mutate(S => setHold(S, mk, t, c.at));
  } else {
    if (C.map[mk]!.deps.some(x => x.id === t)) { toast(`Already linked: ${say}.`); return }
    if (downOf(C, [mk]).has(t)) { toast(`That would make a loop: ${C.lbl[t]} already waits on ${C.lbl[mk]}.`); return }
    mutate(S => setNeeds(S, mk, t, true));
  }
  toast(say + '.');
}
function cnWire() {
  if (cnOn) return; cnOn = true;
  window.addEventListener('pointermove', cnMove, { passive: false });
  window.addEventListener('pointerup', cnEnd);
  window.addEventListener('pointercancel', () => cnEnd(null));
  // Capture, like the date drag: Esc cancels before the page's Esc closes the drawer.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && cn) { e.preventDefault(); e.stopImmediatePropagation(); cnEnd(null) } }, { capture: true });
}
/** Starts a connect drag from handle h (a .tcn, data-cn its bar's or external's id); took swallows the click after it. */
export function cnStart(e: RPointerEvent, h: HTMLElement, took: () => void) {
  const tlp = h.closest<HTMLElement>('.tlp'), n = store.get().plan.C.map[h.dataset.cn!];
  if (!tlp || !n) return;
  e.preventDefault(); e.stopPropagation();
  const r = tlp.getBoundingClientRect(), b = h.getBoundingClientRect(), svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  svg.setAttribute('class', 'tlk'); svg.setAttribute('width', String(tlp.clientWidth)); svg.setAttribute('height', String(tlp.clientHeight)); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('class', 'tlkp tlcn'); svg.appendChild(path);
  cnWire();
  cn = { from: n.id, ext: n.type === 'ext', tlp, sx: b.left + b.width / 2 - r.left, sy: b.top + b.height / 2 - r.top, svg, path, to: null, at: 's', on: false, took };
}
