// The server's HTTP API, unchanged from the classic page (store.js db.api). Absolute /api paths: the server serves the
// app at /.
import { K, LS, person } from './prefs';
import type { Plan } from '../model/types';
import { startOver, toast } from './store';

/** A failed request: the HTTP status (0 when the server can't be reached) and the server's JSON body. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown>) { super(message) }
}
/** A request that got no answer, in plain words: the browser's own ("Failed to fetch") say nothing (#623). */
const unreachable = (e: unknown) => new ApiError((e as Error).name === 'AbortError' ? (e as Error).message : 'Cannot reach the server', 0, {});
/** Behind a sign-in proxy (--trust-user-header) the server's name for this browser; null otherwise. */
let signinWho: string | null = null;
export const setSignin = (who: string | null) => { signinWho = who };
/** With demo sign-in (--demo-users) the chosen sample person's id, sent as X-Demo-User; null otherwise. */
let demoId: string | null = null;
export const setDemoId = (id: string | null) => { demoId = id };
/** Built-in sign-in (--local-accounts) is on: a 401 then means the session ended, so the page reloads to its form. */
let localOn = false;
export const setLocal = (on: boolean) => { localOn = on };
export const user = () => signinWho ?? ((LS.get(K.user) || '').trim() || 'me');

/** Who is asking. X-Chains-Person is who this page was loaded as: the server refuses the request when the browser is signed
 * in as someone else by now, so nothing is saved under the wrong name (#679). */
const whoHdr = () => ({ 'X-User': encodeURIComponent(user()), ...(demoId !== null ? { 'X-Demo-User': demoId } : {}), ...(person.get() ? { 'X-Chains-Person': String(person.get()) } : {}) });
/** Whether a reply is for someone other than this page's person; the page then starts over as them. */
function otherPerson(r: Response): boolean {
  const p = Number(r.headers.get('X-Chains-Person'));
  if (!p || p === person.get()) return false;
  if (!person.get()) { person.set(p); return false }
  startOver();
  return true;
}

export async function api<T = Record<string, unknown>>(method: string, url: string, body?: unknown, hdr?: Record<string, string>, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...whoHdr(), ...hdr }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal });
  } catch (e) { throw unreachable(e) }
  if (otherPerson(r)) return new Promise<T>(() => {});
  let j: Record<string, unknown> = {};
  try { j = await r.json() as Record<string, unknown> } catch { /* empty or non-JSON body */ }
  // The session ended, or a temporary password must be changed first: reload to the sign-in surface, nothing to toast.
  // Only once the app was running signed in (signinWho set), so a call made before then can't reload in a loop.
  if (localOn && signinWho !== null && ((r.status === 401 && !url.startsWith('/api/auth/')) || (r.status === 403 && j.must_change === true))) { location.reload(); return new Promise<T>(() => {}) }
  if (!r.ok) throw new ApiError(typeof j.error === 'string' ? j.error : 'HTTP ' + r.status, r.status, j);
  return j as T;
}

/** A plan in the list (GET /api/plans). team: its team's id, only behind a sign-in (#102). */
export interface PlanMeta { id: string; name: string; created?: number; updated: number; updated_by?: string; rev: number; archived?: boolean; team?: number | null;
  /** Per-plan access (#375), behind a sign-in only: open or restricted, what you may do, and whether you may change it. */
  access?: 'open' | 'restricted'; my_access?: PlanLevel; manage_access?: boolean;
  /** Whether you own it, behind a sign-in only. */
  owner?: boolean;
  /** Field locks (#421): the item field groups only the plan's managers may change. */
  locks?: string[];
  /** A scenario (#409): the live plan it was forked from, and that plan's rev then. */
  scenario_of?: string; scenario_rev?: number;
  /** Presence (#418): the others who have it open now, behind a sign-in only; absent when nobody else does. */
  viewers?: { id: number; name: string }[] }
export type PlanLevel = 'view' | 'edit' | 'manage';
/** A sample person of demo sign-in (GET /api/health with --demo-users). */
export interface DemoPerson { id: string; name: string; role: string; team: string | null }
/** What the page shows of an external's link into another plan (#380): the followed item, or why it can't. */
export type XrefInfo = { state: 'ok'; plan_name: string; name: string } | { state: 'unavailable' };
export interface PlanDoc extends PlanMeta { data: unknown; xrefs?: Record<string, XrefInfo> }
/** Built-in sign-in's state (GET /api/health with --local-accounts). via: how this browser is signed in. */
export interface LocalSignin { setup: boolean; via: 'local' | 'proxy' | null; must_change: boolean }
interface Saved { rev: number; updated?: number; unchanged?: boolean }

export const db = {
  async health() { return api<{ ok: boolean; version?: string; signin?: boolean; user?: string | null; sign_out?: string; local?: LocalSignin; demo?: { team: string; people: DemoPerson[] } }>('GET', '/api/health') },
  /** open: the plan this page shows, which counts it as there for presence (#418). */
  list: (arch?: boolean, open?: string) => api<PlanMeta[]>('GET', '/api/plans' + (arch ? '?archived=1' : open ? '?open=' + encodeURIComponent(open) : '')),
  get: (id: string) => api<PlanDoc>('GET', '/api/plans/' + encodeURIComponent(id)),
  create: (name: string | null, data: Plan | null, copyFrom?: string) => api<PlanDoc>('POST', '/api/plans', { name, data, copy_from: copyFrom }),
  save: (id: string, data: Plan, rev: number, force: boolean) => api<Saved>('PUT', '/api/plans/' + encodeURIComponent(id), { data, base_rev: rev, force }),
  patch: (id: string, b: { archived?: boolean; team?: number | null }) => api<PlanMeta>('PATCH', '/api/plans/' + encodeURIComponent(id), b),
  /** An archived plan, for good. */
  del: (id: string) => api('DELETE', '/api/plans/' + encodeURIComponent(id)),
  exportAll: () => api('GET', '/api/export'),
};

/** Built-in sign-in (#395). Errors come back as ApiError with the server's message. */
export const auth = {
  login: (login: string, password: string) => api<{ user: string; must_change: boolean }>('POST', '/api/auth/login', { login, password }),
  logout: () => api('POST', '/api/auth/logout', {}),
  setup: (b: { code: string; login: string; name: string; password: string }) => api<{ user: string }>('POST', '/api/auth/setup', b),
  password: (current: string, password: string) => api('POST', '/api/auth/password', { current, password }),
};

/** A GET whose reply is a file (#417): its bytes, with the same headers as api(). */
export async function apiBlob(url: string): Promise<Blob> {
  let r: Response;
  try { r = await fetch(url, { headers: whoHdr(), cache: 'no-store' }) }
  catch (e) { throw unreachable(e) }
  if (otherPerson(r)) return new Promise<Blob>(() => {});
  if (!r.ok) { let j: Record<string, unknown> = {}; try { j = await r.json() as Record<string, unknown> } catch { /* not JSON */ } throw new ApiError(typeof j.error === 'string' ? j.error : 'HTTP ' + r.status, r.status, j) }
  return await r.blob();
}
/** A browser download of text or a blob, confirmed with a toast (CSV gets a UTF-8 BOM so Excel reads non-ASCII names correctly). */
export function download(name: string, text: string | Blob, type?: string) {
  const body = typeof text === 'string' && /csv/.test(type || '') ? '\ufeff' + text : text;
  const a = document.createElement('a'); a.href = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], { type: type || 'application/json' })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 500);
  toast(`Downloaded ${name.length > 28 ? name.slice(0, 27) + '…' : name}`);
}
export const fileSafe = (s: string) => String(s || 'plan').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'plan';
