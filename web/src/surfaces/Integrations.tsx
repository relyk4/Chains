// Settings, Integrations (sync.js intRender and friends): the admin lock and one card per tracker. The server makes every
// outside call and keeps the tokens; this page only reads and writes GET/PUT /api/integrations.
// Card fields are uncontrolled: what's typed stays while other cards save, lock or refresh;
// a card's own Save or switch remounts it (its gen) from the server's values.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../state/api';
import { K, SS } from '../state/prefs';
import { ago, store } from '../state/store';
import { useStore } from '../state/hooks';
import { CheckRow, Segmented } from '../ui/controls';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Skeleton } from '../ui/parts';
import { FieldMap, readFieldMap, type FieldMapRow } from './IntFieldMap';
import { CalHosts, type CalAdmin } from './IntCalendar';
import { HookCard, type HookAdmin } from './IntWebhook';
import { GitlabHook, readHook } from './IntGitlabHook';

export interface IntItem {
  kind: string; label: string; enabled: boolean; can_write: boolean; can_create: boolean;
  deployment: string; deployments: [string, string][]; fields: string[]; hints: Record<string, string>;
  /** The plan fields its pulls set. */
  owns: string[];
  cloud_base?: string; base_url?: string; has_token?: boolean; tested?: { ok: boolean; message: string; ts: number };
  interval: number; allow?: string; scope_hint?: string; insecure?: boolean; allow_http?: boolean;
  /** Jira only (#201): every team and the board its Calendar sprints come from ("" for none). */
  boards?: { team_id: number; team: string; board_id: string }[];
  /** GitLab only (#539): every team and the group (optionally " cadence:N") its Calendar sprints come from as iterations. */
  iterations?: { team_id: number; team: string; scope: string }[];
  /** Jira only (#360): Jira fields mapped to plan custom fields. */
  field_map?: FieldMapRow[];
  /** GitLab only (#541): whether a webhook token is saved. */
  has_hook?: boolean;
  [k: string]: unknown;
}
export interface Intg { enabled: boolean; admin: boolean; admin_ok: boolean; admin_from?: string; items: IntItem[]; calendar?: CalAdmin; webhook?: HookAdmin }
/** The line under a card's buttons: a message (bad: an error; field: the field it is about, which shows it instead),
 * or with no message the last test's result. */
export interface Say { text: string; bad?: boolean; field?: string }

const INTIV: [number, string][] = [[0, 'Off (only when you click Sync now)'], [5, 'Every 5 minutes'], [15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour'], [240, 'Every 4 hours'], [1440, 'Once a day']];
const tok = () => SS.get(K.intAdmin);
export const intApi = <T,>(m: string, u: string, b?: unknown) => api<T>(m, u, b, tok() ? { 'X-Admin-Token': tok() } : undefined);

/** Says a refused Save on the field the server named, and moves there; on the status line when it named none. */
export function refused(a: IntApi, kind: string, e: ApiError) {
  const field = typeof e.body?.field === 'string' ? e.body.field : undefined;
  if (field === 'project') a.setOpen(o => ({ ...o, [kind]: true }));
  a.setSay(x => ({ ...x, [kind]: { text: e.message, bad: true, field } }));
  // After the render that marks it (and unfolds its group).
  if (field) setTimeout(() => [...document.querySelectorAll<HTMLElement>(`#ap-intb [data-int="${kind}"] [data-fk="${field}"]`)].find(f => !f.closest('[data-pane][hidden]'))?.focus());
}
/** What the status line says: a refusal shown on its field is only pointed to. */
export const sayText = (s?: Say) => !s ? '' : s.field ? 'Not saved. Check the marked field.' : s.text;
/** A field's marks: aria-invalid and its error's id while the refusal names it, and the key it is found by. at: tells
 * the own server's pane from the cloud's, which draws the same field. */
export const fieldBad = (kind: string, k: string, s?: Say, at = '') => {
  const bad = s?.field === k, id = `int-${kind}-${k}${at}-err`;
  return { attrs: { 'data-fk': k, 'aria-invalid': bad || undefined, 'aria-describedby': bad ? id : undefined }, err: bad ? <p className="hint ferr" id={id}>{s.text}</p> : null };
};

/** Integrations state, owned by the Settings page; each visit starts from the server's values. */
export function useIntegrations(showTab: () => void) {
  const [intg, setIntg] = useState<Intg | null>(null), [err, setErr] = useState('');
  // on: cards switched on in this tab but not saved yet, or that the server refused to turn on, so they show their settings.
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [say, setSay] = useState<Record<string, Say>>({});
  const [gen, setGen] = useState<Record<string, number>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  // open: cards whose New issues group is unfolded, so a Save, which remounts the card, leaves it as it was.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const warned = useRef(false);
  const load = async () => {
    let v: Intg | null = null;
    if (store.get().server.up) { try { v = await intApi<Intg>('GET', '/api/integrations'); setErr('') } catch (e) { setErr((e as Error).message) } }
    setIntg(v); return v;
  };
  /** Remounts one card from the server's values, with an optional line under its buttons. */
  const redraw = (kind: string, s?: Say) => { setGen(g => ({ ...g, [kind]: (g[kind] || 0) + 1 })); setDirty(d => { const n = { ...d }; delete n[kind]; return n }); setSay(x => { const n = { ...x }; if (s) n[kind] = s; else delete n[kind]; return n }) };
  // Loads again once the server answers: a link to #settings opens the page before the first health check lands.
  const up = useStore(s => s.server.up);
  useEffect(() => {
    // Fetching: the settings land when the reply does.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching; with the server down it settles at once
    void load();
  }, [up]);
  return {
    intg, err, on, say, gen, dirty, open, load, redraw, setOpen, setOn, setSay, setIntg,
    markDirty: (kind: string) => { if (!dirty[kind]) setDirty(d => ({ ...d, [kind]: true })) },
    /** Back and Escape: a card with unsaved edits holds the page once and says so; leaving again drops the edits. */
    canClose() {
      const k = Object.keys(dirty)[0];
      if (k && !warned.current) {
        warned.current = true; showTab();
        setSay(x => ({ ...x, [k]: { text: 'Not saved. Save, or close again to drop these changes.', bad: true } }));
        setTimeout(() => document.querySelector<HTMLElement>(`#ap-intb [data-int="${k}"] [data-ia=save]`)?.focus());
        return false;
      }
      warned.current = false; setOn({}); setSay({}); return true;
    },
  };
}
export type IntApi = ReturnType<typeof useIntegrations>;

export function Chip({ p, on }: { p: IntItem; on: boolean }) {
  if (!p.enabled) return <span className="chip">{on ? 'Not saved yet' : 'Off'}</span>;
  // On, but with nothing it may do yet: never the green Read only.
  if (!p.has_token) return <span className="chip">No token yet</span>;
  if (!p.allow) return <span className="chip">Nothing allowed yet</span>;
  return p.can_write ? <span className="chip late"><Ico n="alert" />Can write</span> : <span className="chip ok"><Ico n="check" />Read only</span>;
}

/** The card's field builders: text inputs, the token input and checkboxes, all read back by `data-ik` on Save. */
function fieldMakers(p: IntItem, locked: boolean, s: Say | undefined, dirty: () => void) {
  const bad = (k: string, at?: string) => fieldBad(p.kind, k, s, at);
  // Settings values are the server's strings, numbers and booleans.
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  const val = (k: string) => String(p[k] ?? '');
  const tf = (k: string, l: string, ph: string, ty = 'text', hint = '', at = '') => <div><label className="field">{l}<input data-ik={k} type={ty} defaultValue={val(k)} placeholder={ph} autoComplete="off" disabled={locked} {...bad(k, at).attrs} /></label>{bad(k, at).err}{hint ? <p className="hint">{hint}</p> : null}</div>;
  const token = (l: string, sayT: string, at = '') => <div><label className="field">{l}<input data-ik="token" type="password" defaultValue="" placeholder={p.has_token ? 'Saved. Type a new token to replace it' : 'Paste a token'} autoComplete="new-password" disabled={locked} {...bad('token', at).attrs} /></label>{bad('token', at).err}<p className="hint">{p.has_token ? <><Ico n="check" /> A token is saved on the server. </> : null}{sayT}</p></div>;
  const ck = (k: string, l: React.ReactNode, sayT: React.ReactNode, extra?: { disabled?: boolean; checked?: boolean; onChange?: (v: boolean) => void }) => <div className="ifw"><CheckRow cls="ckf" data-ik={k} {...(extra?.checked !== undefined ? { checked: extra.checked } : { defaultChecked: !!p[k] })} onChange={v => { dirty(); extra?.onChange?.(v) }} disabled={extra?.disabled ?? locked} inner={<span>{l}<span className="hint">{sayT}</span></span>} /></div>;
  return { tf, token, ck, bad, dirty };
}

/** One tracker: a head row (name, chip, switch); while on, its settings in deployment panes, permissions and actions. */
function Card({ p, locked, a }: { p: IntItem; locked: boolean; a: IntApi }) {
  const ref = useRef<HTMLDivElement>(null), [dep, setDep] = useState(p.deployment), [canWrite, setCanWrite] = useState(!!p.can_write);
  const on = p.enabled || !!a.on[p.kind], s = a.say[p.kind];
  const put = async (b: Record<string, unknown>) => { const n = await intApi<IntItem>('PUT', '/api/integrations/' + encodeURIComponent(p.kind), b); a.setIntg(g => g && { ...g, items: g.items.map(x => x.kind === p.kind ? n : x) }); a.setOn(o => { const c = { ...o }; delete c[p.kind]; return c }); return n };
  const adminLost = async (e: ApiError) => { await a.load(); a.setSay(x => ({ ...x, [p.kind]: { text: e.message } })) };
  // The On switch saves at once. A tracker never set up (no address, or neither token nor allowed projects) opens its
  // settings instead, and Save turns it on.
  const toggle = async (want: boolean) => {
    if (want && (!p.base_url && !p.cloud_base || !p.has_token && !p.allow)) { a.setOn(o => ({ ...o, [p.kind]: true })); a.redraw(p.kind); return }
    try { await put({ enabled: want }); a.redraw(p.kind) }
    catch (err) { const e = err as ApiError; if (e.body?.admin) { await adminLost(e); return } a.setOn(o => { const c = { ...o }; if (want) c[p.kind] = true; else delete c[p.kind]; return c }); a.redraw(p.kind, { text: e.message }) }
  };
  const save = async () => {
    const c = ref.current!, b: Record<string, unknown> = { enabled: c.querySelector('[data-ion]')!.getAttribute('aria-checked') === 'true', deployment: dep };
    // Only the other deployment's pane is skipped: the card itself may sit in a hidden Settings section.
    for (const f of c.querySelectorAll<HTMLInputElement | HTMLButtonElement>('[data-ik]')) { if (f.closest('[data-pane][hidden]')) continue; const k = f.dataset.ik!; b[k] = f.getAttribute('role') === 'checkbox' ? f.getAttribute('aria-checked') === 'true' : k === 'interval' ? +f.value : f.value.trim() }
    if (!b.token) delete b.token;
    if (p.kind === 'gitlab') readHook(b);
    const boards = c.querySelectorAll<HTMLInputElement>('[data-ib]');
    if (boards.length) b.boards = Object.fromEntries([...boards].map(f => [f.dataset.ib!, f.value.trim()]));
    const iters = c.querySelectorAll<HTMLInputElement>('[data-ig]');
    if (iters.length) b.iterations = Object.fromEntries([...iters].map(f => [f.dataset.ig!, f.value.trim()]));
    if (p.fields.includes('field_map')) b.field_map = readFieldMap(c);
    try { await put(b); a.redraw(p.kind, { text: 'Saved.' }) }
    // A refused save keeps what was typed and says why under the buttons; only a lost admin unlock reloads.
    catch (err) { const e = err as ApiError; if (e.body?.admin) await adminLost(e); else refused(a, p.kind, e) }
  };
  // Testing touches only the status line, so unsaved edits in this card stay.
  const [testing, setTesting] = useState(false);
  const test = async () => {
    if (testing) return;
    setTesting(true);
    a.setSay(x => ({ ...x, [p.kind]: { text: 'Testing…' } }));
    try { await intApi('POST', `/api/integrations/${encodeURIComponent(p.kind)}/test`, {}); await a.load(); a.setSay(x => { const n = { ...x }; delete n[p.kind]; return n }) }
    catch (err) { const e = err as ApiError; if (e.body?.admin) await adminLost(e); else a.setSay(x => ({ ...x, [p.kind]: { text: e.message, bad: true } })) }
    setTesting(false);
  };
  const f = fieldMakers(p, locked, s, () => a.markDirty(p.kind)), { ck } = f;
  const [canCreate, setCanCreate] = useState(!!p.can_create);
  const failed = s ? s.bad : p.tested && !p.tested.ok;
  const status = s ? sayText(s) : p.tested ? <>{p.tested.ok ? <Ico n="check" /> : <Ico n="alert" />}{`${p.tested.message} (${ago(p.tested.ts)})`}</> : '';
  const hd = <div className="icard-hd"><h4>{p.label}</h4><Chip p={p} on={!!a.on[p.kind]} /><span className="grow"></span><Checkbox role="switch" className="tgl" data-ion="" aria-label={'Use ' + p.label} checked={on} disabled={locked} onChange={v => void toggle(v)} /></div>;
  if (!on) return <div className="icard off" data-int={p.kind} ref={ref}>{hd}{s ? <p className="hint ferr" role="status">{s.text}</p> : null}</div>;
  return <div className="icard" data-int={p.kind} ref={ref} data-dirty={a.dirty[p.kind] ? '' : undefined}
    onInput={e => { if ((e.target as HTMLElement).matches('[data-ik],[data-ib],[data-ig]')) a.markDirty(p.kind) }}>
    {hd}
    {p.enabled ? null : <p className="hint">{`Fill in the settings below, then Save to turn ${p.label} on.`}</p>}
    <div className="icard-dep"><Segmented aria-label={`${p.label} deployment`} attr="data-idep" value={dep} onPick={v => { a.markDirty(p.kind); setDep(v) }} choices={p.deployments.map(([v, l]) => ({ v, label: l }))} /></div>
    <Connection p={p} dep={dep} locked={locked} f={f} markDirty={() => a.markDirty(p.kind)} />
    <Issues p={p} locked={locked} f={f} open={!!a.open[p.kind]} onOpen={o => a.setOpen(x => ({ ...x, [p.kind]: o }))} />
    {p.kind === 'gitlab' ? <GitlabHook has={!!p.has_hook} locked={locked} ck={ck} bad={f.bad('hook_token')} /> : null}
    <h5>Permissions</h5>
    <div className="icard-f">
      {/* Turning writing off also turns creating off; creating needs writing. */}
      {ck('can_write', `Allow writing back to ${p.label}`, <><i>Send changes</i>{` updates ${p.kind === 'github' ? 'open or closed and assignee' : p.kind === 'jira' ? 'status, assignee, due date, Blocks links and custom fields set to Write back' : 'status, assignee, due date and Blocks links'} of issues with a key, logged in History.`}</>, { checked: canWrite, onChange: v => { setCanWrite(v); if (!v) setCanCreate(false) } })}
      {ck('can_create', 'Also create issues for new tasks', `For tasks without a ticket key, in the ${p.kind === 'github' ? 'repository' : 'project'} under ${p.kind === 'jira' ? 'Fields and new issues' : 'New issues'} above.`, { checked: canCreate, onChange: setCanCreate, disabled: locked || !canWrite })}
    </div>
    <div className="btns"><button className="btn pri" data-ia="save" disabled={locked} onClick={save}>Save</button><button className="btn" data-ia="test" disabled={locked || !p.enabled} aria-disabled={testing} aria-busy={testing} onClick={() => void test()}><Ico n="server" />{testing ? 'Testing…' : 'Test connection'}</button><p className={'hint' + (failed ? ' ferr' : '')} role="status">{status}</p></div>
  </div>;
}

type Fields = ReturnType<typeof fieldMakers>;

/** Where the tracker is: the deployment panes (cloud or own server, only the picked one shown), the allowed projects and
 * how often to check. */
function Connection({ p, dep, locked, f: { tf, token, ck }, markDirty }: { p: IntItem; dep: string; locked: boolean; f: Fields; markDirty: () => void }) {
  const h = p.hints || {}, moved = 'Changing it forgets the saved token.';
  const pane = (k: string, body: React.ReactNode) => <div className="icard-f" data-pane={k} hidden={dep !== k}>{body}</div>;
  return <>
    {pane('cloud', <>{p.cloud_base ? <div><label className="field">API address<input type="url" defaultValue={p.cloud_base} readOnly /></label><p className="hint">{h.cloud_say}</p></div>
      : <>{tf('base_url', 'Site URL', h.cloud_url || '', 'url', `${h.cloud_say} ${moved}`)}{tf('email', 'Email', 'name@example.com', 'email')}</>}{token(h.cloud_token_label || '', h.cloud_token || '')}</>)}
    {pane('server', <>{tf('base_url', 'Base URL', h.base_url || '', 'url', `${h.base_say} ${moved}`, '-server')}{token(h.token_label || '', h.token || '', '-server')}
      {tf('ca_file', 'CA bundle on the server', '/etc/pki/tls/certs/agency-ca.pem', 'text', 'A PEM file, for an in-house certificate authority.')}<div></div>
      {ck('insecure', 'Allow self-signed certificates', 'Skips certificate checks. Test setups only.')}
      {ck('allow_http', 'Allow plain http:// addresses', 'Sends the token unencrypted. Test setups only.')}</>)}
    <div className="icard-f">{tf('allow', h.allow_label || '', h.allow || '', 'text', `${h.allow_say} If you leave it empty, nothing syncs.`)}
      <div><label className="field">Check for changes<Select data-ik="interval" defaultValue={String(p.interval)} disabled={locked} onChange={markDirty} options={INTIV.map(([n, l]) => ({ v: String(n), l }))} /></label></div></div>
  </>;
}

/** Custom fields and where new issues go, and the board (Jira) or group (GitLab) each team's sprints come from. */
function Issues({ p, locked, f: { tf, bad, dirty }, open, onOpen }: { p: IntItem; locked: boolean; f: Fields; open: boolean; onOpen: (o: boolean) => void }) {
  const h = p.hints || {}, jira = p.fields.includes('email');
  return <>
    <details className="more" open={open} onToggle={e => { if (e.currentTarget.open !== open) onOpen(e.currentTarget.open) }}><summary><Ico n="chev-right" c="cv" />{jira ? 'Fields and new issues' : 'New issues'}</summary>
      <div className="icard-f">{jira ? <>{tf('start_field', 'Start date field', 'customfield_10015')}{tf('epic_field', 'Epic link field (Data Center)', 'customfield_10014')}{tf('sp_field', 'Story points field', 'customfield_10016')}{tf('sprint_field', 'Sprint field', 'customfield_10020')}<p className="hint ifw">Custom fields for start dates, older epic links, story points and sprints. Leave them blank if you don't use them; story points then use customfield_10016.</p>
        {tf('project', 'Project key for new issues', h.project || '')}{tf('issue_type', 'Issue type for new issues', 'Task')}</> : tf('project', 'Where new issues go', h.project || '')}</div>
    </details>
    {p.fields.includes('field_map') ? <FieldMap map={p.field_map ?? []} locked={locked} dirty={dirty} /> : null}
    {jira ? <><h5>Sprints for the Calendar</h5>
      <p className="hint">The Jira board each team's sprints and completed story points come from, by its number (in the board's address, rapidView=12 or boards/12). The board must be in an allowed project. Planned SP stay manual.</p>
      {p.boards?.length ? <div className="icard-f">{p.boards.map(t => <div key={t.team_id}><label className="field">{t.team}<input data-ib={t.team_id} inputMode="numeric" defaultValue={t.board_id} placeholder="No board" autoComplete="off" disabled={locked} {...bad(`boards.${t.team_id}`).attrs} /></label>{bad(`boards.${t.team_id}`).err}</div>)}</div>
        : <p className="hint">There are no teams yet. Add them in People &amp; teams.</p>}</> : null}
    {p.iterations ? <><h5>Sprints for the Calendar</h5>
      <p className="hint">The GitLab group each team's sprints come from as iterations, with completed story points from the weight of closed issues. Add cadence:12 after the group to use one iteration cadence. Iterations need GitLab Premium or Ultimate. Planned SP stay manual.</p>
      {p.iterations.length ? <div className="icard-f">{p.iterations.map(t => <div key={t.team_id}><label className="field">{t.team}<input data-ig={t.team_id} defaultValue={t.scope} placeholder="No group" autoComplete="off" spellCheck={false} disabled={locked} {...bad(`iterations.${t.team_id}`).attrs} /></label>{bad(`iterations.${t.team_id}`).err}</div>)}</div>
        : <p className="hint">There are no teams yet. Add them in People &amp; teams.</p>}</> : null}
  </>;
}

/** Locked or unlocked as one slim bar: the state, why, and the token field or the button to lock again. */
function Lock({ locked, a }: { locked: boolean; a: IntApi }) {
  const [msg, setMsg] = useState(''), field = useRef<HTMLInputElement>(null), was = useRef(locked);
  // Unlocking or locking swaps the bar's controls: focus moves to the one that took the pressed one's place.
  useEffect(() => { if (was.current !== locked) document.getElementById(locked ? 'ap-adm' : 'ap-lock')?.focus(); was.current = locked }, [locked]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); const v = field.current!.value.trim();
    if (!v) { setMsg('Enter the admin token.'); return }
    SS.set(K.intAdmin, v);
    const g = await a.load(); if (g?.admin_ok) { setMsg(''); return }
    // A wrong token isn't kept: the next request goes without one, as before.
    SS.del(K.intAdmin);
    const where = (g && ({ env: 'the PLANNER_INTEGRATIONS_ADMIN_TOKEN environment variable', file: 'the file named by --integrations-admin-token-file' } as Record<string, string>)[g.admin_from || '']) || '--integrations-admin-token in its start command';
    setMsg(`That isn't this server's admin token. It is case-sensitive; compare it with ${where}.`);
    field.current?.setAttribute('aria-invalid', 'true'); field.current?.select();
  };
  const lock = async () => { SS.del(K.intAdmin); a.setOn({}); await a.load() };
  if (!locked) return <div className="ilock"><span className="chip ok" id="ap-unl"><Ico n="check" />Unlocked</span><span className="ilock-t">Until you lock it or close this tab.</span><button className="btn sm" id="ap-lock" aria-describedby="ap-unl" onClick={lock}><Ico n="lock" />Lock</button></div>;
  return <><form className="ilock" id="ap-admf" onSubmit={submit}><span className="chip">Locked</span><span className="ilock-t" id="ap-admwhy">Only the server's admin can change these. The token is in its start command or environment.</span><span className="ilock-f"><input id="ap-adm" ref={field} type="password" autoComplete="off" placeholder="Admin token" aria-label="Admin token" aria-describedby="ap-admwhy ap-admmsg" /><button className="btn pri sm" id="ap-admgo"><Ico n="unlock" />Unlock</button></span></form><p className={'hint ilock-m' + (msg ? ' ferr' : '')} id="ap-admmsg" role="alert">{msg}</p></>;
}

export function Integrations({ api: a }: { api: IntApi }) {
  const up = useStore(s => s.server.up), g = a.intg;
  let body: React.ReactNode;
  if (!up) body = <p className="hint">Integrations need the Relyk Chains server, and it cannot be reached.</p>;
  else if (a.err) body = <p className="hint" role="alert">{'Could not load the integrations: ' + a.err}</p>;
  else if (!g) body = <Skeleton label="Loading" />;
  else if (!g.enabled) body = <p className="hint">Integrations are off on this server, so it doesn't contact any other system. To use Jira, GitHub, GitLab, calendar sync or chat posts, an administrator starts the server with <code>--integrations</code> and an admin token.</p>;
  else {
    const locked = g.admin && !g.admin_ok;
    body = <>{g.admin ? <Lock locked={locked} a={a} /> : null}
      {g.items.map(p => <Card key={p.kind + ':' + (a.gen[p.kind] || 0)} p={p} locked={locked} a={a} />)}
      {g.calendar ? <CalHosts key={'calendar:' + (a.gen.calendar || 0)} c={g.calendar} locked={locked} a={a} /> : null}
      {g.webhook ? <HookCard key={'webhook:' + (a.gen.webhook || 0)} c={g.webhook} locked={locked} a={a} /> : null}</>;
  }
  return <div id="ap-intb">{body}</div>;
}
