// The dependency map view: #board > #grid (map.js renderBoard, drawn by layoutMap), its interactions (mapDrag.ts),
// sideways scrolling, zoom anchoring, and redrawing when the board's width or the window's height changes.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { Hsb, hsFit, hsGet, hsSet, useHScroll } from '../state/hscroll';
import { tlBody, useSizes } from '../state/sizes';
import { setView, store } from '../state/store';
import { installMap, zAnchorTake } from './mapDrag';
import { keyW, layoutMap, mapDraw, mapPre, mapRoutes, type Geo } from './mapLayout';
import { heldRow } from '../ui/hold';
import type { Plan } from '../model/types';
import { tl } from './Timeline';
import { compared } from '../state/baseline';
import { useRaidFlags } from '../state/raid';

/** The board's width without the inset beside an open editor (map.css), so the layout doesn't change when it opens. */
const fullW = (b: HTMLElement) => b.clientWidth + (parseFloat(getComputedStyle(b).marginRight) || 0);
export function MapView({ hidden }: { hidden: boolean }) {
  const P = usePlan(), { S, C } = P, sz = useSizes();
  const sel = useStore(s => s.v.sel), selRel = useStore(s => s.v.selRel), focus = useStore(s => s.v.focus), flt = useStore(s => s.v.flt), prioRows = useStore(s => s.v.prioRows);
  const critOn = useStore(s => s.v.critOn), linesOn = useStore(s => s.v.linesOn), tagsOn = useStore(s => s.v.tagsOn), mapZ = useStore(s => s.v.mapZ), who = useStore(s => s.who), msel = useStore(s => s.v.msel), cmp = compared.use();
  const board = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), geo = useRef<Geo | null>(null);
  const [W, setW] = useState(0), [nonce, redraw] = useReducer((n: number) => n + 1, 0);
  const posts = useRef<(() => void)[]>([]);
  // Where things were at the last draw, for keeping the timeline's scroll and the zoom's anchor point.
  const last = useRef<{ z: number; tsl: number | null; tst: number; chartTop: number; chartLeft: number; LW: number; hdr: number; ids: readonly string[]; RH: number; S: Plan; cur: string | undefined; rev: number | undefined } | null>(null);
  const taskLabel = S.taskLabel, kw = useMemo(() => hidden ? 0 : keyW(taskLabel, C), [hidden, C, taskLabel]);
  const ro = !useCanEdit();
  // Redrawn only when what it reads changed; nonce is a redraw() call (the window's height moved the timeline's limit).
  // Routing and tag placement (the costly part) don't rerun for critOn or msel, which only restyle.
  const pre = useMemo(() => hidden ? null : mapPre(P.S, P.C, { sel, selRel, focus, flt, prioRows, linesOn, tagsOn, mapZ, who, ro }, sz, W || 960, kw, P.oo),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nonce isn't read: redraw() asks for a new layout
    [hidden, P, sel, selRel, focus, flt, prioRows, linesOn, tagsOn, mapZ, who, ro, sz, W, kw, nonce]);
  // Routes are kept while what they read (pre.key) is the same, as it mostly is after a selection (#325).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on pre.key: any pre with that key routes the same
  const routes = useMemo(() => pre && mapRoutes(pre), [pre?.key]);
  const stage = useMemo(() => pre && routes && mapDraw(pre, routes), [pre, routes]);
  // The baseline comparison (#335) and RAID flags are layers on top of the stage: they never rerun routing.
  const rf = useRaidFlags(), xr = useStore(s => s.cur?.xrefs), lay = useMemo(() => stage && layoutMap(stage, { critOn, msel, rf, xr, ro }, cmp), [stage, critOn, msel, rf, xr, ro, cmp]);

  useHScroll('map');
  // The first width comes from the board once it is laid out, before paint; the ResizeObserver below keeps it current.
  useLayoutEffect(() => { setW(fullW(board.current!)) }, []);
  useEffect(() => {
    const b = board.current!;
    const off = installMap({ board: b, grid: () => grid.current!, geo: () => geo.current!, redraw, post: f => { posts.current.push(f) } });
    // The map's layout depends on the board's width, the last one while it is hidden; the timeline's height limit on the window's height.
    const views = document.getElementById('views'), ro = new ResizeObserver(() => setW(w => fullW(b) || w));
    if (views) ro.observe(views);
    const onResize = () => { if (store.get().v.view === 'map' && geo.current && tlBody() !== geo.current.TB) redraw() };
    const onFs = () => { if (!document.fullscreenElement && store.get().v.full) setView({ full: false }) };
    addEventListener('resize', onResize); document.addEventListener('fullscreenchange', onFs);
    return () => { off(); ro.disconnect(); removeEventListener('resize', onResize); document.removeEventListener('fullscreenchange', onFs) };
  }, []);

  // The draw's geometry goes to the map's handlers here, with the sticky header's height measured into a copy (lay is
  // memoized, so it stays as drawn).
  useLayoutEffect(() => {
    const g = grid.current, b = board.current; if (!lay || !g || !b) return;
    const G = geo.current = { ...lay.geo }, chart = g.querySelector<HTMLElement>('.chart')!, prev = last.current;
    // The sticky header's height is measured once drawn: the timeline's own header wraps in a narrow window.
    const HH = g.querySelector<HTMLElement>('.hdr')!.offsetHeight || G.HH; G.HH = HH; chart.style.top = HH + 'px'; b.style.setProperty('--hh', HH + 'px');
    const ntl = g.querySelector<HTMLElement>('.tl .tlb');
    if (ntl) {
      if (prev && prev.tsl !== null && !tl.reset) ntl.scrollLeft = prev.tsl; else ntl.scrollLeft = Math.max(0, lay.tlTx - G.LW - (G.W - G.LW) / 2);
      ntl.scrollTop = prev?.tst ?? 0; tl.reset = false;
      if (ntl.offsetHeight) g.querySelector('.tlrz')?.setAttribute('aria-valuenow', String(ntl.offsetHeight));
    }
    // Not in the draw before the board's width is taken in: a narrower chart would cut the sideways place short.
    if (W || !b.clientWidth) hsFit('map');
    // Zoom keeps the map point under the pointer (or the visible middle) where it was; the labels and header stay put.
    const z = mapZ;
    if (prev && Math.abs(prev.z - z) > 1e-4) {
      const a = zAnchorTake(), r = b.getBoundingClientRect(), cx = a?.cx ?? r.left + r.width / 2, cy = a?.cy ?? (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
      const k = z / prev.z, ax = cx - r.left - b.clientLeft, ay = Math.max(cy, prev.hdr - scrollY), top = g.querySelector('.hdr')!.getBoundingClientRect().bottom;
      const xx = hsGet('map') + Math.max(ax, prev.LW) - prev.chartLeft, yy = ay - (prev.chartTop - scrollY);
      hsSet('map', chart.offsetLeft + xx * k - Math.max(ax, G.LW)); scrollBy(0, chart.getBoundingClientRect().top + yy * k - Math.max(ay, top));
    }
    // Someone else's change, or any made while the Map was away, leaves the first row in sight where it was, as in the long lists.
    const cur = store.get().cur;
    if (prev && prev.S !== P.S && prev.cur === cur?.id && prev.rev !== cur?.rev && prev.RH === G.RH && scrollY > 0) {
      const from = scrollY + g.querySelector('.hdr')!.getBoundingClientRect().bottom - prev.chartTop, k = Math.max(0, Math.floor(from / G.RH) - 3), now = new Map(G.ids.map((id, i) => [id, i]));
      const near = prev.ids.slice(k, k + Math.ceil(innerHeight / G.RH) + 4).map((id, i) => ({ id, index: k + i, start: (k + i) * G.RH, end: (k + i + 1) * G.RH }));
      const r = heldRow(near, from, id => now.get(id));
      if (r) scrollBy(0, chart.getBoundingClientRect().top + scrollY - prev.chartTop + (now.get(r.id)! - r.index) * G.RH);
    }
    const posted = posts.current; posts.current = []; for (const f of posted) f();
    const tb = g.querySelector<HTMLElement>('.tl .tlb');
    last.current = { z, tsl: tb ? tb.scrollLeft : null, tst: tb ? tb.scrollTop : 0, chartTop: chart.getBoundingClientRect().top + scrollY, chartLeft: chart.offsetLeft, LW: G.LW, hdr: g.querySelector('.hdr')!.getBoundingClientRect().bottom + scrollY, ids: G.ids, RH: G.RH, S: P.S, cur: cur?.id, rev: cur?.rev };
  });
  // The timeline box's scroll is the viewer's, kept across draws.
  useEffect(() => {
    const g = grid.current; if (!g) return;
    const onScroll = (e: Event) => { const t = e.target as HTMLElement; if (t.classList?.contains('tlb') && last.current) { last.current.tsl = t.scrollLeft; last.current.tst = t.scrollTop } };
    g.addEventListener('scroll', onScroll, true); return () => g.removeEventListener('scroll', onScroll, true);
  });

  return <div id="board" className="board" role="tabpanel" aria-labelledby="tab-map" hidden={hidden} ref={board}>
    <div id="grid" key={nonce} ref={grid} className={lay ? lay.cls : 'grid'} style={lay?.style}>{lay?.body}</div>
    <Hsb />
  </div>;
}
