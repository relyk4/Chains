// The Board view (#374): the plan's tasks as cards in one column per status (model/board.ts), for one sprint or all,
// optionally in swimlanes by owner, feature or objective. The plan's Filter (status, owner, team, My work) applies.
// A card is dragged to another column of its lane (on touch, after a press and hold, so a swipe still scrolls), moved
// with Shift+Left and Right, or through its right-click menu's Move to; each is one plan edit, one Undo step. Each
// column may have a WIP limit, a view field of the plan (VIEW_KEYS): its count turns late-toned past it.
import { LabelChips } from './Labels';
import { memo, useMemo, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { ALL, boardLanes, colOf, boardTasks, colCounts, MAX_WIP, normBoard, NO_SPRINT, sprintNames, stepCol, type BCol, type BLane, type BLanes } from '../model/board';
import { held } from '../model/compute';
import { checkTxt, days } from '../model/core';
import type { Computed, Plan } from '../model/types';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { statuses, type PStatus } from '../model/statuses';
import { openStatuses } from './Statuses';
import { calNames } from '../state/planCal';
import { canEdit, editView, setView, store, toast } from '../state/store';
import { Count, IconButton, Segmented } from '../ui/controls';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { setStatus } from './ItemEditor';
import { openItem } from './QuickEdit';
import { fcol } from './rowbits';

/** A touch holds this long on a card before it drags, as the retro board's columns do. */
const HOLD_MS = 300;
/** How near the edge of the scrolling board a dragged card scrolls it sideways, and by how much per move. */
const EDGE = 40, NUDGE = 16;

const LANES = [
  { v: 'none', label: 'None', tip: 'One board, no swimlanes' },
  { v: 'owner', label: 'Owner', tip: 'A swimlane per owner' },
  { v: 'feat', label: 'Feature', tip: 'A swimlane per feature' },
  { v: 'obj', label: 'Objective', tip: 'A swimlane per objective' },
  { v: 'label', label: 'Label', tip: 'A swimlane per label, by each task\'s first label' },
] as const;

/** The card being dragged and the column it would land in; null when none. */
const drag = cell<{ id: string; to: BCol } | null>(null);

/** Moves a card to another column (one Undo step), says so, and keeps focus on it in its new place. */
export function moveCard(id: string, to: BCol) {
  if (!canEdit(store.get())) return; // a viewer's Board doesn't move cards (#375)
  const { S, C } = store.get().plan, n = C.map[id], L = statuses(S), s = L.find(x => x.id === to);
  if (!n || !s || colOf(L, n) === to) return;
  // The card's neighbours, for focus when the filter hides the column it moves to.
  const el = document.querySelector<HTMLElement>(`#kanv .kn-card[data-id="${id}"]`)?.closest('li');
  const near = [el?.nextElementSibling, el?.previousElementSibling].map(x => x?.querySelector<HTMLElement>('.kn-card')?.dataset.id);
  setStatus(id, to);
  toast(`${C.lbl[id]} ${n.name || 'Untitled'} moved to ${s.name}`);
  requestAnimationFrame(() => {
    const q = (i: string | undefined) => i ? document.querySelector<HTMLElement>(`#kanv .kn-card[data-id="${i}"]`) : null;
    (q(id) ?? q(near[0]) ?? q(near[1]) ?? document.querySelector<HTMLElement>('#kanv .kn-scroll'))?.focus();
  });
}

export function Board() {
  const on = useStore(s => s.v.view) === 'board';
  return <div id="kanv" className="kanv" hidden={!on} role="tabpanel" aria-labelledby="tab-board">{on ? <Body /> : null}</div>;
}

function Body() {
  const { S, C } = usePlan(), pick = useStore(s => s.v.bdSprint), cal = calNames.use(), dr = drag.use();
  const by: BLanes = S.board?.lanes ?? 'none', sprint = pick ?? cal?.now ?? ALL, L = statuses(S);
  const names = useMemo(() => sprintNames(C, cal?.sprints ?? null), [C, cal]);
  const lanes = useMemo(() => boardLanes(C, boardTasks(C, sprint), by, L), [C, sprint, by, L]);
  const counts = useMemo(() => colCounts(lanes, L), [lanes, L]);
  const opts = [{ v: ALL, l: 'All sprints' }, ...names.map(n => ({ v: n, l: cal?.titles[n] ?? n })), ...(sprint !== ALL && sprint !== NO_SPRINT && !names.includes(sprint) ? [{ v: sprint, l: sprint }] : []), { v: NO_SPRINT, l: 'No sprint' }];
  const total = lanes.reduce((n, l) => n + l.n, 0);
  return <>
    <div className="kn-bar">
      {names.length ? <label className="kn-f"><span>Sprint</span><Select id="kn-sprint" aria-label="Sprint" value={sprint} options={opts} onChange={v => setView({ bdSprint: v })} /></label> : null}
      <span className="kn-f"><span id="kn-lanes-l">Swimlanes</span><Segmented id="kn-lanes" aria-labelledby="kn-lanes-l" attr="data-lanes" value={by} choices={LANES} onPick={setLanes} /></span>
      <span className="muted kn-n">{`${total} ${total === 1 ? 'task' : 'tasks'}`}</span>
    </div>
    <div className="kn-scroll" role="region" aria-label="Board" tabIndex={-1} style={{ '--kn-cols': L.length } as CSSProperties}>
      <div className="kn-head">{L.map(s => <ColHead key={s.id} S={S} st={s} n={counts[s.id] ?? 0} />)}</div>
      {lanes.length ? lanes.map(l => <Lane key={l.id} C={C} L={L} l={l} by={by} drop={dr} />) : <p className="muted kn-empty">{total ? '' : 'No tasks here. Pick another sprint, or clear the filter.'}</p>}
    </div>
  </>;
}

function setLanes(v: BLanes) { editView(S => { const b = normBoard({ ...S.board, lanes: v }); if (b) S.board = b; else delete S.board }) }
function setWip(col: BCol, v: string) {
  const n = v.trim() === '' ? 0 : Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return;
  editView(S => { const b = normBoard({ ...S.board, wip: { ...S.board?.wip, [col]: n } }); if (b) S.board = b; else delete S.board });
}

function ColHead({ S, st, n }: { S: Plan; st: PStatus; n: number }) {
  const col = st.id, nm = st.name, wip = S.board?.wip?.[col], over = !!wip && n > wip, edit = useCanEdit();
  return <div className="kn-ch" data-col={col}>
    <span className={'dot ' + st.cat} aria-hidden="true"></span>
    <h3>{nm}</h3>
    <Count n={n} tone={over ? 'late' : undefined} label={`${n} ${n === 1 ? 'task' : 'tasks'}${wip ? `, WIP limit ${wip}${over ? ', over the limit' : ''}` : ''}`} />
    {wip ? <Tip tip={over ? `Over its WIP limit of ${wip}` : `WIP limit ${wip}`}><span className={'kn-wip' + (over ? ' over' : '')} aria-hidden="true">{`/ ${wip}`}</span></Tip> : null}
    <Pop id={'kn-wip-' + col} className="menu kn-wipm" label={`${nm} column`}
      trigger={<IconButton icon="more" className="quiet sm" data-wip={col} label={`${nm} column options`} tip="WIP limit and statuses" />}>
      <p className="fh">WIP limit</p>
      <NumberField aria-label={`${nm} WIP limit`} value={wip ? String(wip) : ''} min={0} max={MAX_WIP} onCommit={v => setWip(col, v)} />
      <p className="fn">Its count turns orange past this many tasks. Blank or 0: no limit. Everyone who opens the plan sees it.</p>
      {edit ? <div className="fq"><button className="btn sm" data-act="statuses" onClick={openStatuses}><Ico n="list-checks" />Edit statuses…</button></div> : null}
    </Pop>
  </div>;
}

function Lane({ C, L, l, by, drop }: { C: Computed; L: readonly PStatus[]; l: BLane; by: BLanes; drop: { id: string; to: BCol } | null }) {
  const mine = drop && L.some(s => l.cells[s.id]?.some(t => t.id === drop.id)) ? drop : null;
  return <section className="kn-lane" aria-label={by === 'none' ? 'Tasks' : l.name}>
    {by === 'none' ? null : <h3 className="kn-lh">{l.name}<Count n={l.n} label={`${l.n} ${l.n === 1 ? 'task' : 'tasks'}`} /></h3>}
    <div className="kn-row" data-lane={l.id}>
      {L.map(({ id: c, name }) => <ul key={c} className={'kn-cell' + (mine && mine.to === c ? ' over' : '')} data-col={c} data-name={name} aria-label={`${name}${by === 'none' ? '' : ', ' + l.name}`}>
        {(l.cells[c] ?? []).map(t => {
          const f = C.df[t.id] || {};
          return <li key={t.id}><Card id={t.id} col={c} lbl={C.lbl[t.id] ?? ''} name={t.name} owner={t.owner} sp={t.sp} labels={t.labels} ck={checkTxt(t)} od={f.od} ls={f.ls} rk={f.rk} fc={fcol(C, t)}
            wait={C.eff[t.id] === 'waiting'} hold={!!held(C, t.id)} blocker={t.status === 'blocked' ? t.blocker : ''} lifted={drop?.id === t.id} /></li>;
        })}
      </ul>)}
    </div>
  </section>;
}

interface CardP { id: string; col: BCol; lbl: string; name: string; owner: string; sp?: number; labels?: string[]; ck: string; od?: number; ls?: number; rk?: number; fc: string | null;
  wait: boolean; hold: boolean; blocker: string; lifted: boolean }
const Card = memo(function Card({ id, col, lbl, name, owner, sp, labels, ck, od, ls, rk, fc, wait, hold, blocker, lifted }: CardP) {
  const mark = hold ? 'Held up by blocked work' : wait ? 'Waiting on a link' : '';
  return <button type="button" className={'kn-card' + (lifted ? ' lift' : '')} data-id={id} data-col={col} style={fc ? { borderLeftColor: fc } : undefined}
    aria-roledescription="card" onClick={cardClick} onKeyDown={cardKey} onPointerDown={cardDown}>
    <span className="kn-top"><span className="kn-key">{lbl}</span>{ck ? <span className="chip kn-sp" data-tip="Checklist steps done">{ck}</span> : null}{sp !== undefined ? <span className="chip kn-sp">{`${sp} SP`}</span> : null}</span>
    <span className="kn-name">{name || 'Untitled'}</span>
    <LabelChips ls={labels} />
    <span className="kn-meta">
      <span className={'kn-own' + (owner ? '' : ' muted')}><Ico n="user" />{owner || 'No owner'}</span>
      {/* LateFlag's look with data-tip (TipLayer) instead of a Tip each: a board holds thousands of cards. */}
      {od ? <i className="chip late" data-tip={`Overdue by ${days(od)}`}>{`Overdue ${od}d`}</i>
        : ls ? <i className="chip late" data-tip={`Should have started ${days(ls)} ago`}>{`Late start ${ls}d`}</i>
          : rk ? <i className="chip late rk" data-tip="At risk of missing its date">At risk</i> : null}
      {mark ? <span className={'kn-held' + (hold ? '' : ' wait')} role="img" aria-label={mark} data-tip={mark}><Ico n="link" /></span> : null}
      {blocker ? <span className="kn-held" role="img" aria-label={'Blocked: ' + blocker} data-tip={blocker}><Ico n="alert" /></span> : null}
    </span>
  </button>;
});

/** A drag just ended on this card: the click its release makes doesn't open it. */
let dragged = false;
function cardClick(e: MouseEvent<HTMLButtonElement>) {
  if (dragged) { dragged = false; return }
  const el = e.currentTarget;
  openItem(el.dataset.id!, { el });
}

/** Arrows move between cards: up and down in the column, left and right to the nearest card of the next column with
 * any. Shift+Left and Right move the card itself. */
function cardKey(e: KeyboardEvent<HTMLButtonElement>) {
  const el = e.currentTarget, id = el.dataset.id!, col = el.dataset.col as BCol, d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (d && e.shiftKey) { e.preventDefault(); const to = stepCol(statuses(store.get().plan.S), col, d); if (to) moveCard(id, to); return }
  if (e.shiftKey) return;
  const cell = el.closest('.kn-cell')!, mine = [...cell.querySelectorAll<HTMLElement>('.kn-card')], i = mine.indexOf(el);
  let next: HTMLElement | undefined;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') next = mine[i + (e.key === 'ArrowUp' ? -1 : 1)];
  else if (d) {
    const cells = [...cell.parentElement!.children];
    for (let j = cells.indexOf(cell) + d; j >= 0 && j < cells.length && !next; j += d) {
      const cs = [...cells[j]!.querySelectorAll<HTMLElement>('.kn-card')];
      next = cs[Math.min(i, cs.length - 1)];
    }
  } else return;
  e.preventDefault();
  next?.focus();
}

/** Drags a card across its lane's columns: from a few pixels' move (on touch, after a press and hold), the column under
 * the pointer is the drop, shown by drag; near the board's edge it scrolls sideways. Letting go moves the card there;
 * Escape, a cancelled pointer or a right-click menu opening leaves it. */
function cardDown(e: RPointerEvent<HTMLButtonElement>) {
  if (!canEdit(store.get())) return;
  if (e.button !== 0) return;
  const el = e.currentTarget, id = el.dataset.id!, from = el.dataset.col as BCol, row = el.closest<HTMLElement>('.kn-row')!, sc = el.closest<HTMLElement>('.kn-scroll')!;
  const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch', s0 = sc.scrollLeft;
  let to: BCol | null = null, held = !touch;
  const hold = touch ? setTimeout(() => { held = true; to = from; drag.set({ id, to }) }, HOLD_MS) : undefined;
  el.setPointerCapture(e.pointerId);
  // The card stays within its lane's row, up and down.
  const rr = row.getBoundingClientRect(), cr = el.getBoundingClientRect(), dyMin = rr.top - cr.top, dyMax = rr.bottom - cr.bottom;
  let done = false;
  const noScroll = (t: TouchEvent) => { if (held) t.preventDefault() };
  const move = (m: PointerEvent) => {
    const far = Math.hypot(m.clientX - x0, m.clientY - y0) >= 6;
    if (!held) { if (far) end(false); return }
    if (to === null && !far) return;
    if (document.getElementById('cm')) { end(false); return }
    const r = sc.getBoundingClientRect();
    if (m.clientX > r.right - EDGE) sc.scrollLeft += NUDGE; else if (m.clientX < r.left + EDGE) sc.scrollLeft -= NUDGE;
    el.style.transform = `translate(${m.clientX - x0 + sc.scrollLeft - s0}px, ${Math.min(dyMax, Math.max(dyMin, m.clientY - y0))}px)`;
    const cells = [...row.querySelectorAll<HTMLElement>(':scope > .kn-cell')], hit = cells.find(c => { const b = c.getBoundingClientRect(); return m.clientX >= b.left && m.clientX < b.right });
    const was = to;
    to = hit?.dataset.col ?? to ?? from;
    if (to !== was) drag.set({ id, to });
  };
  function end(go: boolean) {
    if (done) return;
    done = true;
    clearTimeout(hold);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true);
    el.removeEventListener('lostpointercapture', cancel);
    el.removeEventListener('touchmove', noScroll);
    el.style.transform = '';
    if (to !== null) dragged = true;
    drag.set(null);
    if (go && to && to !== from) moveCard(id, to);
    // A drag that ends off the card makes no click to swallow.
    setTimeout(() => { dragged = false });
  }
  const up = () => end(true), cancel = () => end(false);
  const key = (k: globalThis.KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); end(false) } };
  // On the window, so a card removed mid-drag (someone else's save) still ends it; losing the capture ends it too.
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true);
  el.addEventListener('lostpointercapture', cancel);
  if (touch) el.addEventListener('touchmove', noScroll, { passive: false });
}
