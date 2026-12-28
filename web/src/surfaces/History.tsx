// The History panel (history.js) and Save version (wiring.js verOpen, #vdl): the change log and the saved versions of the
// open plan, restore and download a version, and name the current point. div#hp is always there; it has content only
// while v.histOpen, when App wraps it and its width handle in the History landmark.
import { useEffect, useRef, useState } from 'react';
import { KIND } from '../model/core';
import { fileSafe } from '../model/fileName';
import { TYPE_KEY } from '../model/history';
import { linksText } from '../model/textLinks';
import { api, ApiError, download } from '../state/api';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore, useView } from '../state/hooks';
import { conflict, dtFmt, flush, restored, setView, store, toast, toastWithBack, versionSaved } from '../state/store';
import { useBack } from '../ui/back';
import { PanelHeader, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { compared, compareWith, stopCompare } from '../state/baseline';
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
  const { S, C } = usePlan(), say = (t: string) => linksText(t, S, C) || 'empty';
  const arrow = (c.old || c.new) && !bare.includes(c.field);
  return <>{c.field + (arrow ? ' ' : '')}{arrow ? <><span className="hold">{say(c.old)}</span>{' '}<Ico n="chev-right" c="harr" />{' '}<span className="hnew">{say(c.new)}</span></> : null}</>;
}

function Versions({ vs, reload }: { vs: Version[]; reload: () => void }) {
  const [armed, setArmed] = useState<number | null>(null), t = useRef<ReturnType<typeof setTimeout>>(undefined), edit = useCanEdit();
  const base = compared.use()?.meta.vid;
  useEffect(() => () => clearTimeout(t.current), []);
  const restore = async (id: number, ts: number) => {
    if (armed !== id) { setArmed(id); clearTimeout(t.current); t.current = setTimeout(() => setArmed(null), 3500); return }
    setArmed(null); await flush();
    try { const r = await api<{ data: unknown; rev: number }>('POST', planUrl('restore'), { version_id: id, when: dtFmt(ts) }); restored(r.data, r.rev); reload(); toast('Version restored. The plan before the restore is kept as a version too.') }
    catch (e) { toast.err('Restore failed: ' + (e as Error).message) }
  };
  const dl = async (id: number) => {
    try { const v = await api<{ id: number; data: unknown }>('GET', planUrl('versions/' + id)); download(`relyk-chains-${fileSafe(store.get().plan.S.title)}-version-${v.id}.json`, JSON.stringify(v.data, null, 1)) }
    catch (e) { toast.err((e as Error).message) }
  };
  if (!vs.length) return <p className="muted">No saved versions yet.{edit ? ' Use Save version to name a point you can come back to.' : ''}</p>;
  return <>{vs.map((v, i) => <div key={v.id} className="hv">
    <div><b>{v.note || 'Autosaved edits'}</b>{i === 0 ? <>{' '}<span className="chip ok">Current</span></> : null}</div>
    <div className="muted">{`${v.user || ''} · ${dtFmt(v.ts)} · ${v.nchanges} ${v.nchanges === 1 ? 'change' : 'changes'}`}</div>
    <div className="btns">{i === 0 || !edit ? null : <button className="btn sm" data-restore={v.id} data-armed={armed === v.id ? '1' : undefined} onClick={() => restore(v.id, v.ts)}><Ico n="undo" />{armed === v.id ? 'Click again to restore' : 'Restore'}</button>}<button className="btn sm" data-vdl={v.id} onClick={() => dl(v.id)}><Ico n="download" />Download</button>{i === 0 ? null : base === v.id
      ? <Tip tip="Turn the comparison off"><button className="btn sm" data-cmp={v.id} aria-pressed onClick={stopCompare}><Ico n="swap" />Comparing</button></Tip>
      : <Tip tip="Show what changed since this version on the map, Grid and Gantt"><button className="btn sm" data-cmp={v.id} aria-pressed={false} onClick={() => void compareWith({ vid: v.id, note: v.note, ts: v.ts })}><Ico n="swap" />Compare</button></Tip>}</div>
  </div>)}</>;
}

/** A change's kind as the page names it: "External item" for external, "Roadmap lane" for roadmap lane. */
const typeSay = (t: string) => Object.hasOwn(TYPE_KEY, t) ? KIND[TYPE_KEY[t]!] : t.charAt(0).toUpperCase() + t.slice(1);
function Changes({ cs, more, older }: { cs: Change[]; more: boolean; older: () => void }) {
  const { C } = usePlan();
  if (!cs.length) return <p className="muted">No changes recorded yet.</p>;
  return <>{cs.map(c => <div key={c.id} className="hc" tabIndex={-1}>
    <div className="hcm"><b>{c.user || ''}</b>{' '}<span className="muted">{dtFmt(c.ts)}</span></div>
    <div>{c.item_type && c.item_type !== 'plan' ? <><span className="muted">{typeSay(c.item_type)}</span>{' · '}</> : null}{C.map[c.item_id] ? <button className="lnk inl" data-go={c.item_id} onClick={() => go(c.item_id)}>{c.item_name}</button> : <b>{c.item_name}</b>}{': '}<Delta c={c} /></div>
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
    : <Changes cs={list.cs} more={list.more} older={() => { const n = list.cs.length; void load(list.cs[n - 1]!.id).then(() => setTimeout(() => { if (document.activeElement === document.body) document.querySelectorAll<HTMLElement>('#hpl .hc')[n]?.focus() })) }} />}</div>;
}

const close = () => { setView({ histOpen: false }); document.getElementById('hist-btn')?.focus() };
export function History() {
  const open = useView().histOpen, t = tab.use(), edit = useCanEdit(), ref = useRef<HTMLDivElement>(null);
  // Its button is far from it in Tab order, so opening moves focus into the panel; the next Tab is Close (#623).
  useEffect(() => { if (open) ref.current!.focus({ preventScroll: true }) }, [open]);
  return <div id="hp" ref={ref} tabIndex={-1} className={'panel aux' + (open ? ' open' : '')}>{open ? <>
    <PanelHeader title="History" close={{ label: 'Close history', 'data-hp': 'close', onClick: close }} />
    <p className="dsay">Every save is recorded. Autosaves from one person within two minutes are grouped into one version.</p>
    <div className="btns"><Segmented aria-label="Show" attr="data-ht" value={t} onPick={tab.set} choices={[{ v: 'changes', label: 'Change log' }, { v: 'versions', label: 'Versions' }]} /><span className="grow"></span>{edit ? <Tip tip="Name this point so you can find it here and restore it later"><button className="btn" id="ver-btn" onClick={verOpen}><Ico n="history" />Save version</button></Tip> : null}</div>
    <HistList />
  </> : null}</div>;
}
/** Esc on the page closes History first when no editor is open (sizes.js keydown). */
export function escHistory() { const v = store.get().v; if (!v.histOpen || v.sel || v.selRel || v.calOpen) return false; close(); return true }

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
      const r = await api<{ rev: number }>('POST', planUrl('versions'), { note, base_rev: store.get().cur!.rev }); versionSaved(r.rev); vdl.set(false); toastWithBack('Version saved: ' + note + '.');
      if (store.get().v.histOpen) { tab.set('versions'); reloadHist(); setTimeout(() => document.getElementById('ver-btn')?.focus()) }
    } catch (e) { const err = e as ApiError; if (err.status === 409) { vdl.set(false); conflict(err.body) } else toast.err('Could not save the version: ' + err.message) }
    finally { setBusy(false) }
  };
  return <DialogShell open={open} onClose={() => vdl.set(false)} ovId="vdl" labelledBy="vdh" dismiss="form" dirty={dirty} onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
          <h2 id="vdh">Save a named version</h2><p>Name this point so you can find it in History and restore it later.</p>
          <label className="field">Version name<input id="vdn" ref={ref} maxLength={200} onChange={e => setDirty(!!e.target.value)} placeholder="e.g. Baseline after PI planning" onKeyDown={e => { if (e.key === 'Enter') void save() }} /></label>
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
