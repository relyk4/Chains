// The Dependency map section of an item's page (#754): the plan's map, drawn by its own code (mapLayout.tsx) as when the
// item is selected, but only its linked rows and with no Work breakdown column. The line pointed at here and its row under
// Linked tickets light up together (litLink).
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent as RPointerEvent } from 'react';
import type { Computed, Item, Link, Plan } from '../model/types';
import { itemRows, MAP_MORE, MAP_ROWS } from '../model/itemMap';
import { useCanEdit, useStore } from '../state/hooks';
import { edLk, go } from '../state/items';
import { itemZ, linkOpens, litLink, mapWhole, openSec, setMapWhole } from '../state/itemPage';
import { leaveItemPage, openItemPage } from '../state/itemRoute';
import { useSizes } from '../state/sizes';
import { setView, zClamp, ZMAX, ZMIN } from '../state/store';
import { useRaidFlags } from '../state/raid';
import { Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import type { PageItem } from './itemSections';
import { dragClick, installItemMap } from './mapDrag';
import { keyW, layoutMap, mapDraw, mapPre, mapRoutes, type Geo, type LinkV } from './mapLayout';

const VIEWS = [{ v: 'near', label: 'Direct links' }, { v: 'whole', label: 'Whole chain' }] as const;
const NO_OUT: ReadonlyMap<string, string> = new Map();

export function mapSay({ S, C, it }: { S: Plan; C: Computed; it: Item }) {
  const { up, down } = itemRows(S, C, it, false, MAP_ROWS);
  return up || down ? `${up} upstream · ${down} downstream` : '';
}

const keyOf = (e: { target: EventTarget }) => (e.target as Element).closest('[data-lkey]')?.getAttribute('data-lkey') ?? null;
/** Lights the link whose row or line is pointed at or focused; spread on the element that holds them. */
export const litOn = {
  onPointerOver: (e: RPointerEvent) => { litLink.set(keyOf(e)) }, onPointerLeave: () => { litLink.set(null) },
  onFocus: (e: FocusEvent) => { litLink.set(keyOf(e)) }, onBlur: () => { litLink.set(null) },
};
/** A link set on a feature is a line to each of its tasks here (data-lkm), and one row, by the feature, in the list. */
const marks = (k: string) => `[data-lkey="${k}"],[data-lkm="${k}"]`;
function useLit() {
  const lit = litLink.use();
  useEffect(() => {
    if (!lit) return;
    // A feature's page lists what its tasks are linked to by feature (data-lkf): such a row lights all its lines, a line its row.
    const all = (q: string) => [...document.querySelectorAll(`#itemp :is(${q})`)], own = all(`${marks(lit)},[data-lkf="${lit}"]`);
    const els = [...own, ...own.flatMap(e => { const f = e.getAttribute('data-lkf'); return f && f !== lit ? all(`.irow[data-lkey="${f}"]`) : [] })]; for (const e of els) e.classList.add('lit');
    return () => { for (const e of els) e.classList.remove('lit') };
  }, [lit]);
}

/** Opens the link of item n on l under Linked tickets, where it can be edited: on the page of the item that waits (at:
 * the page open). */
function openLink(at: string, n: Item, l: Link, k: string) {
  edLk.add(n.id + '>' + l.id); openSec('links', true); linkOpens.set(linkOpens.get() + 1);
  const row = () => document.querySelector<HTMLElement>(`#itp-b-links :is(${marks(k)})`);
  const show = () => { const r = row(); if (!r) return; r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); (r.querySelector<HTMLElement>('.dlk') ?? r.querySelector<HTMLElement>('a'))?.focus({ preventScroll: true }) };
  requestAnimationFrame(() => { if (n.id === at || row()?.querySelector('.dlk')) { show(); return } openItemPage(n.id); requestAnimationFrame(show) });
}

export function ItemMap({ S, C, it }: PageItem) {
  const whole = mapWhole.use(), [max, setMax] = useState(MAP_ROWS), z = itemZ.use();
  const p = useMemo(() => itemRows(S, C, it, whole, max), [S, C, it, whole, max]), linked = p.up + p.down > 0;
  useLit();
  const zoom = (d: number) => { itemZ.set(zClamp(Math.round((itemZ.get() + d) * 10) / 10)) };
  return <div className="itp-map">
    <div className="itp-mapt">
      {linked ? <Segmented attr="data-imap" aria-label="Show" choices={VIEWS} value={whole ? 'whole' : 'near'} onPick={v => setMapWhole(v === 'whole')} /> : null}
      {p.rows.length ? <div className="seg" role="group" aria-label="Zoom">
        <Tip tip="Zoom out"><button id="itp-zout" aria-label="Zoom out" disabled={z <= ZMIN + 1e-3} onClick={() => zoom(-.1)}><Ico n="zoom-out" /></button></Tip>
        <Tip tip="Back to 100%"><button id="itp-z100" onClick={() => itemZ.set(1)}>{`${Math.round(z * 100)}%`}</button></Tip>
        <Tip tip="Zoom in"><button id="itp-zin" aria-label="Zoom in" disabled={z >= ZMAX - 1e-3} onClick={() => zoom(.1)}><Ico n="zoom-in" /></button></Tip></div> : null}
      <span className="grow"></span>
      <button className="btn sm quiet" id="itp-openmap" onClick={() => leaveItemPage(false, () => { setView({ view: 'map' }); go(it.id) })}><Ico n="map" />Open on the map</button>
    </div>
    {p.rows.length ? <Chart S={S} C={C} it={it} rows={p.rows} steps={p.steps} z={z} /> : null}
    {p.more ? <div className="btns"><button className="btn sm" id="itp-maprows" onClick={() => setMax(max + MAP_MORE)}>{`+ ${p.more} more ${p.more === 1 ? 'row' : 'rows'} · Show ${p.more > MAP_MORE ? MAP_MORE + ' more' : 'all'}`}</button></div> : null}
    {!p.rows.length ? <p className="muted">No tasks yet, so there is nothing to draw.</p>
      : linked ? null : <p className="muted">{it.type === 'obj' ? 'Nothing outside it is linked to its tasks yet.' : 'No links yet. Add one below, or open the map.'}</p>}
  </div>;
}

function Chart({ S, C, it, rows, steps, z }: { S: Plan; C: Computed; it: Item; rows: Item[]; steps: number[]; z: number }) {
  const box = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), geo = useRef<Geo | null>(null), [W, setW] = useState(0), edit = useCanEdit(), [nonce, redraw] = useReducer((n: number) => n + 1, 0), sz = useSizes(), oo = useStore(s => s.plan.oo) ?? NO_OUT;
  const rf = useRaidFlags(), xr = useStore(s => s.cur?.xrefs), kw = useMemo(() => keyW(S.taskLabel, C), [S.taskLabel, C]);
  // The map's own stages (Map.tsx), as with the item selected: routing, the costly one, reruns only when its key changes.
  const pre = useMemo(() => {
    const v: LinkV = { sel: it.id, selRel: null, focus: null, flt: { hide: [], compact: false }, prioRows: true, linesOn: false, tagsOn: false, mapZ: z, ro: true };
    return mapPre(S, { ...C, fs: null, hr: null }, v, sz, W || 700, kw, oo, { rows, steps });
  }, [S, C, it.id, z, sz, W, kw, oo, rows, steps]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on pre.key: any pre with that key routes the same
  const routes = useMemo(() => mapRoutes(pre), [pre.key]), stage = useMemo(() => mapDraw(pre, routes), [pre, routes]);
  const lay = useMemo(() => layoutMap(stage, { critOn: false, msel: [], rf, xr, ro: !edit }, null), [stage, rf, xr, edit]);
  useLayoutEffect(() => {
    const b = box.current!, fit = () => setW(b.clientWidth), ro = new ResizeObserver(fit); fit(); ro.observe(b);
    return () => ro.disconnect();
  }, []);
  // The map's own drags and link drawing (mapDrag.ts); redraw remounts the drawing, dropping a drag's changes to it.
  useEffect(() => {
    if (!edit) return;
    const b = box.current!;
    return installItemMap({ board: b, grid: () => grid.current!, geo: () => geo.current!, redraw, post: f => { requestAnimationFrame(f) }, item: { hs: { get: () => b.scrollLeft, set: x => { b.scrollLeft = Math.max(0, Math.min(b.scrollWidth - b.clientWidth, x)) } }, z: itemZ.get } });
  }, [edit]);
  // A zoom keeps the point under the pointer, else the middle, where it was; at first the item itself is brought into view.
  const at = useRef<{ z: number; x: number } | null>(null), cx = useRef<number | null>(null);
  useLayoutEffect(() => {
    // As in Map.tsx, the header is measured: a step's count wraps in a narrow column.
    const g = grid.current!, HH = g.querySelector<HTMLElement>('.hdr')!.offsetHeight || lay.geo.HH; g.querySelector<HTMLElement>('.chart')!.style.top = HH + 'px';
    geo.current = { ...lay.geo, HH }; const b = box.current!, p = at.current;
    if (p && p.z !== z) { const a = cx.current ?? b.clientWidth / 2; b.scrollLeft = (p.x + a) * z / p.z - a } else if (!p && W) b.scrollLeft = Math.max(0, (lay.geo.pt[it.id]?.l ?? 0) - 40);
    cx.current = null; if (W) at.current = { z, x: b.scrollLeft };
  }, [lay, z, W, it.id]);
  useEffect(() => {
    const b = box.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); if (e.buttons) return; cx.current = e.clientX - b.getBoundingClientRect().left;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1); itemZ.set(zClamp(itemZ.get() * 2 ** (-Math.max(-25, Math.min(25, dy)) / 100)));
    };
    const scroll = () => { if (at.current) at.current.x = b.scrollLeft };
    b.addEventListener('wheel', wheel, { passive: false }); b.addEventListener('scroll', scroll);
    return () => { b.removeEventListener('wheel', wheel); b.removeEventListener('scroll', scroll) };
  }, []);
  const act = (e: MouseEvent | KeyboardEvent) => {
    const t = e.target as Element, h = t.closest<SVGElement>('.mhit'), g = h && geo.current?.lines[+h.dataset.li!];
    if (g) { openLink(it.id, g.n, g.l, h.dataset.lkey!); return true }
    const b = t.closest<HTMLElement>('.chart [data-id]'); if (!b || b.dataset.id === it.id) return false;
    openItemPage(b.dataset.id!); return true;
  };
  // Dragging the empty chart pans it.
  const pan = useRef<{ x: number; l: number } | null>(null), panned = useRef(false);
  return <div className={edit ? 'board itm move' : 'board itm'} ref={box} {...litOn}
    onClick={e => { if (dragClick()) return; if (panned.current) { panned.current = false; return } act(e) }}
    onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && act(e)) e.preventDefault() }}
    onPointerDown={e => { panned.current = false; if (e.button === 0 && e.pointerType !== 'touch' && !(e.target as Element).closest('[data-id],.mhit,.lkh')) pan.current = { x: e.clientX, l: box.current!.scrollLeft } }}
    onPointerMove={e => { const p = pan.current; if (!p) return; const dx = e.clientX - p.x; if (!panned.current && Math.abs(dx) < 6) return; panned.current = true; e.currentTarget.setPointerCapture(e.pointerId); box.current!.scrollLeft = p.l - dx }}
    onPointerUp={() => { pan.current = null }} onPointerCancel={() => { pan.current = null }}>
    <div key={nonce} ref={grid} className={lay.cls} style={lay.style}>{lay.body}</div>
  </div>;
}
