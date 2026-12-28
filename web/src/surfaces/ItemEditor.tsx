// An item's editor in the drawer (every kind). Ported from editor.js (renderDrawer, depBlock, depCard, pickList),
// the item handlers in handlers.js and actions.js (moveRow, gateRow, underRow).
import { useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { checkTxt, clampLag, days, fd, dn, KIND, LBL, lagTxt, link, live, okSp, okUrl, stampStatus, tkKey, tkUrl, TYPES, unspace, XS } from '../model/core';
import { itemDateWhy } from '../model/taskDates';
import { today } from '../../../shared/dates';
import { linksText } from '../model/textLinks';
import { ownerOf } from '../../../shared/ownerout';
import { MAX_SP } from '../../../shared/plan';
import { downOf, featsOf, held, heldBy, heldUp, inTop, linkBase, linkState, planTeams, prioPut, prioWhy, rkTxt, ROOT, stateSay, tasksUnder, taskState } from '../model/compute';
import { markAt, markRows, placeMark } from '../model/items';
import type { Computed, Item, Link, Plan } from '../model/types';
import { api } from '../state/api';
import { useCanEdit, useStore } from '../state/hooks';
import { del, edLk, move, moveGate, moveSteps, moveTo, placeItem, prioMove, gateTxt, allowTxt } from '../state/items';
import { openItemPage } from '../state/itemRoute';
import { K, LS } from '../state/prefs';
import { beginEdit, dtFmt, mutate, soft, store, toast } from '../state/store';
import { calNames, psNames, psOpts } from '../state/planCal';
import { addItem } from '../state/actions';
import { CheckRow, Count, IconButton, PanelHeader } from '../ui/controls';
import { NumberField, Select, SwatchPicker, type Opt } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { ItemLink } from './itemLink';
import { CommitInput, EditOnly, act, Arm, DateIn, DateSay, FeatDot, heldTxt, ItemChip, J, lateTxt, nameOf, RowOwner } from './edparts';
import { featDone, featLate, featRisk, KindGlyph } from './rowbits';
import { palNow } from '../styles/palette';
import { afterPress, bkMove } from './bkMove';
import { closeEditor, openCal } from './Editor';
import { Tip } from '../ui/Tip';
import { useDecOn } from '../state/decisions';
import { ItemDecisions } from './decparts';
import { useRaidOn } from '../state/raid';
import { ItemRaid } from './raidparts';
import { fieldsSay, ItemFields } from './CustomFields';
import { LinkTextArea } from './LinkText';
import { ItemComments } from './ItemComments';
import { XrefFacts, XrefPicker } from './Xref';
import { LabelsField } from './Labels';
import { statuses, stOf } from '../model/statuses';
import { useCommentCount } from '../state/comments';
import { ItemFiles } from './ItemFiles';
import { ItemMrs, useMrPlan } from './ItemMrs';
import { REPEATS, repeatTxt } from '../model/repeat';
import { Checklist } from './Checklist';
import { DatesBox } from './DatesBox';
import { openItem } from './QuickEdit';
import { hrs, leftOf, MAX_HRS, parseHrs, sumTxt, TIME_KEYS, TIME_LBL, timeSum, type TimeKey } from '../model/time';
import { ownerChoices, readOwner, sameText, type OutPerson } from '../model/ownerout';

// ------------------------------------------------------------------ sections (decision 40)
let edSec: Record<string, boolean> | null = null;
const edSecs = () => { if (!edSec) { try { edSec = JSON.parse(LS.get(K.edsec) || '{}') as Record<string, boolean> || {} } catch { edSec = {} } } return edSec };
const edOpen = (k: string) => k === 'more' ? LS.get(K.edmore) === '1' : !!edSecs()[k];
/** A collapsed section, open or closed per viewer; its summary names what is set inside. first: open until the viewer
 * has opened or closed it (a starter plan's Notes, where its lessons are, #836). */
function EdBox({ k, title, say, n, unit, first, children }: { k: string; title: string; say?: string | false | 0; n?: number; unit?: string; first?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(() => first && !Object.hasOwn(edSecs(), k) ? true : edOpen(k));
  const toggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const o = e.currentTarget.open; if (o === open) return; setOpen(o);
    if (k === 'more') LS.set(K.edmore, o ? '1' : '0'); else { edSecs()[k] = o; LS.set(K.edsec, JSON.stringify(edSec)) }
  };
  return <details className="more" data-sec={k} id={k === 'more' ? 'ed-more' : undefined} open={open} onToggle={toggle}>
    <summary><Ico n="chev-right" c="cv" /><span className="edl">{title}</span>{n ? <Count n={n} label={`${n} ${unit}${n === 1 ? '' : 's'}`} /> : null}{say ? <>{' '}<span className="muted">{'· ' + say}</span></> : null}</summary>{children}
  </details>;
}

/** One recorded change. */
export interface Change { user?: string; ts: number; field: string; old?: string; new?: string }
/** The changes recorded for an item, newest first (the server keeps to the newest 100). */
export const loadChanges = (plan: string, id: string) => api<Change[]>('GET', `/api/plans/${encodeURIComponent(plan)}/changes?item=${encodeURIComponent(id)}&limit=100`);
export function ChangeRow({ c }: { c: Change }) {
  const { S, C } = useStore(s => s.plan), say = (t?: string) => linksText(t ?? '', S, C) || 'empty';
  return <div className="hc"><div className="hcm"><b>{c.user || ''}</b>{' '}<span className="muted">{dtFmt(c.ts)}</span></div>
    <div>{(c.old || c.new) && !['Created', 'Deleted', 'Plan created'].includes(c.field) ? <>{c.field + ' '}<span className="hold">{say(c.old)}</span>{' '}<Ico n="chev-right" c="harr" />{' '}<span className="hnew">{say(c.new)}</span></> : c.field}</div></div>;
}
/** A GitLab issue's merge requests (#542), open until folded: they load with the item, so the heading can count them. */
function Mrs({ itemKey }: { itemKey: string }) {
  const pid = useMrPlan(itemKey), [n, setN] = useState(0), key = itemKey.trim();
  return pid ? <EdBox k="mrs" title="Merge requests" n={n} unit="merge request" first><ItemMrs key={pid + ':' + key} pid={pid} k={key} onCount={setN} /></EdBox> : null;
}
/** Item change history (history.js): loads when opened. */
function ItemHistory({ id }: { id: string }) {
  const cur = useStore(s => s.cur), [body, setBody] = useState<ReactNode>(<p className="muted">Loading…</p>), seq = useRef(0);
  const toggle = async (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (!e.currentTarget.open || !cur) return;
    // Only the newest load lands, and only while the same plan is open.
    const n = ++seq.current, live = () => n === seq.current && store.get().cur?.id === cur.id;
    try {
      const cs = await loadChanges(cur.id, id);
      if (!live()) return;
      // A read-only snapshot, replaced whole on each load.
      // eslint-disable-next-line @eslint-react/no-array-index-key
      setBody(cs.length ? cs.map((c, i) => <ChangeRow key={i} c={c} />) : <p className="muted">No changes recorded yet.</p>);
    } catch (err) { if (live()) setBody(<p className="muted">{(err as Error).message}</p>) }
  };
  return <details className="more" data-ih={id} onToggle={toggle}><summary><Ico n="chev-right" c="cv" />Change history</summary><div className="ihl">{body}</div></details>;
}

// ------------------------------------------------------------------ fields
export const itm = (S: Plan, id: string) => S.items.find(i => i.id === id);
/** Writes a task's story points (#157) from typed text; blank unsets them. false when the text isn't 0 to MAX_SP in halves. */
export function setSp(id: string, text: string) {
  const t = text.trim(), n = Number(t);
  if (t && !okSp(n)) { toast(`Story points are a number from 0 to ${MAX_SP}, in halves (such as 0.5 or 3), or blank for none.`); return false }
  if ((t ? n : undefined) === itm(store.get().plan.S, id)?.sp) return true;
  mutate(S => { const it = itm(S, id)!; if (t) it.sp = n; else delete it.sp });
  return true;
}
export function SpField({ it, id }: { it: Item; id: string }) {
  return <label className="field">Story points<NumberField id={id} data-f="sp" min={0} max={MAX_SP} step={0.5} value={it.sp === undefined ? '' : String(it.sp)} placeholder="Not estimated" onCommit={v => setSp(it.id, v)} /></label>;
}
/** Writes one of a task's hours (#401) from typed text; blank unsets it. false when the text isn't hours in range. */
export function setHrs(id: string, k: TimeKey, text: string) {
  const n = parseHrs(text);
  if (n === null) { toast(`${TIME_LBL[k]} is a number of hours from 0 to ${MAX_HRS}, or blank for none.`); return false }
  if ((n === '' ? undefined : n) === itm(store.get().plan.S, id)?.[k]) return true;
  mutate(S => { const it = itm(S, id)!; if (n === '') delete it[k]; else it[k] = n });
  return true;
}
export function TimeFields({ it }: { it: Item }) {
  const l = leftOf(it);
  return <div className="two">{TIME_KEYS.map(k => <label key={k} className="field">{TIME_LBL[k] + ' (h)'}<NumberField id={'f-' + k} data-f={k} min={0} max={MAX_HRS} step={0.5}
    value={it[k] === undefined ? '' : String(it[k])} placeholder={k === 'left' && l !== undefined ? String(l) : 'None'} onCommit={v => setHrs(it.id, k, v)} /></label>)}</div>;
}
type Str<T> = { [K in keyof T]-?: T[K] extends string ? K : never }[keyof T];
/** A text field typed straight into the item: one Undo step per visit (beginEdit + soft). */
export function F({ it, f, id, ...rest }: { it: Item; f: Exclude<Str<Item>, 'type' | 'id'>; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <input id={id} data-f={f} value={it[f]} onFocus={beginEdit} onChange={e => { const v = unspace(e.target.value); soft(S => { const o = itm(S, it.id); if (o) o[f] = v }) }} {...rest} />;
}
/** The Team field: text, offering the teams other items name; spaces around it go once the field is left (#833). */
function TeamF({ it, placeholder }: { it: Item; placeholder: string }) {
  const teams = planTeams(useStore(s => s.plan.S).items.filter(n => n.id !== it.id));
  const trim = () => { const t = it.team.trim(); if (t !== it.team) soft(S => { const o = itm(S, it.id); if (o) o.team = t }) };
  return <label className="field">Team<F it={it} f="team" id="f-team" placeholder={placeholder} list={teams.length ? 'f-team-list' : undefined} autoComplete="off" onBlur={trim} />
    {teams.length ? <datalist id="f-team-list">{teams.map(t => <option key={t.key} value={t.name} />)}</datalist> : null}</label>;
}
/** Sets an item's owner by name, with the person's id when the name is one of `ps` (the people the user may see);
 * `was` is the one linked before the typing, who keeps the link when several share the name. */
export function putOwner(o: Item, v: string, ps: readonly OutPerson[] | undefined, was = o.ownerId) {
  const r = readOwner(v, ps ?? [], was);
  o.owner = r.owner;
  if (r.id !== undefined) o.ownerId = r.id; else delete o.ownerId;
}
/** The people an owner box offers (#200), those from People & teams the user may see, when the owner-out flags are on:
 * `list` for the box's `list` attribute (none without people) and the datalist to render beside it. */
export function usePeopleList(id: string) {
  const ps = useStore(s => s.ownerOut?.people), list = ps?.length ? id + '-people' : undefined;
  return { ps, list, el: list ? <datalist id={list}>{ownerChoices(ps!).map(({ p, v }) => <option key={p.id} value={v}>{p.login}</option>)}</datalist> : null };
}
/** The owner field (#200): text, with the people from People & teams to pick from when the owner-out flags are on.
 * Typing or picking a person's name links the item to them (ownerId); other text unlinks it. The box keeps the text as
 * typed while you are in it, the plan the name it means. */
export function OwnerF({ it, id, ...rest }: { it: Item; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const { ps, list, el } = usePeopleList(id), [typed, setTyped] = useState<string | null>(null), was = useRef<number>(undefined);
  const shown = typed !== null && sameText(typed, it.owner) ? typed : it.owner;
  const onChange = (v: string) => { setTyped(v); soft(S => { const o = itm(S, it.id); if (o) putOwner(o, v, ps, was.current) }) };
  return <>
    <input id={id} data-f="owner" value={shown} list={list} autoComplete="off" onFocus={() => { was.current = it.ownerId; beginEdit() }} onBlur={() => setTyped(null)} onChange={e => onChange(e.target.value)} {...rest} />
    {el}
  </>;
}
/** The PI or sprint field (#336): a pick from the plan team's Calendar when there is one, else free text. onPick: what a
 * pick, or text once it's typed, does instead of setting the field (the Backlog's panel moves the row, #743). */
export function PsF({ it, f, id, onPick }: { it: Item; f: 'pi' | 'sprint'; id: string; onPick?: (v: string) => void }) {
  const cal = calNames.use(), names = psNames(cal, f), v = it[f] || '', l = f === 'pi' ? 'PI' : 'Sprint';
  const set = (S: Plan, x: string) => { const o = itm(S, it.id); if (!o) return; if (x) o[f] = x.slice(0, 120); else delete o[f] };
  return <label className="field">{l}{names
    ? <Select id={id} data-f={f} value={v} onChange={x => { if (onPick) onPick(x); else mutate(S => set(S, x)) }} options={psOpts(names, v, cal?.titles)} />
    : onPick ? <CommitInput id={id} data-f={f} value={v} maxLength={120} placeholder="e.g. Sprint 4" onCommit={x => onPick(x.trim())} />
    : <input id={id} data-f={f} value={v} maxLength={120} placeholder={f === 'pi' ? 'e.g. PI 26.1' : 'e.g. Sprint 4'} onFocus={beginEdit} onChange={e => { const x = e.target.value; soft(S => set(S, x)) }} />}</label>;
}
const psRow = (it: Item) => <div className="two"><PsF it={it} f="pi" id="f-pi" /><PsF it={it} f="sprint" id="f-sprint" /></div>;
const psSay = (it: Item) => [it.pi, it.sprint].filter(Boolean).join(' ');

// ------------------------------------------------------------------ links
function sayLink(C: Computed, n: Item, l: Link) {
  const me = C.lbl[n.id], it = C.lbl[l.id], lg = l.lag ? `, ${l.lag > 0 ? 'plus' : 'minus'} ${Math.abs(l.lag)} ${Math.abs(l.lag) === 1 ? 'step' : 'steps'}` : '', pv = C.isX(l.id) ? 'is delivered' : l.type[0] === 'S' ? 'has started' : 'finishes';
  if (n.type === 'ms') return `${me} is reached only after ${it} ${pv}${lg}.`;
  if (n.type === 'ext') return `${me} can be delivered only after ${it} ${pv}${lg}.`;
  const v = l.type[1] === 'S' ? 'starts' + (l.type[0] === 'S' && !C.isX(l.id) ? ' once' : ' after') : 'can finish only ' + (l.type[0] === 'S' && !C.isX(l.id) ? 'once' : 'after');
  return `${n.type === 'feat' ? 'Every task in ' + me : me} ${v} ${it} ${pv}${lg}.`;
}
const linkOf = (S: Plan, n: string, d: string) => itm(S, n)?.deps.find(x => x.id === d);
/** A link as one row (its item, type tag, state, edit and remove); type, lag, status and note open under it on Edit. */
function DepCard({ C, n, l, bump }: { C: Computed; n: Item; l: Link; bump: () => void }) {
  const s = linkState(C, l), bk = l.st === 'blocked', id = l.id, on = edLk.has(n.id + '>' + id), name = C.lbl[id];
  // The selects offer only LinkType and Link['st'] values.
  const setL = (f: 'type' | 'st' | 'lag', v: string) => mutate(S => { const x = linkOf(S, n.id, id); if (!x) return; if (f === 'lag') x.lag = clampLag(v); else if (f === 'type') x.type = v as Link['type']; else x.st = v === 'blocked' ? 'blocked' : 'auto' });
  return <div className={`dep ${l.type}${bk ? ' bk' : ''}`} id={'dep-' + id}>
    <div className="dtop"><KindGlyph C={C} n={C.map[id]!} /><ItemLink className="lnk" d={id}>{nameOf(C, id)}</ItemLink><i className={`tp ${l.type}${bk ? ' bk' : ''}`}>{l.type + lagTxt(l)}</i><span className={'dst ' + s.toLowerCase()}>{s}</span><RowOwner it={C.map[id]!} />
      <Tip tip="Type, lag, status and note"><button className="btn icon sm dlk" id={'dlo-' + id} data-lko={id} aria-expanded={on} aria-controls={'dlk-' + id} aria-label={`Edit the link to ${name}`} onClick={e => { const k = n.id + '>' + id; if (!edLk.delete(k)) edLk.add(k); e.currentTarget.focus(); bump() }}><Ico n="chev-down" c="cv" /></button></Tip>
      <IconButton icon="x" className="sm danger" data-rmdep={id} label={`Remove link to ${name}`} tip="Remove link" onClick={() => mutate(S => { const o = itm(S, n.id); if (o) o.deps = o.deps.filter(x => x.id !== id) })} /></div>
    {!on && l.note ? <p className="dnote">{l.note}</p> : null}
    <div className="dbody" id={'dlk-' + id} hidden={!on}>
      <div className="drow"><label>Type<Select id={'lt-' + id} data-lk={id} data-lf="type" value={l.type} onChange={v => setL('type', v)} options={Object.entries(TYPES).map(([k, v]) => ({ v: k, l: `${k}: ${v}` }))} /></label>
        <label>Lag<NumberField id={'lg-' + id} data-lk={id} data-lf="lag" min={-9} max={9} value={String(l.lag)} onCommit={v => setL('lag', v)} /></label>
        <label>Link status<Select id={'ls-' + id} data-lk={id} data-lf="st" value={bk ? 'blocked' : 'auto'} onChange={v => setL('st', v)} options={[{ v: 'auto', l: 'Automatic' }, { v: 'blocked', l: 'Blocked' }]} /></label></div>
      <p className="dsay">{sayLink(C, n, l)}</p>
      <label className="field">Note<input id={'ln-' + id} data-lk={id} data-lf="note" value={l.note} placeholder={bk ? 'What is blocking this handoff?' : 'Handoff details, ticket link'} onFocus={beginEdit} onChange={e => { const v = e.target.value; soft(S => { const x = linkOf(S, n.id, id); if (x) x.note = v }) }} /></label>
      {l.nudge ? <p className="hint">{'Line moved by hand · '}<button className="lnk inl" data-unnudge={id} aria-label={`Reset the line position of the link to ${name}`} onClick={() => mutate(S => { const x = linkOf(S, n.id, id); if (x) delete x.nudge })}>Reset</button></p> : null}
    </div>
  </div>;
}
function PickList({ C, it, q }: { C: Computed; it: Item; q: string }) {
  const base = linkBase(C, it), bs = new Set(base), down = downOf(C, base), ql = q.trim().toLowerCase();
  const list = [...C.mss, ...C.exts, ...C.order].filter(t => t.id !== it.id && !bs.has(t.id) && (!ql || (C.lbl[t.id] + ' ' + C.code[t.id] + ' ' + t.name).toLowerCase().includes(ql)));
  if (!list.length) return <p className="empty">Nothing matches.</p>;
  return <>{list.map(t => {
    const loop = down.has(t.id);
    return <CheckRow key={t.id} cls={`pk${loop ? ' off' : ''}`} data-dep={t.id} checked={it.deps.some(l => l.id === t.id)} disabled={loop}
      onChange={on => { mutate(S => { const o = itm(S, it.id)!; o.deps = on ? [...o.deps, link(t.id)] : o.deps.filter(x => x.id !== t.id) }) }}
      inner={<><span className="cd">{C.lbl[t.id]}</span><span className="nm">{t.name}</span>{loop ? <em>would create a loop</em> : null}</>} />;
  })}</>;
}
/** The item whose Add link picker is open (editor.js edPick). */
let edPick: string | null = null;
/** Links in, as rows, then Add link (the search picker, which also unticks links), then links out. */
export function DepBlock({ C, it, H = 'h3' }: { C: Computed; it: Item; H?: 'h3' | 'h4' }) {
  const [, bump] = useReducer((n: number) => n + 1, 0), [q, setQ] = useState(''), pickRef = useRef<HTMLButtonElement>(null), qRef = useRef<HTMLInputElement>(null), focusQ = useRef<boolean | null>(null);
  const ls = C.own(it), inh = it.type === 'task' ? C.links(it).filter(l => !it.deps.includes(l)) : [], out = C.succL[it.id] || [], on = edPick === it.id;
  useLayoutEffect(() => { if (focusQ.current === null) return; (focusQ.current ? qRef.current : pickRef.current)?.focus(); focusQ.current = null });
  const toggle = () => { edPick = on ? null : it.id; setQ(''); focusQ.current = !on; bump() };
  // Esc closes the search and goes back to its button; the next one closes the editor (#677).
  const esc = (e: React.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); toggle() } };
  return <>
    <H>{DEP_TITLE[it.type] + ' '}<span>{ls.length}</span></H>{it.type === 'feat' && ls.length ? <p className="hint">Every task in it waits on these.</p> : null}
    <div className="ilist">{ls.map(l => <DepCard key={l.id} C={C} n={it} l={l} bump={bump} />)}{!ls.length && !inh.length ? <p className="muted">None yet.</p> : null}</div>
    {inh.length ? <><p className="hint">{`Set on feature ${C.lbl[it.parent!]}. Change them there:`}</p><div className="ilist">{inh.map(l => <ItemChip key={l.id} C={C} d={l.id} all l={l} />)}</div></> : null}
    <div className="btns"><button className="btn sm" id="f-pick" data-act="pick" ref={pickRef} aria-expanded={on} aria-controls={on ? 'pickw' : undefined} onClick={toggle}><Ico n={on ? 'chev-up' : 'plus'} />{on ? 'Close link search' : 'Add link'}</button></div>
    {on ? <div id="pickw" className="pickw" onKeyDown={esc}><span className="srch"><Ico n="search" /><input id="f-q" ref={qRef} type="search" aria-label="Find a task, milestone or external item to link" placeholder="Search tasks, milestones and external items" value={q} autoComplete="off" aria-controls="pick" onChange={e => setQ(e.target.value)} /></span><div id="pick" className="pick" role="group" aria-label="Matching items"><PickList C={C} it={it} q={q} /></div><p className="hint">Check an item to link it; uncheck it to remove the link. New links start as finish to start.</p></div> : null}
    {it.type === 'feat' ? null : <><H>{'Waiting on this '}<span>{out.length}</span></H><div className="ilist">{out.length ? out.map(({ n, l }) => <ItemChip key={n.id} C={C} d={n.id} all l={l} />) : <p className="muted">Nothing waits on this yet.</p>}</div></>}
  </>;
}

// ------------------------------------------------------------------ step and gate rows (actions.js)
/** A typed whole number, or null for text that isn't one. */
const typedStep = (v: string) => { const t = v.trim(); return /^\d+$/.test(t) ? +t : null };
/** Commits a typed step or gate through moveSteps(), then shows where the item now is (#596): a blank, a step it
 * snapped back to or one it already had leaves the field showing its real step, not what was typed. */
const commitStep = (id: string, was: number) => (v: string, el: HTMLInputElement) => {
  const n = typedStep(v); if (n !== null && n !== was) moveSteps([id], n);
  el.value = String(store.get().plan.C.step[id] ?? was);
};
// One step control (#506): a typed step goes through moveSteps(), which snaps one set too early and says why.
export function MoveRow({ C, it }: { C: Computed; it: Item }) {
  const s = C.step[it.id]!, mn = C.minOf(it.id), pin = !!it.earliest && it.earliest > mn;
  return <>
    <div className="two"><label className="field">Step<NumberField id="f-step" data-f="step" min={1} downOff={s <= mn} max={C.N + 1} value={String(s)} aria-describedby="f-steph" onCommit={commitStep(it.id, s)} /></label>
      <div className="btns stpst"><span className="muted" id="f-stepst">{pin ? `Pinned · its links allow step ${mn}` : `Auto (step ${s})`}</span>{pin ? <button className="btn sm" data-act="unpin" onClick={() => moveTo(it.id, mn)}><Ico n="reset" />Unpin</button> : null}</div></div>
    <p className="hint" id="f-steph">{!pin && s <= mn && mn > 1 ? `This is the earliest step its links allow (step ${mn}).` : 'You can also drag its bar on the map.'}</p>
  </>;
}
export function GateRow({ C, it }: { C: Computed; it: Item }) {
  const g = C.step[it.id]!, mn = C.minOf(it.id), p = it.gate;
  return <>
    <div className="two"><label className="field">Gate after step<NumberField id="f-step" data-f="gate" min={0} downOff={g <= mn} max={C.N} value={String(g)} aria-describedby="f-steph" onCommit={commitStep(it.id, g)} /></label>
      <div className="btns stpst"><span className="muted" id="f-stepst">{p ? `Pinned · ${mn > 0 ? `its links allow ${gateTxt(mn)}` : 'auto would sit at the start'}` : `Auto (${gateTxt(g)})`}</span>{p ? <button className="btn sm" data-act="unpin" onClick={() => moveGate(it.id, mn)}><Ico n="reset" />Reset to auto</button> : null}</div></div>
    <p className="hint" id="f-steph">{p ? (p >= mn ? `Pinned to ${gateTxt(p)}. ${allowTxt(mn)}.` : `Pinned to ${gateTxt(p)}, but its links push it to ${gateTxt(mn)}.`) : `At ${gateTxt(g)}, the earliest its links allow. Drag its marker on the map to pin it.`}</p>
  </>;
}
/** "Show under" for milestones and externals: their top section, between objectives, or any objective or feature; and
 * "Position" among that group's rows (#175). It only moves the row. */
export function UnderRow({ C, it }: { C: Computed; it: Item }) {
  const o = (n: Item, pad: string) => ({ v: n.id, l: `${pad}${C.lbl[n.id]} ${n.name}` }), { g, k } = markAt(C, it.id), R = markRows(C, it.id, g);
  // A new group keeps its order in S.items for the top section (as before #175) and puts it last anywhere else.
  const set = (v: string) => mutate((S, C) => { const g = v === '' ? null : v; placeMark(S, C, it.id, g, g === null ? S.items.filter(n => n.type === it.type && inTop(n) && S.items.indexOf(n) < S.items.indexOf(itm(S, it.id)!)).length : markRows(C, it.id, g).length) });
  const pos = [{ v: '0', l: 'First' }, ...R.slice(0, -1).map((n, i) => ({ v: String(i + 1), l: `After ${C.lbl[n.id]} ${n.name}` })), ...R.length ? [{ v: String(R.length), l: 'Last' }] : []];
  return <><div className="two"><label className="field">Show under<Select id="f-parent" data-f="parent" value={g ?? ''} onChange={set} options={[{ v: '', l: `${it.type === 'ms' ? 'Milestones' : 'External dependencies'} section (top)` }, { v: ROOT, l: 'Between objectives' }, ...(C.kids.root || []).filter(n => n.type === 'obj').flatMap(ob => [o(ob, ''), ...featsOf(C, ob).map(f => o(f, '\u00a0\u00a0\u00a0'))])]} /></label>
    {R.length ? <label className="field">Position<Select id="f-pos" value={String(k)} onChange={v => mutate((S, C) => placeMark(S, C, it.id, g, +v))} options={pos} /></label> : null}</div>
    <p className="hint">This only changes where its row appears. It doesn't add links.</p></>;
}

// ------------------------------------------------------------------ ticket link
const urlBad = (it: Item) => { const v = String(it.url || '').trim(); return !!v && !okUrl(v) };
function TkSay({ S, it }: { S: Plan; it: Item }) {
  const u = tkUrl(S, it), k = tkKey(it);
  return urlBad(it) ? <span className="ferr">Only http:// and https:// links work.</span> : u ? <a className="tkl" href={u} target="_blank" rel="noopener noreferrer">{`Open ${k || 'ticket'} in a new tab`}</a>
    : k ? <>{'Set a ticket link address in '}<button className="lnk inl" data-cal="0" onClick={() => openCal(null)}>plan settings</button>{', or a custom ticket link here, to open this ticket from the plan.'}</> : <>{'Leave it blank to use the plan\'s ticket link address.'}</>;
}

// ------------------------------------------------------------------ item editor
export function setStatus(id: string, v: string) { mutate(S => stampStatus(itm(S, id)!, v, statuses(S))) }
export const relName = (S: Plan, id: string) => S.releases.find(r => r.id === id)?.name;
export const relOpts = (S: Plan): Opt[] => S.releases.map(r => ({ v: r.id, l: r.name || 'Untitled release' }));

/** The release of an objective, milestone or external (#565): its own only; the work under or before it keeps its own. */
export function RelF({ S, it }: { S: Plan; it: Item }) {
  return <label className="field">Release<Select id="f-rel" data-f="rel" value={it.rel} onChange={v => mutate(S => { itm(S, it.id)!.rel = v })} options={[{ v: '', l: 'No release' }, ...relOpts(S)]} /></label>;
}

/** What every kind's body is drawn from: the item and the fields its editor shares across kinds. */
type Parts = {
  S: Plan; C: Computed; it: Item; id: string; owner: ReactNode; key: ReactNode; kk: string; crit: ReactNode[];
  /** Docked beside the Backlog (#743): what grooming changes most comes first, unfolded. */
  dock: boolean;
  /** The custom ticket link with its hint; null for a kind without a ticket. */
  url: ReactNode;
  status: (label: string, opts: [string, string][], val?: string) => ReactNode; due: (label: string) => ReactNode; date: (f: 'startBy' | 'doneOn', label: string) => ReactNode;
};
/** The fields every kind shares, for the panel and the item's page (#754). */
export function partsOf(S: Plan, C: Computed, it: Item, dock = false): Parts {
  const id = it.id, ext = it.type === 'ext';
  const ownerL = <label className="field">{ext ? 'Contact' : 'Owner'}{ext ? <F it={it} f="owner" id="f-owner" placeholder="Who to ask on their side" /> : <OwnerF it={it} id="f-owner" placeholder="Unassigned" />}</label>;
  return {
    S, C, it, id, dock, owner: dock ? <div className="ownr">{ownerL}<AssignMe it={it} /></div> : ownerL,
    key: <label className="field">Ticket key<F it={it} f="key" id="f-key" placeholder="e.g. UDM-1031" /></label>, kk: String(it.key || '').trim(),
    url: it.type === 'ms' ? null : <><label className="field">Custom ticket link<input id="f-url" data-f="url" type="url" value={it.url} aria-invalid={urlBad(it) ? true : undefined} placeholder="Optional full https:// link" autoComplete="off" onFocus={beginEdit} onChange={e => { const v = e.target.value; soft(S => { itm(S, id)!.url = v }) }} /></label><p className="hint" id="f-tkl"><TkSay S={S} it={it} /></p></>,
    status: (label, opts, val = it.status) => <label className="field">{label}<Select id="f-status" data-f="status" value={val} onChange={v => setStatus(id, v)} options={opts.map(([v, l]) => ({ v, l }))} /></label>,
    due: label => <DateIn label={label} id="f-due" data-f="due" value={it.due} set={(S, v) => { itm(S, id)!.due = v }} check={v => itemDateWhy(it, 'due', v, today())} />,
    date: (f, label) => <DateIn label={label} id={'f-' + f} data-f={f} value={it[f]} set={(S, v) => { itm(S, id)![f] = v }} check={v => itemDateWhy(it, f, v, today())} />,
    crit: C.crit.has(id) ? [<br />, 'On the critical path.'] : [],
  };
}
/** The statuses an item can be set to and the one it has; none for a kind whose status is worked out. */
export function statusOpts(S: Plan, it: Item): { opts: [string, string][]; val: string } {
  return it.type === 'task' ? { opts: statuses(S).map(s => [s.id, s.name]), val: stOf(statuses(S), it).id }
    : it.type === 'ms' ? { opts: [['todo', 'When links are met'], ['done', 'Mark as reached']], val: it.status === 'done' ? 'done' : 'todo' }
    : { opts: it.type === 'ext' && !it.xref ? XS : [], val: it.status };
}
const statusF = (p: Parts) => { const { opts, val } = statusOpts(p.S, p.it); return p.status(p.it.type === 'ms' ? 'Reached' : 'Status', opts, val) };

// Each kind's own fields and its status line (.info), by name, so the panel and the page place the same controls.
export function taskFields(p: Parts) {
  const { S, C, it, id, crit } = p;
    const s = C.step[id], ef = taskState(C, it), said = stateSay(C, it), xb = it.blocker.trim(), ls = C.links(it), lt = (l: Link) => C.lbl[l.id] + ' ' + (C.isX(l.id) ? 'is delivered' : l.type[0] === 'S' ? 'starts' : 'finishes');
    const sw = ls.filter(l => l.type[1] === 'S' && !C.sat(l)), fw = ls.filter(l => l.type[1] === 'F' && !C.sat(l)), bl = ls.filter(l => l.st === 'blocked');
    const frn = relName(S, C.map[it.parent!]?.rel || ''), w = C.warn[id] || [], rk = C.rank[id];
  return {
    st: statusF(p),
    feat: <label className="field">Feature<Select id="f-parent" data-f="parent" value={it.parent || ''} onChange={p => mutate((S, C) => { placeItem(S, C, id, p, null); C.map[p]!.collapsed = false })} options={S.items.filter(f => f.type === 'feat' && C.lbl[f.id]).map(f => ({ v: f.id, l: `${C.lbl[f.id]} ${f.name}` }))} /></label>,
    rel: <label className="field">Release<Select id="f-rel" data-f="rel" value={it.rel} onChange={v => mutate(S => { itm(S, id)!.rel = v })} options={[{ v: '', l: `Same as feature (${frn || 'none'})` }, { v: '-', l: 'No release' }, ...relOpts(S)]} /></label>,
    prio: <label className="field">Priority<NumberField id="f-prio" min={1} check={prioWhy} value={rk ? String(rk) : ''} placeholder="Not prioritized" aria-describedby="f-prioh"
        onCommit={val => { const t = val.trim(), n = +t, r = C.rank[id] || null; if (t ? n === r : !r) return; mutate((S, C) => prioPut(S, C, id, t ? n - 1 : null)) }} /></label>,
    prioH: <p className="hint" id="f-prioh">{`${rk ? `${rk} of ${Object.keys(C.rank).length} prioritized. ` : ''}Priority 1 comes first; blank takes it off the list.`}</p>,
    sp: <SpField it={it} id="f-sp" />, blocker: <label className="field">External blocker<F it={it} f="blocker" id="f-blocker" placeholder="Outside this plan" /></label>,
    repeats: <label className="field">Repeats<Select id="f-repeat" data-f="repeat" value={it.repeat ?? ''} onChange={v => mutate(S => { const t = itm(S, id)!, r = REPEATS.find(x => x[0] === v)?.[0]; if (r) t.repeat = r; else delete t.repeat; delete t.repeatDay; delete t.repeatStartDay })} options={[{ v: '', l: "Doesn't repeat" }, ...REPEATS.map(([v, l]) => ({ v, l }))]} /></label>,
    repeatH: it.repeat ? <p className="hint">When it's marked done, a copy is added for the next one, its dates moved on.</p> : null,
    team: <TeamF it={it} placeholder="e.g. Data platform" />,
    timeH: <p className="hint">Hours. Remaining, left blank, is the estimate less what's logged; a done task has none left.</p>,
    info: <>
      <div className={'info ' + (heldUp(C, it) ? 'blocked' : ef)}>{J(<b>{`Step ${s} of ${C.N}`}</b>, '. ' + said, !xb || ef === 'done' ? '' : (ef === 'blocked' || said.endsWith('held up') ? ': ' : '. External blocker: ') + xb,
        bl.length ? [<br />, `Blocked link${bl.length > 1 ? 's' : ''}: ` + bl.map(l => C.lbl[l.id] + (l.note ? ` (${l.note})` : '')).join(', ')] : null,
        sw.length && it.status !== 'done' ? [<br />, "Can't start until: " + sw.map(lt).join(', ')] : null,
        fw.length && it.status !== 'done' ? [<br />, "Can't finish until: " + fw.map(lt).join(', ')] : null,
        ef === 'done' ? null : [heldTxt(C, heldBy(C, id)), lateTxt(C, id)], crit)}</div>
      {w.length ? <div className="info warn">{`Status breaks ${w.length === 1 ? 'a link' : w.length + ' links'}: ${w.map(l => `this is ${l.type[1] === 'S' ? 'started' : 'done'} but ${C.lbl[l.id]} has not ${l.type[0] === 'S' ? 'started' : 'finished'} (${l.type})`).join('; ')}.`}</div> : null}
    </>,
  };
}
export function msFields(p: Parts) {
  const { C, it, id, crit } = p, ls = C.links(it), dd = ls.filter(C.sat).length, ef = C.eff[id];
  return {
    st: statusF(p), target: <label className="field">Target<F it={it} f="target" id="f-target" placeholder="e.g. sprint 3" /></label>,
    info: <div className={'info' + (held(C, id) ? ' blocked' : '')}>{J(<b>{`Gate after step ${C.step[id]}`}</b>, '. ' + (ef === 'reached' ? (it.status === 'done' ? 'Marked as reached' : 'Reached: every link is satisfied') : ls.length ? `Not reached yet: ${dd} of ${ls.length} links satisfied` : 'Not reached yet. Link the work it needs, or mark it reached') + '.', ef === 'reached' ? null : [heldTxt(C, heldBy(C, id)), lateTxt(C, id)], crit)}</div>,
  };
}
export function extFields(p: Parts) {
  const { C, it, id, crit } = p, ef = C.eff[id]!, f = C.df[id] || {}, out = C.succ[id] || [];
  return {
    st: it.xref ? null : statusF(p), team: <TeamF it={it} placeholder="e.g. Platform team" />, ref: <label className="field">Their ticket or link<F it={it} f="ref" id="f-ref" placeholder="e.g. PLAT-412" /></label>,
    startBy: p.date('startBy', 'Target start'), doneOn: it.xref ? null : p.date('doneOn', 'Delivered on'),
    info: <div className={'info' + (ef === 'blocked' ? ' blocked' : '')}>{J(<b>{LBL[ef]}</b>, (it.due ? `. Expected ${fd(dn(it.due)!)}` : '') + '.', ef !== 'delivered' ? [<br />, `${out.length} ${out.length === 1 ? 'item waits' : 'items wait'} on this until it is delivered.`] : null,
        f.od ? [<br />, <b className="ltc">{`Overdue by ${days(f.od)}`}</b>, '.'] : null, f.rk && !f.their ? [<br />, <b className="ltc">At risk:</b>, ` ${rkTxt(C, f)}.`] : null,
        ef === 'delivered' ? null : [heldTxt(C, heldBy(C, id)), lateTxt(C, id)], crit)}</div>,
  };
}
export function featFields({ S, C, it, id }: Parts) {
  const ts = tasksUnder(C, it), ss = ts.map(t => C.step[t.id]!), over = ts.filter(t => t.rel).length;
  return {
    rel: <label className="field">Release<Select id="f-rel" data-f="rel" value={it.rel} onChange={v => mutate(S => { itm(S, id)!.rel = v })} options={[{ v: '', l: 'No release' }, ...relOpts(S)]} /></label>,
    over: over ? <p className="hint">{`${over} ${over === 1 ? 'task sets' : 'tasks set'} its own release.`}</p> : null,
    color: <div className="field">Color<SwatchPicker value={palNow(it.color)} onFocus={beginEdit} onPick={c => mutate(S => { itm(S, id)!.color = c })} onHex={c => soft(S => { itm(S, id)!.color = c })} /></div>,
    info: <div className="info">{J(<b>{`${ts.length} ${ts.length === 1 ? 'task' : 'tasks'}`}</b>, ts.length ? `, steps ${Math.min(...ss)} to ${Math.max(...ss)}, ${ts.filter(t => t.status === 'done').length} done` : '', (s => s ? [<br />, `Time: ${s}.`] : null)(sumTxt(timeSum(ts))))}</div>,
  };
}
export function objFields({ C, it }: Parts) {
  const fs = featsOf(C, it), fdn = fs.filter(f => featDone(C, f)).length, fl = fs.filter(f => featLate(C, f)).length, frk = fs.filter(f => featRisk(C, f)).length;
  return {
    info: <div className="info">{J(<b>{`${fdn} of ${fs.length} ${fs.length === 1 ? 'feature' : 'features'} done`}</b>, fl ? [<br />, <span className="ltc">{`${fl} ${fl === 1 ? 'feature has' : 'features have'} late work`}</span>] : null, frk ? [<br />, <span className="ltc">{`${frk} ${frk === 1 ? 'feature is' : 'features are'} at risk`}</span>] : null)}</div>,
  };
}
/** An objective's features, each with how many of its tasks are done. */
export function FeatureList({ C, it }: { C: Computed; it: Item }) {
  const fs = featsOf(C, it);
  return <div className="ilist">{fs.length ? fs.map(f => { const t = tasksUnder(C, f); return <ItemChip key={f.id} C={C} d={f.id} pre={<FeatDot C={C} f={f} />} meta={<span className="muted">{`${t.filter(x => x.status === 'done').length}/${t.length} tasks`}</span>} /> }) : <p className="muted">No features yet.</p>}</div>;
}
/** What a feature's tasks wait on outside it, and what outside it waits on them, each a feature, milestone or external. */
export function featFlow(C: Computed, it: Item) {
  const ts = tasksUnder(C, it), own = new Set(ts.map(t => t.id)), up = (d: string) => C.isP(d) ? d : C.map[d]!.parent!;
  return { waits: [...new Set(ts.flatMap(t => C.links(t).map(l => l.id)).filter(d => !own.has(d)).map(up))], feeds: [...new Set(ts.flatMap(t => C.succ[t.id] || []).filter(d => !own.has(d)).map(up))] };
}
export function FeatFlow({ C, it, H = 'h3' }: { C: Computed; it: Item; H?: 'h3' | 'h4' }) {
  const { waits, feeds } = featFlow(C, it);
  return <>
    <H>{'Its tasks wait on '}<span>{waits.length}</span></H><div className="ilist">{waits.length ? waits.map(d => <ItemChip key={d} C={C} d={d} />) : <p className="muted">No outside dependencies.</p>}</div>
    <H>{'Waiting on this '}<span>{feeds.length}</span></H><div className="ilist">{feeds.length ? feeds.map(d => <ItemChip key={d} C={C} d={d} />) : <p className="muted">Nothing outside this feature waits on it.</p>}</div></>;
}
/** What the editor calls the links into an item of each kind. */
export const DEP_TITLE: Record<Item['type'], string> = { task: 'Depends on', ms: 'Requires', ext: 'Needs from us first', feat: 'Feature depends on', obj: '' };

function taskParts(p: Parts): [ReactNode, ReactNode[]] {
  const { S, C, it, id, owner, key, kk, dock } = p, f = taskFields(p), side: ReactNode[] = [];
    const s = C.step[id], orn = it.rel && it.rel !== '-' ? relName(S, it.rel) : '', rk = C.rank[id];
    const body = <>
      {dock ? <>
        <div className="two">{f.st}<PsF it={it} f="sprint" id="f-sprint" onPick={v => afterPress(() => bkMove(id, v, null, false))} /></div>
        <div className="two">{f.sp}{f.prio}</div>{f.prioH}
        <div className="two">{f.feat}{f.rel}</div>
        <LabelsField S={S} it={it} />
        {owner}
      </> : <div className="two">{f.st}{owner}</div>}
      {f.info}
      <DatesBox C={C} it={it} />
      <DepBlock C={C} it={it} />
    </>;
    side.push(<EdBox key="det" k="det" title="Details" say={[kk, it.team && 'team ' + it.team, ...dock ? [it.pi] : [orn, it.rel === '-' && 'no release', rk && 'priority ' + rk, it.sp !== undefined && it.sp + ' SP', psSay(it)], it.repeat && 'repeats ' + repeatTxt(it.repeat), it.blocker.trim() && 'blocker'].filter(Boolean).join(', ')}>
      <div className="two">{key}{f.team}</div>
      {dock ? <div className="two">{f.blocker}{f.repeats}</div> : <>
        <div className="two">{f.feat}{f.rel}</div>
        <div className="two">{f.prio}{f.blocker}</div>
        {f.prioH}
        <div className="two">{f.sp}{f.repeats}</div></>}
      {f.repeatH}
      {dock ? <PsF it={it} f="pi" id="f-pi" /> : psRow(it)}
    </EdBox>);
    side.push(<EdBox key="step" k="step" title="Step" say={'step ' + s + (it.earliest && it.earliest > C.minOf(id) ? ', pinned' : '')}><MoveRow C={C} it={it} /></EdBox>);
    const lf = leftOf(it);
    side.push(<EdBox key="time" k="time" title="Time" say={[it.est !== undefined && hrs(it.est) + ' estimated', it.logged !== undefined && hrs(it.logged) + ' logged', lf !== undefined && hrs(lf) + ' remaining'].filter(Boolean).join(', ')}>
      <TimeFields it={it} />{f.timeH}</EdBox>);
  return [body, side];
}
function msParts(p: Parts): [ReactNode, ReactNode[]] {
  const { S, C, it, owner, due, key, kk } = p, f = msFields(p);
  return [<>
      <div className="two">{f.st}{owner}</div>
      {f.info}
      <div className="two">{f.target}{due('Due date')}</div><DateSay C={C} it={it} />
      {psRow(it)}
      <DepBlock C={C} it={it} />
    </>, [<EdBox key="det" k="det" title="Details" say={[kk, relName(S, it.rel)].filter(Boolean).join(', ')}><div className="two">{key}<RelF S={S} it={it} /></div></EdBox>,
      <EdBox key="step" k="step" title="Gate" say={it.gate ? 'pinned' : ''}><GateRow C={C} it={it} /></EdBox>]];
}
function extParts(p: Parts): [ReactNode, ReactNode[]] {
  const { S, C, it, owner, due } = p, f = extFields(p);
  return [<>
      {it.xref ? <XrefFacts it={it} /> : <div className="two">{f.st}{due('Expected date')}</div>}
      {f.info}
      <div className="two">{f.team}{owner}</div>
      <DepBlock C={C} it={it} />
    </>, [
    <EdBox key="det" k="det" title="Details" say={[it.ref, relName(S, it.rel), it.startBy && 'starts ' + fd(dn(it.startBy)!), it.doneOn && 'delivered ' + fd(dn(it.doneOn)!)].filter(Boolean).join(', ')}><div className="two">{f.ref}<RelF S={S} it={it} /></div>
      <div className="two">{f.startBy}{f.doneOn}</div></EdBox>,
    <EdBox key="xref" k="xref" title="Another plan" say={it.xref ? 'following an item' : ''}><XrefPicker it={it} /></EdBox>,
    <EdBox key="step" k="step" title="Gate" say={it.gate ? 'pinned' : ''}><GateRow C={C} it={it} /></EdBox>]];
}
function featParts(p: Parts): [ReactNode, ReactNode[]] {
  const { C, it, id, owner, key, kk } = p, f = featFields(p), { waits, feeds } = featFlow(C, it);
  return [<>
      <div className="two">{owner}{f.rel}</div>{f.over}
      {f.info}
      <DatesBox C={C} it={it} />
      <div className="btns"><button className="btn sm" data-act="add-task" onClick={() => addItem('task', id)}><Ico n="plus" />Add task</button></div>
      <DepBlock C={C} it={it} />
    </>, [
    <EdBox key="flow" k="flow" title="Waits on and waiting on this" say={`waits on ${waits.length}, ${feeds.length} waiting on this`}><FeatFlow C={C} it={it} /></EdBox>,
    <EdBox key="det" k="det" title="Details" say={[kk, psSay(it), it.color && 'Color set'].filter(Boolean).join(', ')}>{key}{psRow(it)}{f.color}</EdBox>]];
}
function objParts(p: Parts): [ReactNode, ReactNode[]] {
  const { S, C, it, id, owner, key, kk } = p;
  return [<>
      {owner}{objFields(p).info}
      <DatesBox C={C} it={it} />
      <h3>{'Features '}<span>{featsOf(C, it).length}</span></h3><FeatureList C={C} it={it} />
      <div className="btns"><button className="btn sm" data-act="add-feat" onClick={() => addItem('feat', id)}><Ico n="plus" />Add feature</button></div>
    </>, [<EdBox key="det" k="det" title="Details" say={[kk, relName(S, it.rel)].filter(Boolean).join(', ')}><div className="two">{key}<RelF S={S} it={it} /></div></EdBox>]];
}

/** An item's notes: markdown, and # links to other items. */
export function NotesF({ it }: { it: Item }) {
  return <LinkTextArea md id="f-notes" data-f="notes" aria-label="Notes" placeholder="Acceptance criteria, links, ticket numbers. Type # to link an item; **bold**, - lists and `code` work" value={it.notes} onFocus={beginEdit} onType={v => soft(S => { itm(S, it.id)!.notes = v })} />;
}
/** Behind a sign-in, gives the item to the person signed in; nothing once it is theirs. */
export function AssignMe({ it }: { it: Item }) {
  const me = useStore(s => s.who?.me), edit = useCanEdit();
  if (!me || !edit || it.type === 'ext' || ownerOf(it, [me])) return null;
  return <button type="button" className="btn sm quiet asg-me" data-act="assign-me" onClick={() => mutate(S => { const o = itm(S, it.id); if (o) putOwner(o, me.name, [me]) })}><Ico n="user" />Assign to me</button>;
}

export function ItemEditor({ S, C, it, dock = false }: { S: Plan; C: Computed; it: Item; dock?: boolean }) {
  const pr = useStore(s => s.v.view === 'map' && s.v.prioRows);
  const kind = KIND[it.type], pm = pr && it.type === 'task', ext = it.type === 'ext', id = it.id;
  const base = partsOf(S, C, it, dock), mo: string[] = [], more: ReactNode[] = [];
  if (base.url) { more.push(<Frag key="url">{base.url}</Frag>); if (okUrl(it.url) || String(it.url || '').trim()) mo.push('custom ticket link') }
  if (it.type === 'ms' || ext) { more.push(<UnderRow key="under" C={C} it={it} />); if (it.parent) mo.push('shown under ' + (C.lbl[it.parent] || '')); else if (it.after !== undefined) mo.push('shown between objectives') }
  const [body, side] = (it.type === 'task' ? taskParts : it.type === 'ms' ? msParts : ext ? extParts : it.type === 'feat' ? featParts : objParts)(base);
  const nt = linksText(String(it.notes || ''), S, C).trim(), decs = useDecOn() ? live(S.decisions).filter(d => d.items.includes(id)) : null;
  const raid = useRaidOn() ? live(S.raid).filter(r => r.items.includes(id)) : null, raidOpen = raid?.filter(r => r.status === 'open').length ?? 0;
  const up = (a: 'up' | 'down') => act(a, () => (pm ? prioMove : move)(id, a === 'up' ? -1 : 1));
  // A starter plan's lessons are its items' notes (#836): there Notes is the first section, and open, so a lesson shows
  // without scrolling for it.
  const notes = <EdBox k="notes" title="Notes" first={S.starter} say={nt && (nt.length > 40 ? nt.slice(0, 40).trimEnd() + '…' : nt)}><NotesF it={it} /></EdBox>;
  return <>
    <PanelHeader title={`${kind} ${C.lbl[id] || ''}`} close={{ label: 'Close editor', 'data-act': 'close', onClick: closeEditor }}>
      {dock ? <IconButton icon="panel" className="quiet" id="bk-full" label="Full editor" tip="Open in the full editor" onClick={() => openItem(id, { full: true, key: true })} /> : null}
      <IconButton icon="maximize" className="quiet" id="ed-page" label="Open as page" tip="Open as page" onClick={() => openItemPage(id)} /></PanelHeader>
    <EditOnly>
    <label className="field">Name<F it={it} f="name" id="f-name" /></label>
    {dock && it.type === 'task' ? null : <LabelsField key={it.id} S={S} it={it} />}
    {body}
    <div className="edsecs">{S.starter ? notes : null}{side}
      <EdBox k="check" title="Checklist" say={checkTxt(it)}><Checklist it={it} /></EdBox>
      {S.starter ? null : notes}
      <EdBox k="cf" title="Custom fields" say={fieldsSay(S, it)}><ItemFields S={S} it={it} /></EdBox>
      {decs ? <EdBox k="dec" title="Decisions" n={decs.length} unit="decision"><ItemDecisions ds={decs} id={id} /></EdBox> : null}
      {raid ? <EdBox k="raid" title="Risks & issues" say={raid.length ? `${raidOpen} open of ${raid.length}` : ''}><ItemRaid rs={raid} id={id} /></EdBox> : null}
      {more.length ? <EdBox k="more" title="More options" say={mo.join(', ')}>{more}</EdBox> : null}
      <Mrs itemKey={String(it.key || '')} />
      <Files id={id} />
      <Comments id={id} />
      <ItemHistory key={id} id={id} /></div>
    <div className="acts">{pm ? <><Tip tip="Move up the priority order"><button className="btn" data-act="up" disabled={C.rank[id] === 1} onClick={up('up')}><Ico n="arrow-up" />Move up</button></Tip><Tip tip="Move down the priority order"><button className="btn" data-act="down" disabled={!C.rank[id]} onClick={up('down')}><Ico n="arrow-down" />Move down</button></Tip></>
      : <><button className="btn" data-act="up" onClick={up('up')}><Ico n="arrow-up" />Move up</button><button className="btn" data-act="down" onClick={up('down')}><Ico n="arrow-down" />Move down</button></>}
      <Arm key={id} className="btn danger" data-act="del" icon="trash" tip={`Delete this ${kind.toLowerCase()}`} label="Delete" armed={it.type === 'task' || it.type === 'ms' || ext ? 'Click again to delete' : (n => `Delete with ${n} ${n === 1 ? 'task' : 'tasks'}?`)(tasksUnder(C, it).length)} onFire={() => del(id)} /></div>
    </EditOnly>
  </>;
}
/** Comments (#376): only behind a sign-in, since they say who wrote them. */
function Comments({ id }: { id: string }) {
  const pid = useStore(s => (s.signin !== null ? s.cur?.id : null)), n = useCommentCount(id);
  return pid ? <EdBox k="comments" title="Comments" n={n} unit="comment"><ItemComments key={pid + ':' + id} pid={pid} id={id} /></EdBox> : null;
}
/** Files (#417): on the server, so only for a plan stored there. */
function Files({ id }: { id: string }) {
  const pid = useStore(s => s.cur?.id), [n, setN] = useState(0);
  return pid ? <EdBox k="files" title="Files" n={n} unit="file"><ItemFiles key={pid + ':' + id} pid={pid} id={id} onCount={setN} /></EdBox> : null;
}
function Frag({ children }: { children: ReactNode }) { return <>{children}</> }
