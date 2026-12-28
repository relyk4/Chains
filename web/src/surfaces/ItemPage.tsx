// An item's own page (#754) at #item/<plan>/<item>: everything the side panel has, laid out over the whole main area.
// The header, buttons and right column are here; the sections on the left come from the list in itemSections.tsx. Every
// control is the panel's own (ItemEditor.tsx), so an edit here is the same edit.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { dn, fd, LBL, live, tkKey, tkUrl, unspace } from '../model/core';
import { downOf, tasksUnder } from '../model/compute';
import { statuses, stOf } from '../model/statuses';
import type { Computed, Item as PlanItem, Plan, View } from '../model/types';
import { openRel } from '../state/actions';
import { ApiError } from '../state/api';
import { useDecOn } from '../state/decisions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { go, move } from '../state/items';
import { actTab, closedSecs, openSec } from '../state/itemPage';
import { cameFrom, leaveItemPage, leavingItem, useItemRoute } from '../state/itemRoute';
import { useRaidOn } from '../state/raid';
import { beginEdit, dtFmt, openPlan, setView, soft, store, toast } from '../state/store';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { Empty, Skeleton } from '../ui/parts';
import { delAsk, delText } from './commands';
import { KindMark } from './ContextMenus';
import { FieldsHost } from './CustomFields';
import { DatesBox } from './DatesBox';
import { DateSay, EditOnly } from './edparts';
import { WatchItem } from './ItemComments';
import { extFields, featFields, itm, loadChanges, msFields, objFields, partsOf, setStatus, statusOpts, taskFields, type Change } from './ItemEditor';
import { ItemLink, PagePlan } from './itemLink';
import { sectionsFor, type ItemSection, type PageItem } from './itemSections';
import { AppBar, VNAME } from './Main';
import { openItem } from './QuickEdit';
import { featDone, KindGlyph } from './rowbits';
import { ScenarioBar } from './Scenarios';
import { ToolPage } from './ToolPage';

/** The page's item: its plan opened first when the address names another one. */
export function ItemPage() {
  const at = useItemRoute(), cur = useStore(s => s.cur), { S, C } = usePlan(), [failed, setFailed] = useState<{ plan: string; why: string } | null>(null), [n, setN] = useState(0);
  const plan = at?.plan ?? '', have = cur?.id === plan;
  useEffect(() => {
    // On the way out the address still names the plan just left: opening that would undo what the person did.
    if (!plan || have || leavingItem()) return;
    let gone = false;
    void openPlan(plan, e => { if (!gone) setFailed({ plan, why: !(e instanceof ApiError) || e.status ? e instanceof ApiError && e.status === 404 ? '' : e.message : 'The server can\'t be reached right now.' }) });
    return () => { gone = true };
  }, [plan, have, n]);
  const it = at && have ? C.map[at.item] : undefined;
  if (it && cur) return <PagePlan value={cur.id}><Body key={it.id} S={S} C={C} it={it} pid={cur.id} rev={cur.rev} /></PagePlan>;
  if (!have && failed?.plan !== plan) return <ToolPage id="itemp" icon="maximize" title="Item"><Skeleton size="fill" label="Loading the item" /></ToolPage>;
  const back = cur ? <button className="btn pri" id="itp-plan" onClick={() => leaveItemPage()}><Ico n="chev-left" />{`Go to ${cur.name || 'the plan'}`}</button>
    : <button className="btn pri" id="itp-plan" onClick={() => leaveItemPage()}><Ico n="chev-left" />Go to your plans</button>;
  return <ToolPage id="itemp" icon="maximize" title="Item">
    {have ? <Empty icon="alert" title="This item isn't in the plan" action={back}>It may have been deleted, or the link may be cut short.</Empty>
      : failed?.why ? <Empty icon="alert" title="This item can't be loaded" action={<span className="btns"><button className="btn pri" id="itp-retry" onClick={() => { setFailed(null); setN(n + 1) }}><Ico n="history" />Try again</button>{back}</span>}>{failed.why}</Empty>
      : <Empty icon="alert" title="You can't open this item" action={back}>Its plan was deleted, or isn't shared with you. Ask the person who sent the link to give you access.</Empty>}
  </ToolPage>;
}

function Body({ S, C, it, pid, rev }: { S: Plan; C: Computed; it: PlanItem; pid: string; rev: number }) {
  const h = useRef<HTMLHeadingElement>(null), id = it.id, edit = useCanEdit(), signedIn = useStore(s => s.signin !== null), changes = useChanges(pid, id, rev);
  const decs = useDecOn() ? live(S.decisions).filter(d => d.items.includes(id)) : null, raid = useRaidOn() ? live(S.raid).filter(r => r.items.includes(id)) : null;
  // The page opens at its top with its heading focused, so a screen reader starts at the item's name.
  useLayoutEffect(() => { scrollTo(0, 0); h.current?.focus({ preventScroll: true }) }, []);
  const p: PageItem = { S, C, it, pid, signedIn, decs, raid, changes }, [first, ...rest] = sectionsFor(p);
  return <main className="main" id="itemp" tabIndex={-1}>
    <AppBar onItem />
    <div className="content itp">
      <ScenarioBar />
      <Crumbs S={S} C={C} it={it} />
      <h2 className="itp-h" id="itp-h" ref={h} tabIndex={-1}><Kind C={C} it={it} />
        {edit ? <span className="itp-name" data-v={it.name + ' '}><textarea id="f-name" data-f="name" aria-label="Name" rows={1} value={it.name} onFocus={beginEdit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
          onChange={e => { const v = unspace(e.target.value.replace(/\n/g, ' ')); soft(S => { const o = itm(S, id); if (o) o.name = v }) }} /></span> : <span className="itp-name">{it.name}</span>}</h2>
      <Buttons S={S} C={C} it={it} signedIn={signedIn} edit={edit} />
      <StatusLine S={S} C={C} it={it} />
      <div className="itp-cols">
        <div className="itp-top"><Sec s={first!} p={p} /></div>
        <div className="itp-side"><People S={S} C={C} it={it} signedIn={signedIn} /><Dates S={S} C={C} it={it} changes={changes} /><Planning C={C} it={it} /></div>
        <div className="itp-rest">{rest.map(s => <Sec key={s.id} s={s} p={p} />)}</div>
      </div>
    </div>
    <FieldsHost S={S} />
  </main>;
}

/** The item's recorded changes, read again after each save (rev). null until they load, a message when they can't. */
function useChanges(pid: string, id: string, rev: number): Change[] | string | null {
  const [cs, setCs] = useState<Change[] | string | null>(null);
  useEffect(() => {
    let gone = false;
    loadChanges(pid, id).then(l => { if (!gone) setCs(l) }, (e: Error) => { if (!gone) setCs(e.message) });
    return () => { gone = true };
  }, [pid, id, rev]);
  return cs;
}

/** One section: its heading opens and closes it, remembered per viewer. */
function Sec({ s, p }: { s: ItemSection; p: PageItem }) {
  const open = !closedSecs.use().includes(s.id), [own, setOwn] = useState(''), say = own || (s.say?.(p) ?? '');
  const body = <s.Body {...p} say={setOwn} />;
  return <section className="itp-sec" data-isec={s.id} aria-labelledby={'itp-' + s.id}>
    <h3><button id={'itp-' + s.id} aria-expanded={open} aria-controls={'itp-b-' + s.id} onClick={() => openSec(s.id, !open)}><Ico n="chev-right" c="cv" />{s.title}</button>{say ? <span className="muted">{say}</span> : null}</h3>
    <div id={'itp-b-' + s.id} hidden={!open}>{!open ? null : s.free ? body : <EditOnly>{body}</EditOnly>}</div>
  </section>;
}

/** The kind's glyph: its state mark, or the outline's icon for an objective or a feature, which has none. */
function Kind({ C, it }: { C: Computed; it: PlanItem }) {
  return it.type === 'obj' || it.type === 'feat' ? <KindMark k={it.type} /> : <KindGlyph C={C} n={it} />;
}

function Crumbs({ S, C, it }: { S: Plan; C: Computed; it: PlanItem }) {
  const view = useStore(s => s.v.view), up: PlanItem[] = [], u = tkUrl(S, it), k = tkKey(it);
  for (let q = it.parent ? C.map[it.parent] : undefined; q; q = q.parent ? C.map[q.parent] : undefined) up.unshift(q);
  return <nav className="itp-crumb" aria-label="Breadcrumb">
    <button className="btn sm quiet" id="itp-back" onClick={() => leaveItemPage(true)}><Ico n="chev-left" />{cameFrom() ?? VNAME[view]}</button>
    <ol><li>{S.title}</li>{up.map(q => <li key={q.id}><ItemLink className="lnk" d={q.id}>{`${C.lbl[q.id]} ${q.name}`}</ItemLink></li>)}
      <li aria-current="page"><b>{C.lbl[it.id]}</b></li></ol>
    {u ? <a className="tkl" href={u} target="_blank" rel="noopener noreferrer">{k || 'Ticket'}<Ico n="external" /></a> : k ? <span className="muted">{k}</span> : null}
  </nav>;
}

/** Leaves the page and shows the item in a view of the plan. */
function showIn(view: View, id: string) { leaveItemPage(false, () => { setView({ view }); go(id) }) }
function copyLink() {
  const l = location.href;
  Promise.resolve().then(() => navigator.clipboard.writeText(l)).then(() => toast('Link copied.'), () => toast('Couldn\'t copy the link. Copy it from the address bar: ' + l));
}
function addComment(id: string) {
  openSec('activity', true); if (actTab.get() === 'history') actTab.set('comments');
  requestAnimationFrame(() => { const t = document.getElementById('icm-add-' + id); t?.scrollIntoView({ block: 'center' }); t?.focus({ preventScroll: true }) });
}
function Buttons({ S, C, it, signedIn, edit }: { S: Plan; C: Computed; it: PlanItem; signedIn: boolean; edit: boolean }) {
  const id = it.id;
  return <div className="itp-btns">
    <StatusBtn S={S} C={C} it={it} edit={edit} />
    {signedIn && edit ? <button className="btn" id="itp-comment" onClick={() => addComment(id)}><Ico n="message" />Add comment</button> : null}
    {edit ? <button className="btn" id="itp-assign" onClick={() => document.getElementById('f-owner')?.focus()}><Ico n="user" />{it.type === 'ext' ? 'Set contact' : 'Assign'}</button> : null}
    {edit ? <Menu id="itp-more" label="More" trigger={<button className="btn" id="itp-more-btn"><Ico n="more" />More</button>}>
      <Item data-m="up" onSelect={() => move(id, -1)}><Ico n="arrow-up" />Move up</Item>
      <Item data-m="down" onSelect={() => move(id, 1)}><Ico n="arrow-down" />Move down</Item>
      <Sep /><Item data-m="del" className="danger" onSelect={() => { if (delText(id)) requestAnimationFrame(() => delAsk.set(id)) }}><Ico n="trash" />Delete…</Item>
    </Menu> : null}
    <span className="grow"></span>
    <button className="btn quiet" id="itp-copy" onClick={copyLink}><Ico n="copy" />Copy link</button>
    <button className="btn quiet" id="itp-map" onClick={() => showIn('map', id)}><Ico n="map" />Show on map</button>
    <button className="btn quiet" id="itp-panel" onClick={() => leaveItemPage(true, () => openItem(id, { full: store.get().v.view !== 'backlog', key: true }))}><Ico n="panel" />Open in panel</button>
  </div>;
}
/** The item's status: a menu of the ones it can be set to, or plain text for a kind whose status is worked out. */
function StatusBtn({ S, C, it, edit }: { S: Plan; C: Computed; it: PlanItem; edit: boolean }) {
  const { opts, val } = statusOpts(S, it), ts = tasksUnder(C, it);
  const name = it.type === 'task' ? stOf(statuses(S), it).name : it.type === 'ms' ? C.eff[it.id] === 'reached' ? 'Reached' : 'Not reached' : it.type === 'ext' ? LBL[C.eff[it.id]!]!
    : !ts.length ? 'No tasks yet' : featDone(C, it) ? 'Done' : ts.some(t => t.status === 'doing' || t.status === 'done') ? 'In progress' : 'Not started';
  if (!opts.length || !edit) return <span className="chip itp-st" id="itp-st"><KindGlyph C={C} n={it} />{name}</span>;
  return <Menu id="itp-stm" label="Status" trigger={<button className="btn" id="itp-st" aria-label={`Status: ${name}`}><KindGlyph C={C} n={it} />{name}<Ico n="chev-down" c="cv" /></button>}>
    {opts.map(([v, l]) => <Check key={v} id={'itp-st-' + v} checked={v === val} onSelect={() => setStatus(it.id, v)}>{l}</Check>)}
  </Menu>;
}
/** The state box the panel shows: the step or gate, what holds the item up, a broken link. */
function StatusLine({ S, C, it }: { S: Plan; C: Computed; it: PlanItem }) {
  const p = partsOf(S, C, it);
  return <div className="itp-info">{(it.type === 'task' ? taskFields : it.type === 'ms' ? msFields : it.type === 'ext' ? extFields : it.type === 'feat' ? featFields : objFields)(p).info}</div>;
}

// ------------------------------------------------------------------ right column
function Side({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="card itp-card" data-iside={id} aria-labelledby={'itp-' + id}><h3 id={'itp-' + id}>{title}</h3>{children}</section>;
}
function People({ S, C, it, signedIn }: { S: Plan; C: Computed; it: PlanItem; signedIn: boolean }) {
  return <Side id="people" title="People"><EditOnly>{partsOf(S, C, it, true).owner}</EditOnly>{signedIn ? <WatchItem id={it.id} label="Watch this ticket" /> : null}</Side>;
}
function Fact({ name, children }: { name: string; children: ReactNode }) { return <><dt>{name}</dt><dd>{children}</dd></> }
function Dates({ S, C, it, changes }: { S: Plan; C: Computed; it: PlanItem; changes: Change[] | string | null }) {
  const mark = it.type === 'ms' || it.type === 'ext', l = Array.isArray(changes) ? changes : [], made = l.find(c => c.field === 'Created');
  const say = (c: Change) => dtFmt(c.ts) + (c.user ? ' by ' + c.user : '');
  return <Side id="dates" title="Dates">
    <EditOnly>{!mark ? <DatesBox C={C} it={it} /> : it.xref ? <p>{it.due ? `Expected ${fd(dn(it.due)!)}` : 'No expected date'}</p>
      : <>{partsOf(S, C, it).due(it.type === 'ms' ? 'Due date' : 'Expected date')}<DateSay C={C} it={it} /></>}</EditOnly>
    {l.length ? <dl className="itp-facts">{made ? <Fact name="Created">{say(made)}</Fact> : null}<Fact name="Updated">{say(l[0]!)}</Fact></dl> : null}
  </Side>;
}
const FIND: readonly [View, string][] = [['map', 'Map'], ['gantt', 'Gantt'], ['board', 'Board'], ['grid', 'Grid']];
function Planning({ C, it }: { C: Computed; it: PlanItem }) {
  const id = it.id, rid = it.type === 'task' ? C.relOf[id] : it.rel, x = rid ? C.rel.find(r => r.r.id === rid) : undefined;
  const ts = tasksUnder(C, it), gates = [...downOf(C, ts.length ? ts.map(t => t.id) : [id])].filter(d => C.isM(d));
  const due = x && dn(x.r.due || ''), none = <span className="muted">None</span>;
  return <Side id="planning" title="Planning">
    <dl className="itp-facts">
      <Fact name="Release">{x ? <><button className="lnk inl" id="itp-rel" onClick={() => leaveItemPage(false, () => openRel(x.r.id))}>{x.r.name || 'Untitled release'}</button>
        {due ? `\u00a0· ${fd(due)}` : ''}{x.od ? <span className="chip late">Late</span> : x.rk ? <span className="chip late">At risk</span> : null}</> : none}</Fact>
      {it.type !== 'ext' && it.type !== 'obj' ? <><Fact name="PI">{it.pi || none}</Fact><Fact name="Sprint">{it.sprint || none}</Fact></> : null}
      <Fact name="Milestones it holds">{gates.length ? <span className="itp-ms">{gates.map(d => <ItemLink key={d} className="lnk inl" d={d}>{`${C.lbl[d]} ${C.map[d]!.name}`}</ItemLink>)}</span> : none}</Fact>
    </dl>
    <div className="itp-find" role="group" aria-label="Find it"><span className="muted">Find it:</span>{FIND.filter(([v]) => v !== 'board' || it.type === 'task').map(([v, l]) => <button key={v} className="btn sm quiet" data-find={v} onClick={() => showIn(v, id)}>{l}</button>)}</div>
  </Side>;
}
