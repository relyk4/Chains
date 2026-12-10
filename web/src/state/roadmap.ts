// The High-level roadmap (#397): the plan's optional `roadmap`, changed through mutate() (soft() while typing), so
// Undo, autosave, versions and the change log see it. Its module (server/modules.ts) has no paths of its own: while
// it is off the page hides the roadmap and the plan keeps it as it is. Model: model/roadmap.ts, roadmapView.ts.
import { isoDay } from '../../../shared/dates';
import { dn, mk, nid } from '../model/core';
import { laneColor, MAX_ENTRIES, MAX_LANES, RM_KINDS } from '../model/roadmap';
import { showEntry } from '../model/roadmapView';
import type { Rag } from '../model/report';
import type { Plan, RmEntry, RmKind, RmLane, RmView, RmZoom, Roadmap } from '../model/types';
import { download, fileSafe } from './api';
import { cell } from './cell';
import { pngScale, PW, slice, snapSvg, svgImage } from './mapExport';
import { usePlanModOn } from './planModules';
import { editView, mutate, onThisPlan, setView, soft, store, toast } from './store';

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
export const typeLane = (id: string, name: string) => soft(S => { const l = lane(S, id); if (l) l.name = name });
export function setLane(id: string, f: (l: RmLane) => void) { mutate(S => { const l = lane(S, id); if (l) f(l) }) }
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
/** Deletes a lane and its entries; the toast's Undo puts them back where they were. */
export function deleteLane(id: string) {
  const r0 = store.get().plan.S.roadmap, at = r0?.lanes.findIndex(x => x.id === id) ?? -1, l = r0?.lanes[at];
  if (!r0 || !l) return;
  const es = r0.entries.filter(e => e.lane === id);
  mutate(S => { const r = rm(S); r.lanes = r.lanes.filter(x => x.id !== id); r.entries = r.entries.filter(e => e.lane !== id) });
  if (laneEdit.get() === id) laneEdit.set('');
  toast(`Deleted the lane ${l.name.trim() || 'Untitled'}${es.length ? ' and its entries' : ''}`, { label: 'Undo', run: onThisPlan(() => mutate(S => {
    const r = rm(S);
    if (r.lanes.some(x => x.id === id)) return;
    r.lanes.splice(Math.min(at, r.lanes.length), 0, l);
    r.entries.push(...es.filter(e => !r.entries.some(x => x.id === e.id)));
  })) });
}

// ------------------------------------------------------------------ entries
/** A new roadmap-only entry of `kind` in the lane (else the first, made if there is none), dated from today; it opens
 * in the editor. */
export function addEntry(kind: RmKind, laneId?: string) {
  const id = nid(), d = day();
  const ok = mutate(S => {
    const r = rm(S);
    if (r.entries.length >= MAX_ENTRIES) return false;
    if (!r.lanes.length) r.lanes.push({ id: nid(), name: 'New lane', color: laneColor(0) });
    const l = r.lanes.find(x => x.id === laneId) ?? r.lanes[0]!;
    const e: RmEntry = { id, lane: l.id, kind, label: kind === 'bar' ? 'New bar' : 'New ' + RM_KINDS[kind].toLowerCase(), start: d, end: kind === 'bar' ? plus(d, 27) : '' };
    if (kind === 'bar') e.color = l.color;
    if (kind === 'ext') e.xs = 'pending';
    if (kind === 'dec') e.dec = 'open';
    r.entries.push(e);
    return true;
  });
  if (ok === false) { toast(`A roadmap holds at most ${MAX_ENTRIES} entries.`); return }
  if (ok) rmEdit.set(id);
}
/** A text field typed straight into the entry: one Undo step per visit. */
export type RmText = 'label' | 'team' | 'ref' | 'from';
export const typeEntry = (id: string, f: RmText, v: string) => soft(S => { const e = entry(S, id); if (e) { if (v || f === 'label') e[f] = v; else delete e[f] } });
export function setEntry(id: string, f: (e: RmEntry, S: Plan) => void) { mutate(S => { const e = entry(S, id); if (e) f(e, S) }) }
/** A roadmap-only entry's dates moved (by = both ends, a drag or an arrow key) or one end moved (a resize); a bar's
 * end never goes before its start. */
export function shiftEntry(id: string, da: number, db: number) {
  if (!da && !db) return;
  setEntry(id, e => {
    if (e.links) return;
    const s = plus(e.start, da), t = e.kind === 'bar' ? plus(e.end || e.start, db) : '';
    if (t && t < s) return;
    e.start = s; e.end = t;
  });
}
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
/** Deletes an entry; the toast's Undo puts it back (in its lane, or the first if that lane went too). */
export function deleteEntry(id: string) {
  const all = store.get().plan.S.roadmap?.entries ?? [], at = all.findIndex(x => x.id === id), e = all[at];
  if (!e) return;
  mutate(S => { const r = rm(S); r.entries = r.entries.filter(x => x.id !== id) });
  if (rmEdit.get() === id) rmEdit.set(null);
  toast(`Deleted ${e.label.trim() || 'the entry'}`, { label: 'Undo', run: onThisPlan(() => mutate(S => {
    const r = rm(S), lane = r.lanes.find(l => l.id === e.lane) ?? r.lanes[0];
    if (!lane || r.entries.some(x => x.id === id)) return;
    r.entries.splice(Math.min(at, r.entries.length), 0, { ...e, lane: lane.id });
  })) });
}
/** Add to plan: a roadmap-only entry becomes a real plan item (a bar an objective), release or decision, in one Undo
 * step, and the entry links to it. */
export function addToPlan(id: string) {
  mutate(S => {
    const e = entry(S, id);
    if (!e || e.links) return;
    const name = e.label.trim() || 'Untitled', pid = nid();
    if (e.kind === 'rel') S.releases.push({ id: pid, name, target: '', status: 'planned', notes: '', due: e.start });
    else if (e.kind === 'dec') (S.decisions ??= []).unshift({ id: pid, title: name, date: e.start, by: '', decision: '', why: '', options: '', status: e.dec === 'decided' ? 'decided' : 'proposed', items: [] });
    else {
      const it = mk(pid, e.kind === 'bar' ? 'obj' : e.kind, null, name);
      if (e.kind === 'ms') it.due = e.start;
      if (e.kind === 'ext') { it.status = e.xs ?? 'pending'; it.team = e.team ?? ''; it.ref = e.ref ?? ''; it.due = e.start }
      S.items.push(it);
    }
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
  const w = Math.ceil(el.scrollWidth), h = Math.ceil(el.scrollHeight);
  const svg = snapSvg(el, w, h, { light: true, cls: 'rm-shot', bg: rs => rs.getPropertyValue('--paper'), prep: c => { for (const x of c.querySelectorAll('.rm-act')) x.remove() } });
  const name = 'relyk-chains-' + fileSafe(store.get().plan.S.title) + '-roadmap';
  if (kind === 'svg') { download(name + '.svg', new Blob([svg], { type: 'image/svg+xml' }), 'image/svg+xml'); return }
  const s = pngScale(w, h), img = s === null ? null : await svgImage(svg), blob = img && s !== null ? await slice(img, [[0, w]], 0, h, s) : null;
  if (!blob) { toast("Couldn't draw the roadmap as an image. Narrow the range or fold lanes, then try again."); return }
  download(name + '.png', blob, 'image/png');
}
