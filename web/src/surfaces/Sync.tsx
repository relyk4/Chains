// A plan's live sync (sync.js): Plan settings > Live sync (LiveSync, mounted by the editor drawer), the Send changes
// dialog (#syd), and SyncRunner (mounted by App), which takes a newer cached pull on opening a plan and every minute.
// The server pulls and caches issues; the page runs them through the import's matcher (model/sync.ts). Never deletes.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { eq } from '../../../shared/eq';
import { okUrl, tkUrl } from '../model/core';
import { heldSay, onceSay, syncApply, syncGone, syncKeep, syncKept, syncPending, syncUpdated, type Change, type SyncKept, type SyncOnce, type SyncState } from '../model/sync';
import type { Plan } from '../model/types';
import { api, ApiError } from '../state/api';
import { cell } from '../state/cell';
import { usePlan, useStore } from '../state/hooks';
import { K, LS, SS } from '../state/prefs';
import { ago, canEdit, flush, isConflicted, mutate, store, toast } from '../state/store';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Skeleton } from '../ui/parts';
import { reloadHist } from './History';
import { Chip, type Intg } from './Integrations';
import { Tip } from '../ui/Tip';

type Pulled = SyncState & { records: NonNullable<SyncState['records']> };
/** GET api/integrations (null before it loads or when off), and the last pull for the open plan. */
const intg = cell<Intg | null>(null), last = cell<SyncState | null>(null);
/** What the pulls of plan pid had to say (#666), on show in Live sync; this browser remembers it, so it is still there
 * after a reload. The saved list is the truth: another tab may have changed it since this one read it. */
const kept = cell<SyncKept & { pid: string } | null>(null);
const keptLoad = (pid: string) => syncKept(LS.get(K.syncsay(pid)), store.get().plan.S.sync);
function keep(pid: string, n: SyncKept) {
  const any = n.holds.length || n.desc.length || n.kept.length;
  kept.set(any ? { pid, ...n } : null);
  if (any) LS.set(K.syncsay(pid), JSON.stringify(n)); else LS.del(K.syncsay(pid));
}
/** Dismiss on one sentence: takes away the keys it stood for, not ones another tab has added since. */
function keptDrop(pid: string, kind: keyof SyncOnce, shown: string[]) {
  const k = keptLoad(pid);
  if (k) keep(pid, { ...k, [kind]: k[kind].filter(x => !shown.includes(x)) }); else kept.set(null);
}
/** Send changes: what goes out, while the dialog is open. */
const out = cell<{ label: string; changes: Change[]; create: { item_id: string }[]; say: string[]; held: string[] } | null>(null);
let openSettings = () => {};

const tok = () => SS.get(K.intAdmin);
async function intLoad() {
  let v: Intg | null = null;
  if (store.get().server.up) try { v = await api<Intg>('GET', '/api/integrations', undefined, tok() ? { 'X-Admin-Token': tok() } : undefined) } catch { /* off or unreachable */ }
  intg.set(v); return v;
}
const syncUrl = (id: string, p = 'sync') => `/api/plans/${encodeURIComponent(id)}/${p}`;
const syncOn = () => { const S = store.get().plan.S, i = intg.get(); return !!(store.get().cur && S.sync?.int && i?.enabled && canEdit(store.get())) };
/** Only a pull of the plan's current integration and scope: one fetched before the scope changed is dropped. */
const syncFor = (st: SyncState) => { const s = store.get().plan.S.sync; return st.int === s?.int && st.scope === s?.scope };
/** Someone typing in a field outside a dialog: applying would change the plan under them. */
const busy = () => { const a = document.activeElement; return !!a && a.matches('input,textarea,select') && !a.closest('.ov') };

function syncRun(st: SyncState, manual: boolean) {
  last.set(st); if (!st.records) return;
  const p = st as Pulled, S = store.get().plan.S, before = JSON.stringify(S), T = JSON.parse(before) as Plan;
  const told = syncApply(T, p), pid = store.get().cur!.id, say = [...told.say, ...st.warnings ?? []].map(s => ' ' + s).join('');
  keep(pid, syncKeep(keptLoad(pid), st, told, manual));
  const gone = syncGone(T, p), gs = gone.length ? ` ${gone.length} ${gone.length === 1 ? 'item\'s ticket was' : 'items\' tickets were'} not in the pull (${gone.slice(0, 4).map(i => i.key).join(', ')}${gone.length > 4 ? '…' : ''}); ${gone.length === 1 ? 'it stays' : 'they stay'} in the plan.` : '';
  LS.set(K.syncseen(pid), String(st.ts));
  if (eq(T, S)) { if (manual) toast(`Up to date with ${st.label}.${gs}${say}`); return }
  const x = mutate(S => syncApply(S, p));
  if (!x) return;
  const upd = syncUpdated((JSON.parse(before) as Plan).items, store.get().plan.S.items), add = x.add.filter(i => i.key).length;
  toast(`From ${st.label}: ${add} added, ${upd} updated. Undo puts it back.${gs}${say}`);
}
async function syncCheck() {
  if (!intg.get()) await intLoad();
  if (!syncOn() || isConflicted() || !store.get().plan.S.sync!.scope) return;
  const pid = store.get().cur!.id; let st: SyncState;
  try { st = await api<SyncState>('GET', syncUrl(pid)) } catch { return }
  if (store.get().cur?.id !== pid || !syncFor(st)) return;
  last.set(st);
  if (st.ts && String(st.ts) !== LS.get(K.syncseen(pid)) && !busy()) syncRun(st, false);
}
async function syncNow() {
  await flush(); const pid = store.get().cur!.id;
  try {
    const st = await api<SyncState>('POST', syncUrl(pid), {}); if (store.get().cur?.id !== pid || !syncFor(st)) return;
    if (st.running) { last.set(st); toast('A sync of these issues is already running. Its result shows when it ends.'); return }
    syncRun(st, true);
  } catch (e) {
    const err = e as ApiError;
    if (err.body?.int && err.status !== 429) last.set(err.body as SyncState);
    toast(err.status === 429 ? err.message : 'Sync failed: ' + err.message);
  }
}
function pushOpen() {
  const st = last.get(); if (!st?.records) { toast('Sync first, so there is something to compare with.'); return }
  // The settings may have changed since this pull was fetched, so ask the loaded integration list.
  const p = intg.get()?.items.find(x => x.kind === st.int);
  if (!p?.can_write) { toast(`${st.label} is read only. An admin can allow writing in Settings > Integrations.`); return }
  const o = syncPending(store.get().plan.S, st as Pulled, p.can_create);
  if (!o.say.length) { toast(`Nothing to send: ${st.label} already matches this plan.${o.held.length ? ' ' + heldSay(o.held, st.label) : ''}`); return }
  out.set({ label: st.label, ...o });
}
async function send() {
  const o = out.get()!; out.set(null); await flush(); const pid = store.get().cur!.id;
  try {
    const r = await api<{ sent: number; created: { item_id: string; key: string; url?: string }[]; results: { ok: boolean; key?: string; field: string; error: string }[] }>('POST', syncUrl(pid, 'push'), { changes: o.changes, create: o.create });
    if (store.get().cur?.id === pid && r.created.length) mutate(S => { for (const c of r.created) { const it = S.items.find(i => i.id === c.item_id); if (it) { it.key = c.key; if (!it.url && okUrl(c.url) && tkUrl(S, it) !== c.url) it.url = c.url! } } });
    const bad = r.results.filter(x => !x.ok);
    // Pull again so the plan compares against what the tracker now holds; the send summary is the toast that stays.
    await syncNow(); reloadHist();
    toast(`Sent ${r.sent} ${r.sent === 1 ? 'change' : 'changes'} to ${last.get()?.label || 'the tracker'}.${bad.length ? ` ${bad.length} failed: ${bad.slice(0, 2).map(x => `${x.key || 'new issue'} ${x.field}: ${x.error}`).join('; ')}` : ''}`);
  } catch (e) { toast('Could not send: ' + (e as Error).message) }
}

function SendChanges() {
  const o = out.use(), back = useBack(() => document.getElementById('syd-go'));
  return <DialogShell open={!!o} onClose={() => out.set(null)} ovId="syd" labelledBy="sydh" dismiss="backdrop" onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
          {o ? <><h2 id="sydh">{'Send changes to ' + o.label}</h2><p id="syd-say">{`${o.say.length} ${o.say.length === 1 ? 'change goes' : 'changes go'} to ${o.label}, as you. Each one is added to History.`}</p>
            {/* A read-only summary of the changes to send, built once per opening. */}
            {/* eslint-disable-next-line @eslint-react/no-array-index-key */}
            <ul id="syd-l" className="hint">{o.say.map((s, i) => <li key={i}>{s}</li>)}</ul>
            {o.held.length ? <p id="syd-held" className="hint">{heldSay(o.held, o.label)}</p> : null}</> : null}
          <div className="btns"><button className="btn pri" id="syd-go" onClick={send}>Send</button><button className="btn" id="syd-x" onClick={() => out.set(null)}>Cancel</button></div>
  </DialogShell>;
}

const Appset = () => <button className="lnk inl" data-appset="" onClick={() => openSettings()}>Settings</button>;
/** Plan settings > Live sync: what syncSet() rendered, plus the Send changes dialog. */
export function LiveSync() {
  const { S } = usePlan(), i = intg.use(), lst = last.use(), up = useStore(s => s.server.up), scope = useRef<HTMLInputElement>(null);
  const pid = useStore(s => s.cur?.id), all = kept.use();
  // Plan settings opening reads the server's list, so a change made in Settings shows.
  useEffect(() => { void intLoad() }, []);
  const ln = S.sync || {};
  // Typed but not committed scope stays; a scope changed elsewhere (Undo, another tab) shows when the field is idle.
  useEffect(() => { const f = scope.current; if (f && document.activeElement !== f) f.value = ln.scope || '' }, [ln.scope]);
  const setScope = (el: HTMLInputElement | null) => {
    scope.current = el; if (!el) return;
    el.onchange = () => { const v = el.value.trim(), s = store.get().plan.S.sync; if (s && v !== s.scope) { last.set(null); mutate(S => { S.sync!.scope = v }) } if (syncOn()) void flush().then(syncCheck) };
  };
  const setInt = (v: string) => {
    mutate(S => { S.sync = v ? { int: v, scope: S.sync?.scope || '' } : null }); if (v) setTimeout(() => scope.current?.focus()); last.set(null);
    if (syncOn()) void flush().then(syncCheck);
  };
  const h = <h3>Live sync</h3>;
  if (!up) return <>{h}<p className="hint">Following issues from a tracker needs the Relyk Chains server. This page is open from disk, so the plan stays as it is.</p></>;
  if (!i) return <>{h}<Skeleton label="Loading" /></>;
  if (!i.enabled) return <>{h}<p className="hint">Integrations are off on this server. To find out how to turn them on, see <Appset /> &gt; <i>Integrations</i>.</p></>;
  const on = i.items.filter(p => p.enabled || p.kind === ln.int), p = i.items.find(x => x.kind === ln.int), st = lst && lst.int === ln.int && lst.scope === ln.scope ? lst : null;
  const pick = <label className="field">Follow issues from<Select id="c-sync" data-sf="int" value={ln.int || ''} onChange={setInt} options={[{ v: '', l: 'Nothing (not linked)' }, ...on.map(p => ({ v: p.kind, l: p.label + (p.enabled ? '' : ' (turned off)') }))]} /></label>;
  if (!on.length) return <>{h}{pick}<p className="hint">No integration is turned on yet. Set one up in <Appset /> &gt; <i>Integrations</i>.</p><SendChanges /></>;
  if (!p) return <>{h}{pick}<p className="hint">Linking keeps this plan in step with the tracker: new issues are added, changed ones updated. Nothing in the plan is deleted.</p><SendChanges /></>;
  const n = st?.records?.length || 0, when = st && st.ts ? `Last pulled ${ago(st.ts)}, ${n} ${n === 1 ? 'issue' : 'issues'}.` : 'Not pulled yet.';
  const told = all && all.pid === pid && all.int === ln.int && all.scope === (ln.scope || '') ? all : null;
  const g = st?.records ? syncGone(S, st as Pulled) : [];
  return <>{h}{pick}
    {p.allow ? <p className="hint">{`Only issues in ${p.allow} are synced. The server adds this limit to whatever you type.`}</p>
      : <p className="hint"><span className="ferr">{`No projects are allowed for ${p.label} yet, so nothing syncs.`}</span> An admin picks them in <Appset /> &gt; <i>Integrations</i>.</p>}
    <label className="field">Which issues<input id="c-scope" data-sf="scope" ref={setScope} defaultValue={ln.scope || ''} placeholder={p.scope_hint} autoComplete="off" /></label>
    <p className="hint"><Chip p={p} on={false} />{' ' + when}{st?.error ? <>{' '}<span className="ferr">{st.error}</span></> : null}</p>
    {g.length ? <p className="hint">{`${g.length} ${g.length === 1 ? 'item has a ticket' : 'items have tickets'} the last pull didn't return: ${g.slice(0, 6).map(i => i.key).join(', ')}${g.length > 6 ? '…' : ''}. They stay in the plan; delete them yourself if they are gone for good.`}</p> : null}
    {st?.warnings?.map(w => <p className="hint ferr" key={w}>{w}</p>)}
    {told ? (['desc', 'kept'] as const).map(k => told[k].length ? <p className="hint" data-synote={k} key={k}>{onceSay(k, told[k], p.label) + ' '}<button className="lnk inl" onClick={() => keptDrop(told.pid, k, told[k])}>Dismiss</button></p> : null) : null}
    {/* These hold until something changes, and every pull says them again: nothing to dismiss. */}
    {told?.holds.map(t => <p className="hint" data-synote="holds" key={t}>{t}</p>)}
    <div className="btns"><button className="btn" data-sa="now" disabled={!ln.scope} onClick={syncNow}><Ico n="download" />Sync now</button><Tip tip={p.can_write ? '' : 'Read only. An admin can allow sending changes in Settings > Integrations'} wrap={!p.can_write}><button className="btn" data-sa="push" disabled={!p.can_write} onClick={pushOpen}><Ico n="upload" />Send changes</button></Tip></div>
    <p className="hint">{`${p.label} decides names, status, assignee and dates (and adds Blocks links). Blocked is the plan's own: a task you mark Blocked here stays so until you change its status here or the issue is done. It fills notes from the description and mapped custom fields, but never over your own edits. The plan keeps its steps, link types and lag, pins and where items sit. `}{p.can_write ? <><i>Send changes</i>{' writes this plan\'s status, assignee, due dates, Blocks links and writable custom fields back.'}</> : 'Read only: nothing is sent back to the tracker.'}</p>
    <SendChanges />
  </>;
}

/** Mounted once by App: a plan opened, the minute tick, and Settings closing (integrations may have changed). */
export function SyncRunner({ settingsOpen, showSettings }: { settingsOpen: boolean; showSettings: () => void }) {
  const id = useStore(s => s.cur?.id), pulled = useStore(s => s.pulled);
  useLayoutEffect(() => { openSettings = showSettings }, [showSettings]);
  // A plan opened, or someone else's version changed its Live sync link (store.js Sync.syncOpen()).
  useEffect(() => { if (id) { last.set(null); const n = keptLoad(id); kept.set(n && { pid: id, ...n }); void syncCheck() } }, [id, pulled]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState !== 'hidden') void syncCheck() }, 60000); return () => clearInterval(t) }, []);
  const was = useRef(settingsOpen);
  useEffect(() => { if (was.current && !settingsOpen) void intLoad(); was.current = settingsOpen }, [settingsOpen]);
  return null;
}
