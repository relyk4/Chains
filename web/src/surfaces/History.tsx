// The History panel (history.js) and Save version (wiring.js verOpen, #vdl): the change log and the saved versions of the
// open plan, restore and download a version, and name the current point. aside#hp is always there; it has content only
// while v.histOpen.
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, download, fileSafe } from '../state/api';
import { cell } from '../state/cell';
import { usePlan, useStore, useView } from '../state/hooks';
import { conflict, dtFmt, flush, restored, setView, store, toast, versionSaved } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { go } from '../state/items';
import { Tip } from '../ui/Tip';

interface Version { id: number; note: string; user: string; ts: number; nchanges: number }
interface Change { id: number; user: string; ts: number; item_id: string; item_type: string; item_name: string; field: string; old: string; new: string }

const tab = cell<'changes' | 'versions'>('changes');
/** Bumped to reload the open list (after a send to a tracker, a version saved). */
const reloads = cell(0);
export const reloadHist = () => reloads.set(reloads.get() + 1);
const vdl = cell(false);
/** Save version: needs the server, which the React page always has. */
const verOpen = () => vdl.set(true);
const planUrl = (p: string) => `/api/plans/${encodeURIComponent(store.get().cur!.id)}/${p}`;
const bare = ['Created', 'Deleted', 'Plan created'];

/** One change's "field old → new", shared with the item history. */
function Delta({ c }: { c: Change }) {
  const arrow = (c.old || c.new) && !bare.includes(c.field);
  return <>{c.field + (arrow ? ' ' : '')}{arrow ? <><span className="hold">{c.old || 'empty'}</span>{' '}<Ico n="chev-right" c="harr" />{' '}<span className="hnew">{c.new || 'empty'}</span></> : null}</>;
}

function Versions({ vs, reload }: { vs: Version[]; reload: () => void }) {
  const [armed, setArmed] = useState<number | null>(null), t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const restore = async (id: number) => {
    if (armed !== id) { setArmed(id); clearTimeout(t.current); t.current = setTimeout(() => setArmed(null), 3500); return }
    setArmed(null); await flush();
    try { const r = await api<{ data: unknown; rev: number }>('POST', planUrl('restore'), { version_id: id }); restored(r.data, r.rev); reload(); toast('Version restored. The plan before the restore is kept as a version too.') }
    catch (e) { toast('Restore failed: ' + (e as Error).message) }
  };
  const dl = async (id: number) => {
    try { const v = await api<{ id: number; data: unknown }>('GET', planUrl('versions/' + id)); download(`relyk-chains-${fileSafe(store.get().plan.S.title)}-version-${v.id}.json`, JSON.stringify(v.data, null, 1)) }
    catch (e) { toast((e as Error).message) }
  };
  if (!vs.length) return <p className="muted">No saved versions yet. Use Save version to name a point you can come back to.</p>;
  return <>{vs.map((v, i) => <div key={v.id} className="hv">
    <div><b>{v.note || 'Autosaved edits'}</b>{i === 0 ? <>{' '}<span className="chip ok">Current</span></> : null}</div>
    <div className="muted">{`${v.user || ''} · ${dtFmt(v.ts)} · ${v.nchanges} ${v.nchanges === 1 ? 'change' : 'changes'}`}</div>
    <div className="btns">{i === 0 ? null : <button className="btn sm" data-restore={v.id} data-armed={armed === v.id ? '1' : undefined} onClick={() => restore(v.id)}><Ico n="undo" />{armed === v.id ? 'Click again to restore' : 'Restore'}</button>}<button className="btn sm" data-vdl={v.id} onClick={() => dl(v.id)}><Ico n="download" />Download</button></div>
  </div>)}</>;
}

function Changes({ cs, more, older }: { cs: Change[]; more: boolean; older: () => void }) {
  const { C } = usePlan();
  if (!cs.length) return <p className="muted">No changes recorded yet.</p>;
  return <>{cs.map(c => <div key={c.id} className="hc">
    <div className="hcm"><b>{c.user || ''}</b>{' '}<span className="muted">{dtFmt(c.ts)}</span></div>
    <div>{c.item_type && c.item_type !== 'plan' ? <><span className="muted">{c.item_type}</span>{' '}</> : null}{C.map[c.item_id] ? <button className="lnk inl" data-go={c.item_id} onClick={() => go(c.item_id)}>{c.item_name}</button> : <b>{c.item_name}</b>}{': '}<Delta c={c} /></div>
  </div>)}{more ? <button className="btn hmore" data-hmore={cs[cs.length - 1]!.id} onClick={older}><Ico n="history" />Load older changes</button> : null}</>;
}

type List = { k: 'loading' } | { k: 'err'; msg: string } | { k: 'versions'; vs: Version[] } | { k: 'changes'; cs: Change[]; more: boolean };
function HistList() {
  const t = tab.use(), n = reloads.use(), cur = useStore(s => s.cur), [list, setList] = useState<List>({ k: 'loading' }), seq = useRef(0);
  const id = cur?.id, rev = cur?.rev, upd = cur?.updated;
  const load = async (before?: number) => {
    if (!store.get().cur) return;
    // Only the latest request may land: a slow reply for another plan or tab is dropped.
    const my = ++seq.current;
    try {
      if (tab.get() === 'versions') { const vs = await api<Version[]>('GET', planUrl('versions?limit=300')); if (my === seq.current) setList({ k: 'versions', vs }) }
      else {
        const cs = await api<Change[]>('GET', planUrl(`changes?limit=150${before ? `&before=${before}` : ''}`));
        if (my === seq.current) setList(l => ({ k: 'changes', cs: before && l.k === 'changes' ? [...l.cs, ...cs] : cs, more: cs.length === 150 }));
      }
    } catch (e) { if (my === seq.current) setList({ k: 'err', msg: (e as Error).message }) }
  };
  // Every save that changed something, a plan opened and a restore reload it, as store.js called loadHist().
  useEffect(() => {
    // Fetching: the list lands when the reply does, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const s = seq;
    return () => { s.current++ };
  }, [t, n, id, rev, upd]);
  return <div id="hpl">{list.k === 'loading' || list.k !== 'err' && list.k !== t ? <p className="muted">Loading…</p>
    : list.k === 'err' ? <p className="muted">{'Could not load history: ' + list.msg}</p>
    : list.k === 'versions' ? <Versions vs={list.vs} reload={() => load()} />
    : <Changes cs={list.cs} more={list.more} older={() => load(list.cs[list.cs.length - 1]!.id)} />}</div>;
}

const close = () => { setView({ histOpen: false }); document.getElementById('hist-btn')?.focus() };
export function History() {
  const open = useView().histOpen, t = tab.use();
  useOutsideClose(open);
  return <aside id="hp" className={'panel aux' + (open ? ' open' : '')} aria-label="History">{open ? <>
    <PanelHeader title="History" close={{ label: 'Close history', 'data-hp': 'close', onClick: close }} />
    <p className="dsay">Every save is recorded. Autosaves from one person within two minutes are grouped into one version.</p>
    <div className="btns"><Segmented aria-label="Show" attr="data-ht" value={t} onPick={tab.set} choices={[{ v: 'changes', label: 'Change log' }, { v: 'versions', label: 'Versions' }]} /><span className="grow"></span><Tip tip="Name this point so you can find it here and restore it later"><button className="btn" id="ver-btn" onClick={verOpen}><Ico n="history" />Save version</button></Tip></div>
    <HistList />
  </> : null}</aside>;
}
/** Esc on the page closes History first when no editor is open (sizes.js keydown). */
export function escHistory() { const v = store.get().v; if (!v.histOpen || v.sel || v.selRel || v.calOpen) return false; close(); return true }

// A click outside History closes it once that click has done its own job, unless the click opened or switched a panel
// (wiring.js outPress). Presses in a panel, its resize edge or a dialog, a press that moved and keyboard clicks keep it.
const inPanel = (t: Element) => !t.isConnected || !!t.closest('#dr,#hp,.drh,.ov,.lnh,.hsb');
function useOutsideClose(open: boolean) {
  useEffect(() => {
    if (!open) return;
    let press: { x: number; y: number } | null = null, timer: number | undefined;
    const sig = () => { const v = store.get().v; return [v.sel, v.selRel, v.calOpen, v.histOpen].join() };
    const down = (e: PointerEvent) => { press = e.button === 0 && e.isPrimary !== false && !inPanel(e.target as Element) ? { x: e.clientX, y: e.clientY } : null };
    const click = (e: MouseEvent) => {
      const p = press; press = null;
      if (!p || inPanel(e.target as Element) || Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 6) return;
      const k = sig(); clearTimeout(timer); timer = window.setTimeout(() => { if (sig() === k && store.get().v.histOpen) setView({ histOpen: false }) }, 0);
    };
    document.addEventListener('pointerdown', down, true); document.addEventListener('click', click, true);
    return () => { clearTimeout(timer); document.removeEventListener('pointerdown', down, true); document.removeEventListener('click', click, true) };
  }, [open]);
}

/** Save a named version (#vdl): flush, then POST with base_rev; a 409 opens the conflict dialog. */
export function SaveVersion() {
  const open = vdl.use(), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), ref = useRef<HTMLInputElement>(null), back = useBack(() => ref.current);
  if (!open && dirty) setDirty(false);
  // The dialog stays open until the version is saved, so a failure keeps the typed name.
  const save = async () => {
    if (busy) return;
    const note = ref.current!.value.trim() || 'Saved version'; setBusy(true);
    try {
      await flush();
      const r = await api<{ rev: number }>('POST', planUrl('versions'), { note, base_rev: store.get().cur!.rev }); versionSaved(r.rev); vdl.set(false); toast('Version saved: ' + note);
      if (store.get().v.histOpen) { tab.set('versions'); reloadHist(); setTimeout(() => document.getElementById('ver-btn')?.focus()) }
    } catch (e) { const err = e as ApiError; if (err.status === 409) { vdl.set(false); conflict(err.body) } else toast('Could not save the version: ' + err.message) }
    finally { setBusy(false) }
  };
  return <DialogShell open={open} onClose={() => vdl.set(false)} ovId="vdl" labelledBy="vdh" dismiss="form" dirty={dirty} onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
          <h2 id="vdh">Save a named version</h2><p>Name this point so you can find it in History and restore it later.</p>
          <label className="field">Version name<input id="vdn" ref={ref} onChange={e => setDirty(!!e.target.value)} placeholder="e.g. Baseline after PI planning" onKeyDown={e => { if (e.key === 'Enter') void save() }} /></label>
          <div className="btns"><button className="btn pri" id="vd-save" disabled={busy} onClick={() => void save()}>Save version</button><button className="btn" id="vd-close" onClick={() => vdl.set(false)}>Cancel</button></div>
  </DialogShell>;
}

const SAVE_STATE: Record<string, string> = { ok: 'Saved', saving: 'Saving…', pend: 'Unsaved changes', err: 'Not saved', conflict: 'Changed elsewhere', '': 'Saved' };
/**
 * The save state (docs/DESIGN.md, Save state): a dot left of History, its words as the tooltip and accessible name and,
 * read out, a live region inside it. A click opens what was saved when, the last change in the log and History.
 */
export function SaveDot() {
  const save = useStore(s => s.save), cur = useStore(s => s.cur), [last, setLast] = useState<Change | null | undefined | { err: string }>(undefined);
  const [open, setOpen] = useState(false);
  const say = save.tip || save.text;
  const onOpen = (o: boolean) => {
    setOpen(o);
    if (!o || !store.get().cur) return;
    setLast(undefined);
    api<Change[]>('GET', planUrl('changes?limit=1')).then(cs => setLast(cs[0] ?? null), (e: unknown) => setLast({ err: 'Could not load the change log: ' + (e as Error).message }));
  };
  const openHist = () => { setOpen(false); setView({ histOpen: true, sel: null, selRel: null, calOpen: false }) };
  return <Pop id="savep" className="menu savep" label="Save state" open={open} onOpenChange={onOpen}
    trigger={<Tip tip={say}><button id="save" className={'save' + (save.cls ? ' ' + save.cls : '')} aria-label={say} hidden={!save.text || !cur}><span className="vh" role="status">{save.text}</span>{save.cls === 'err' || save.cls === 'conflict' ? <span className="save-t" aria-hidden="true">Not saved</span> : null}</button></Tip>}>
    <p className="fh">{SAVE_STATE[save.cls] ?? 'Saved'}</p>
    <p className="savep-l">{save.tip || save.text}</p>
    <p className="fh">Last change</p>
    <p className="savep-l">{last === undefined ? 'Loading…' : last && 'err' in last ? <span className="ferr">{last.err}</span> : last ? <><b>{last.user || 'Someone'}</b>{` · ${dtFmt(last.ts)}`}<br />{last.item_name ? last.item_name + ': ' : ''}<Delta c={last} /></> : 'No changes recorded yet.'}</p>
    <button className="lnk bare accent savep-h" data-act="open-hist" onClick={openHist}><Ico n="history" />Open History</button>
  </Pop>;
}
