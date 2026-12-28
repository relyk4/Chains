// The High-level roadmap (#397): the plan's optional `roadmap`, changed through mutate() (soft() while typing), so
// Undo, autosave, versions and the change log see it. Its module (server/modules.ts) has no paths of its own: while
// it is off the page hides the roadmap and the plan keeps it as it is. Model: model/roadmap.ts, roadmapView.ts.
import { isoDay } from '../../../shared/dates';
import { dn, nid, unspace } from '../model/core';
import { laneColor, linkable, MAX_ARROWS, MAX_ENTRIES, MAX_LANES, MAX_Y, MIN_LANE, RM_KINDS, RM_LINE_Y, sizeOf } from '../model/roadmap';
import { GRP_ORDER, setGrpDate } from '../model/grpDates';
import { rmFromPlan, rmItem, type RmBars } from '../model/roadmapPlan';
import { barDrag, lineSpot, markDrag, rmLayout, showEntry, showRoadmap as shownRoadmap, zOf, type RmShown } from '../model/roadmapView';
import type { Rag } from '../model/report';
import { putIn, trail } from '../model/trail';
import type { Computed, Item, Plan, RmArrow, RmEntry, RmKind, RmLane, RmView, RmZoom, Roadmap } from '../model/types';
import { download } from './api';
import { fileSafe } from '../model/fileName';
import { cell } from './cell';
import { pngScale, PW, slice, snapSvg, svgImage } from './mapExport';
import { plainSvg } from './plainSvg';
import { planModOn, usePlanModOn } from './planModules';
import { editView, mutate, onThisPlan, setView, soft, store, toast } from './store';
import { textMeter } from './textMeter';

/** Is the High-level roadmap on? */
export const useRmOn = () => usePlanModOn('roadmap');
/** The entry open in the editor dialog, and the lane in the lane dialog; null: none. Not plan or view state. */
export const rmEdit = cell<string | null>(null);
export const laneEdit = cell<string | null>(null);

/** The open plan's roadmap in the main area. */
export function showRoadmap() {
  setView({ roadmap: true, decisions: false, raid: false, report: false, calendar: false, poker: false, retro: false, tool: null, pio: false, portfolio: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false });
}

const rm = (S: Plan): Roadmap => S.roadmap ??= { lanes: [], entries: [] };
const rmv = (S: Plan): RmView => S.rmView ??= { zoom: 'month', range: null };
const entry = (S: Plan, id: string) => S.roadmap?.entries.find(e => e.id === id);
const lane = (S: Plan, id: string) => S.roadmap?.lanes.find(l => l.id === id);
const day = () => isoDay(store.get().plan.C.T);
const plus = (d: string, n: number) => { const x = dn(d); return x === null ? d : isoDay(x + n) };

// ------------------------------------------------------------------ lanes
/** A new lane at the end, open in the lane dialog. */
export function addLane() {
  const id = nid();
  const ok = mutate(S => { const r = rm(S); if (r.lanes.length >= MAX_LANES) return false; r.lanes.push({ id, name: 'New lane', color: laneColor(r.lanes.length) }); return true });
  if (ok === false) { toast(`A roadmap holds at most ${MAX_LANES} lanes.`); return }
  if (ok) laneEdit.set(id);
}
/** A lane's name as typed: one Undo step per visit (beginEdit on focus). */
export const typeLane = (id: string, name: string) => soft(S => { const l = lane(S, id); if (l) l.name = unspace(name) });
export function setLane(id: string, f: (l: RmLane) => void) { mutate(S => { const l = lane(S, id); if (l) f(l) }) }
/** A lane's colour while it is being picked: one Undo step per visit (beginEdit on focus). */
export const softLane = (id: string, f: (l: RmLane) => void) => soft(S => { const l = lane(S, id); if (l) f(l) });
/** A lane's height set by hand (#554): the least it is, as it still grows to hold its entries. At or under `auto`, the
 * height its entries need, or null, it goes back to following them. */
export function sizeLane(id: string, h: number | null, auto = 0) {
  setLane(id, l => { if (h === null || h <= auto) delete l.h; else l.h = Math.max(MIN_LANE, Math.min(MAX_Y, Math.round(h))) });
}
/** Folds or unfolds a lane: view state (rmView), so anyone may, and it makes no revision. */
export const foldLane = (id: string, on: boolean) => editView(S => {
  const v = rmv(S), f = (v.folded ?? []).filter(x => x !== id);
  if (on) f.push(id);
  if (f.length) v.folded = f; else delete v.folded;
});
/** Moves a lane to index `to` (Move up, Move down and the Lanes dialog's drag). */
export function moveLane(id: string, to: number) {
  mutate(S => {
    const ls = rm(S).lanes, at = ls.findIndex(l => l.id === id);
    if (at < 0 || to < 0 || to >= ls.length || to === at) return;
    ls.splice(to, 0, ...ls.splice(at, 1));
  });
}
const cutLane = trail(), cutEntry = trail<RmArrow>(a => [a.from, a.to]);
/** Deletes a lane, its entries and their arrows; the toast's Undo puts them back where they were. */
export function deleteLane(id: string) {
  const r0 = store.get().plan.S.roadmap, l = r0?.lanes.find(x => x.id === id);
  if (!r0 || !l) return;
  const es = r0.entries.filter(e => e.lane === id), gone = new Set(es.map(e => e.id)), as = (r0.arrows ?? []).filter(a => gone.has(a.from) || gone.has(a.to));
  const plan = store.get().cur?.id ?? '', { order } = cutLane(plan, r0.lanes.map(x => x.id), [id]), cut = cutEntry(plan, r0.entries.map(e => e.id), [...gone], as);
  mutate(S => { const r = rm(S); r.lanes = r.lanes.filter(x => x.id !== id); r.entries = r.entries.filter(e => e.lane !== id); dropArrows(r, gone) });
  if (laneEdit.get() === id) laneEdit.set('');
  toast(`Deleted the lane ${l.name.trim() || 'Untitled'}${es.length ? ' and its entries' : ''}`, { label: 'Undo', run: onThisPlan(() => {
    if (store.get().plan.S.roadmap?.lanes.some(x => x.id === id)) { toast('That lane is already back.'); return }
    mutate(S => {
      const r = rm(S);
      putIn(r.lanes, l, order);
      for (const e of es) if (!r.entries.some(x => x.id === e.id)) putIn(r.entries, e, cut.order);
      putArrows(r, cut.links);
    });
  }) });
}
/** Takes away the arrows to or from the ids. */
function dropArrows(r: Roadmap, ids: ReadonlySet<string>) {
  if (!r.arrows) return;
  r.arrows = r.arrows.filter(a => !ids.has(a.from) && !ids.has(a.to));
  if (!r.arrows.length) delete r.arrows;
}
/** Puts arrows back whose ends are both there again. */
function putArrows(r: Roadmap, as: readonly RmArrow[]) {
  const ids = new Set(r.entries.map(e => e.id)), back = as.filter(a => ids.has(a.from) && ids.has(a.to) && !r.arrows?.some(x => x.id === a.id));
  if (back.length) (r.arrows ??= []).push(...back);
}

// ------------------------------------------------------------------ entries
/** A new roadmap-only entry of `kind` in the lane (else the first, made if there is none), dated from `on` (a day
 * double-clicked on the chart, #571), else today; it opens in the editor. */
export function addEntry(kind: RmKind, laneId?: string, on?: string) {
  const id = nid(), d = on ?? day();
  const ok = mutate((S, C) => {
    const r = rm(S);
    if (r.entries.length >= MAX_ENTRIES) return false;
    if (!r.lanes.length) r.lanes.push({ id: nid(), name: 'New lane', color: laneColor(0) });
    const l = r.lanes.find(x => x.id === laneId) ?? r.lanes[0]!;
    const label = kind === 'bar' ? 'New bar' : kind === 'text' ? 'New note' : kind === 'sym' || kind === 'line' ? '' : 'New ' + RM_KINDS[kind].toLowerCase();
    const e: RmEntry = { id, lane: l.id, kind, label, start: d, end: kind === 'bar' ? plus(d, 27) : kind === 'line' ? plus(d, 13) : '' };
    if (kind === 'bar' || kind === 'sym') e.color = l.color;
    if (kind === 'ext') e.xs = 'pending';
    if (kind === 'dec') e.dec = 'open';
    if (kind === 'line') e.y = e.y2 = lineAt(S, C, l.id);
    r.entries.push(e);
    return true;
  });
  if (ok === false) { toast(`A roadmap holds at most ${MAX_ENTRIES} entries.`); return }
  if (ok) rmEdit.set(id);
}
/** A new line's height in a lane, clear of what is there, as the chart lays it out: at its width, with its text measured. */
function lineAt(S: Plan, C: Computed, id: string) {
  const v = shownRoadmap(S, C, rm(S), C.T, { view: { ...rmv(S), folded: [] }, dec: true }), box = document.getElementById('rm-in')?.parentElement;
  const l = rmLayout(v, box?.clientWidth || 960, textMeter(box?.querySelector('.rm-svg')) ?? undefined).lanes.find(x => x.lane.id === id);
  return l ? lineSpot(l) : RM_LINE_Y;
}
/** A text field typed straight into the entry: one Undo step per visit. */
export type RmText = 'label' | 'team' | 'ref' | 'from' | 'short';
export const typeEntry = (id: string, f: RmText, v: string) => soft(S => { const e = entry(S, id); const u = unspace(v); if (e) { if (u || f === 'label') e[f] = u; else delete e[f] } });
export function setEntry(id: string, f: (e: RmEntry, S: Plan) => void) { mutate(S => { const e = entry(S, id); if (e) f(e, S) }) }
/** A change made while a control is held (a colour being picked): one Undo step per visit (beginEdit on focus). */
export const softEntry = (id: string, f: (e: RmEntry) => void) => soft(S => { const e = entry(S, id); if (e) f(e) });
/** Where an entry was dropped: days its start (da) and a bar's or line's end (db) moved, its lane, its place in the lane
 * (y, a line's end y2), its size (h) and the layer it needs to lie on top there (z, dropZ). */
export interface RmDrop { da?: number; db?: number; lane?: string; y?: number; y2?: number; h?: number; z?: number }
/** An entry dropped where it was dragged, in one Undo step: its dates moved (a linked entry's follow the plan: a linked
 * bar over objectives and features changes theirs, and a linked release, milestone or external its Due, after you
 * confirm, through askDates), its lane, its place in the lane and its size. A bar's end never goes before its start; a
 * line turned around swaps its ends. */
export function dropEntry(id: string, ch: RmDrop) { setEntry(id, (e, S) => placeEntry(S, e, ch)) }
function placeEntry(S: Plan, e: RmEntry, ch: RmDrop) {
  const fit = (v: number) => Math.max(-MAX_Y, Math.min(MAX_Y, Math.round(v)));
  // A linked entry's dates follow the plan, but for an open decision's Needed by (#571), which is the entry's own.
  const free = !e.links || (e.kind === 'dec' && S.decisions?.find(d => d.id === e.links![0])?.status === 'proposed');
  if ((ch.da || ch.db) && free) {
    const span = e.kind === 'bar' || e.kind === 'line', s = plus(e.start, ch.da ?? 0), t = span ? plus(e.end || e.start, ch.db ?? 0) : '';
    if (e.kind !== 'bar' || !t || t >= s) { e.start = s; e.end = t }
  }
  if (ch.lane && lane(S, ch.lane)) e.lane = ch.lane;
  if (ch.y !== undefined) e.y = fit(ch.y);
  if (ch.y2 !== undefined) e.y2 = fit(ch.y2);
  if (ch.h !== undefined) { const [lo, hi] = sizeOf(e.kind); e.h = Math.max(lo, Math.min(hi, Math.round(ch.h))) }
  if (ch.z !== undefined) e.z = ch.z;
  if (e.kind === 'line' && e.end < e.start) { [e.start, e.end] = [e.end, e.start]; [e.y, e.y2] = [e.y2, e.y] }
}

/** A linked bar over objectives and features dragged across (#557), or a linked release, milestone or external (#571):
 * its drop waits for the confirm dialog, which shows what changes in the plan (barDrag, markDrag). Not plan or view
 * state. */
export const rmDates = cell<{ id: string; ch: RmDrop } | null>(null);
/** What dropping a linked bar so would change: its items' new dates; null when it would put a Due before its Start. */
export function barDates(S: Plan, C: Computed, id: string, ch: RmDrop) {
  const e = entry(S, id);
  return e ? barDrag(C, (e.links ?? []).filter(x => !!C.map[x]), ch.da ?? 0, ch.db ?? 0) : null;
}
/** What dropping a linked release, milestone or external so would change: its new Due in the plan; null for any other
 * entry, or one that doesn't move. */
export function dueDates(S: Plan, C: Computed, id: string, ch: RmDrop) {
  const e = entry(S, id);
  return e ? markDrag(S, C, e, ch.da ?? 0) : null;
}
/** Sets the Due a linked release, milestone or external takes its day from (#571), so every view follows, and the
 * entry's own date with it, for when its item goes. */
export function setDue(S: Plan, id: string, day: string) {
  const e = entry(S, id), lid = e?.links?.[0];
  const t = !e || !lid || !day ? undefined : e.kind === 'rel' ? S.releases.find(r => r.id === lid) : e.kind === 'ms' || e.kind === 'ext' ? S.items.find(i => i.id === lid && i.type === e.kind) : undefined;
  if (e && t) { t.due = day; e.start = day }
}
/** A linked entry dragged across: asks before changing the plan's dates (a bar's objectives' and features', a
 * release's, milestone's or external's Due); a bar's move refused, says why. */
export function askDates(id: string, ch: RmDrop) {
  const { S, C } = store.get().plan, e = entry(S, id);
  if (!e) return;
  if (e.kind === 'bar' ? !barDates(S, C, id, ch) : !dueDates(S, C, id, ch)) { if (e.kind === 'bar') toast(GRP_ORDER); return }
  rmDates.set({ id, ch });
}
/** Says why an entry moved across stayed on its day: its date is the plan's, or was. */
export const sayStays = (e: RmShown) => toast(e.gone ? 'Its plan item was deleted, so its date stays as last seen. Unlink it to move it.' : 'Its date follows the plan, so it stays on its day here. Change it in the plan.');
/** Sets Start and Due together, in whichever order keeps Due from coming before Start on the way. */
const setBoth = (it: Item, sb: string, due: string) => setGrpDate(it, 'startBy', sb) ? setGrpDate(it, 'due', due) : setGrpDate(it, 'due', due) && setGrpDate(it, 'startBy', sb);
/** The confirm dialog's Change: the plan's new dates and the entry's drop, in one Undo step. */
export function confirmDates() {
  const ask = rmDates.get(); rmDates.set(null);
  if (!ask) return;
  // The plan may have changed while the dialog was open (Undo): what the drop does is worked out again.
  const { S: S0, C: C0 } = store.get().plan, bar = entry(S0, ask.id)?.kind === 'bar';
  if (bar && !barDates(S0, C0, ask.id, ask.ch)) { toast(GRP_ORDER); return }
  mutate((S, C) => {
    const e = entry(S, ask.id);
    if (!e) return;
    if (bar) {
      const r = barDates(S, C, ask.id, ask.ch)!;
      for (const x of r.edits) { const it = S.items.find(i => i.id === x.id); if (it) setBoth(it, x.startBy, x.due) }
      // Its own dates keep up, for when its items go.
      e.start = isoDay(r.a); e.end = isoDay(r.b);
    } else { const d = dueDates(S, C, ask.id, ask.ch); if (d) setDue(S, ask.id, d.due) }
    // The rest of the drop (lane, place) as any entry's.
    placeEntry(S, e, ask.ch);
  });
}
/** Back to stacking automatically with the lane's other entries. */
export const resetPlace = (id: string) => setEntry(id, e => { if (e.kind !== 'line') delete e.y });
/** Brings an entry in front of every other, or sends it behind them. */
export function layer(id: string, front: boolean) {
  setEntry(id, (e, S) => {
    const zs = (S.roadmap?.entries ?? []).filter(x => x.id !== id).map(zOf);
    if (zs.length) e.z = front ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
  });
}

// ------------------------------------------------------------------ arrows between entries
/** An arrow from one entry to another (#554): not to itself, a line or one already there. */
export function addArrow(from: string, to: string) {
  const r0 = store.get().plan.S.roadmap, f = r0?.entries.find(e => e.id === from), t = r0?.entries.find(e => e.id === to);
  if (!r0 || !f || !t || from === to || f.kind === 'line' || t.kind === 'line' || r0.arrows?.some(a => a.from === from && a.to === to)) return;
  if ((r0.arrows?.length ?? 0) >= MAX_ARROWS) { toast(`A roadmap holds at most ${MAX_ARROWS} arrows.`); return }
  mutate(S => { (rm(S).arrows ??= []).push({ id: nid(), from, to }) });
}
export function setArrow(id: string, f: (a: RmArrow) => void) { mutate(S => { const a = S.roadmap?.arrows?.find(x => x.id === id); if (a) f(a) }) }
/** An arrow's colour while it is being picked (softEntry). */
export const softArrow = (id: string, f: (a: RmArrow) => void) => soft(S => { const a = S.roadmap?.arrows?.find(x => x.id === id); if (a) f(a) });
export const deleteArrow = (id: string) => mutate(S => { const r = rm(S); if (r.arrows) { r.arrows = r.arrows.filter(a => a.id !== id); if (!r.arrows.length) delete r.arrows } });
/** Links the entry to plan ids (none: roadmap-only again), keeping what it shows now as its own dates and the linked
 * name as `was`, so it still says what it was if its items go. */
export function linkEntry(id: string, ids: string[], decOn: boolean) {
  // A decision links only while you may see the Decision log: the marker would show its title and state.
  if (!decOn && ids.length && store.get().plan.S.roadmap?.entries.find(x => x.id === id)?.kind === 'dec') { toast('Turn on the Decision log to link a decision.'); return }
  mutate((S, C) => {
    const e = entry(S, id), l = e && lane(S, e.lane);
    if (!e || !l) return;
    const was = showEntry(S, C, e, l.color, decOn);
    if (ids.length) {
      e.links = [...new Set(ids)];
      const now = showEntry(S, C, e, l.color, decOn);
      if (now.a !== null) { e.start = isoDay(now.a); if (e.kind === 'bar') e.end = isoDay(now.b ?? now.a) }
      e.was = now.label;
      delete e.team; delete e.ref; delete e.xs; delete e.dec;
    } else {
      if (!e.label) e.label = was.label;
      delete e.links; delete e.was;
      if (e.kind === 'dec') e.dec = was.state === 'decided' ? 'decided' : 'open';
      if (e.kind === 'ext') e.xs = 'pending';
    }
  });
}
/** Deletes an entry and its arrows; the toast's Undo puts them back (in its lane, or the first if that lane went too). */
export function deleteEntry(id: string) {
  const { S, C } = store.get().plan, r0 = S.roadmap, all = r0?.entries ?? [], e = all.find(x => x.id === id);
  if (!e) return;
  // Its name as the chart shows it: a linked one's is its plan item's.
  const name = showEntry(S, C, e, '', planModOn('decisions')).label.trim();
  const cut = cutEntry(store.get().cur?.id ?? '', all.map(x => x.id), [id], (r0?.arrows ?? []).filter(a => a.from === id || a.to === id));
  mutate(S => { const r = rm(S); r.entries = r.entries.filter(x => x.id !== id); dropArrows(r, new Set([id])) });
  if (rmEdit.get() === id) rmEdit.set(null);
  toast(`Deleted ${name || 'the ' + RM_KINDS[e.kind].toLowerCase()}`, { label: 'Undo', run: onThisPlan(() => {
    const now = store.get().plan.S.roadmap, lane = now?.lanes.find(l => l.id === e.lane) ?? now?.lanes[0];
    if (now?.entries.some(x => x.id === id)) { toast('That entry is already back.'); return }
    if (!lane) { toast('The roadmap has no lanes now, so the entry can\'t go back.'); return }
    mutate(S => {
      const r = rm(S);
      putIn(r.entries, { ...e, lane: lane.id }, cut.order);
      putArrows(r, cut.links);
    });
    if (lane.id !== e.lane) toast(`Its lane is gone, so it went to ${lane.name.trim() || 'Untitled'}.`);
  }) });
}
/** A copy of an entry after it (#571), open in the editor: the same dates, look and links, a little lower when it was
 * placed by hand so the two don't lie on each other. Its arrows are not copied. */
export function duplicateEntry(id: string) {
  const copy = nid();
  const ok = mutate(S => {
    const r = rm(S), at = r.entries.findIndex(e => e.id === id), e = r.entries[at];
    if (!e || r.entries.length >= MAX_ENTRIES) return false;
    const c: RmEntry = { ...e, id: copy, ...(e.links ? { links: [...e.links] } : {}) };
    if (c.y !== undefined && c.kind !== 'line') c.y = Math.min(MAX_Y, c.y + 16);
    r.entries.splice(at + 1, 0, c);
    return true;
  });
  if (ok === false) { toast(`A roadmap holds at most ${MAX_ENTRIES} entries.`); return }
  if (ok) rmEdit.set(copy);
}
/** Build from the plan (#571): the plan's key dates and, when asked, its work as linked bars (rmFromPlan), added in one
 * Undo step. Only what the roadmap doesn't link to yet is added, so it also tops a roadmap up. Says what it added, what
 * it left out for having no date, and which open decisions still need their day set. */
export function buildFromPlan(o: { keys: boolean; bars: RmBars | null; dec: boolean }) {
  const { S: S0, C: C0 } = store.get().plan, b = rmFromPlan(S0, C0, o), n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const late = b.undated ? ` ${n(b.undated, 'item')} with no date yet ${b.undated === 1 ? 'was' : 'were'} left out.` : '';
  if (!b.entries.length) { toast(b.undated ? `Nothing to add:${late.replace(' left out', ' skipped')}` : 'The roadmap already has everything this adds from the plan.'); return }
  if (!mutate(S => { const r = rm(S); r.lanes = b.lanes; r.entries.push(...b.entries); return true })) return;
  const bars = b.entries.filter(e => e.kind === 'bar').length, keys = b.entries.length - bars;
  toast(`Added ${[bars ? n(bars, 'bar') : '', keys ? n(keys, 'key date') : ''].filter(Boolean).join(' and ')} from the plan.${late}${b.guessed ? ` ${n(b.guessed, 'open decision')} had no date: set when each is needed.` : ''}`);
}
/** Add to plan: a roadmap-only entry becomes a real plan item (a bar an objective), release or decision, in one Undo
 * step, and the entry links to it. */
export function addToPlan(id: string) {
  mutate(S => {
    const e = entry(S, id);
    if (!e || e.links || !linkable(e.kind)) return;
    const name = e.label.trim() || 'Untitled', pid = nid();
    if (e.kind === 'rel') S.releases.push({ id: pid, name, target: '', status: 'planned', notes: '', due: e.start });
    else if (e.kind === 'dec') (S.decisions ??= []).unshift({ id: pid, title: name, date: e.start, by: '', decision: '', why: '', options: '', status: e.dec === 'decided' ? 'decided' : 'proposed', items: [] });
    else S.items.push(rmItem(e, pid, name));
    e.links = [pid]; e.was = name; e.label = '';
    delete e.team; delete e.ref; delete e.xs; delete e.dec;
  });
}

// ------------------------------------------------------------------ the whole roadmap
/** The scale and the visible range (null fits the entries) are view state, like folding. */
export const setZoom = (z: RmZoom) => editView(S => { rmv(S).zoom = z });
export const setRange = (r: RmView['range']) => editView(S => { rmv(S).range = r });
/** The header's overall status; null follows the entries. */
export const setRag = (r: Rag | null) => mutate(S => { const x = rm(S); if (r) x.rag = r; else delete x.rag });

/** Prints the chart alone on a landscape page (roadmap.css), shrunk to the page's width when it's wider. */
export function printRoadmap() {
  const el = document.getElementById('rm-in');
  if (!el) return;
  // @page can't be scoped to a class, so the landscape page exists only while the roadmap prints.
  const page = document.createElement('style'); page.textContent = '@page{size:landscape}';
  const done = () => { page.remove(); el.style.zoom = ''; removeEventListener('afterprint', done) };
  el.style.zoom = String(Math.min(1, PW / el.scrollWidth));
  document.head.append(page); addEventListener('afterprint', done);
  print();
}

/** Downloads the roadmap as a PNG or SVG on a white page, as the light theme draws it. */
export async function exportRoadmap(kind: 'png' | 'svg') {
  const el = document.getElementById('rm-in');
  if (!el) { toast('Open the roadmap to export it.'); return }
  // The caption (plan, date, status) is in the picture though folded away on the page (.rm-cap), so its height is added.
  const cap = el.querySelector<HTMLElement>('.rm-cap'), w = Math.ceil(el.scrollWidth), h = Math.ceil(el.scrollHeight + (cap && !cap.offsetHeight ? cap.scrollHeight : 0));
  const look = { light: true, cls: 'rm-shot', bg: (rs: CSSStyleDeclaration) => rs.getPropertyValue('--paper'), prep: (c: HTMLElement) => { for (const x of c.querySelectorAll('.rm-act')) x.remove() } };
  const name = 'relyk-chains-' + fileSafe(store.get().plan.S.title) + '-roadmap';
  if (kind === 'svg') { download(name + '.svg', new Blob([plainSvg(el, look)], { type: 'image/svg+xml' }), 'image/svg+xml'); return }
  const s = pngScale(w, h), img = s === null ? null : await svgImage(snapSvg(el, w, h, look)), blob = img && s !== null ? await slice(img, [[0, w]], 0, h, s) : null;
  if (!blob) { toast.err("Couldn't draw the roadmap as an image. Narrow the range or fold lanes, then try again."); return }
  download(name + '.png', blob, 'image/png');
}
