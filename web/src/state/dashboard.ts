// A person's dashboard layout (#486, #517, decision 171): kept on the server per person and team
// (GET / PUT /api/dashboard/layout), with this browser's copy (prefs K.dash) as an instant first paint. The team's pins
// (server/dashboard.ts) are the default it starts from and goes back to on Reset.
import { ID, layoutOf, WIDE, type Kind, type Widget } from '../../../shared/dashboard';
import { nid } from '../model/core';
import { api } from './api';
import { K, LS } from './prefs';
import { toast } from './store';

export { KINDS, MAX_WIDGETS, WEEKS, type Kind, type Unit, type Widget, type Width } from '../../../shared/dashboard';

/** A team pin, as the server sends it. */
export interface Pin { id: string; kind: Kind; plan: string | null; plan_name: string | null }

export const newWidget = (kind: Kind, plan: string | null, id = 'w' + Date.now().toString(36) + nid()): Widget =>
  ({ id, kind, plan: kind === 'velocity' ? null : plan, w: WIDE[kind], tall: false });

/** The layout the team's pins give: each pin a widget at its kind's usual width. */
export const fromPins = (pins: readonly Pin[]): Widget[] => pins.map(p => newWidget(p.kind, p.plan, ID.test(p.id) ? p.id : undefined));

/** This browser's copy: the widgets (null: the team's), whether the server has them, and whether it is a change made
 * here that wasn't sent yet (unsent: `synced` false). A copy from before #517 has no `synced`: not synced, but not a
 * change either, so it is uploaded once when the server has no layout yet. */
export function cachedLayout(person: number, team: number): { w: Widget[] | null; synced: boolean; unsent: boolean } {
  const raw = LS.get(K.dash(person, team));
  if (!raw) return { w: null, synced: true, unsent: false };
  try {
    const v = JSON.parse(raw) as { widgets?: unknown; synced?: unknown };
    return { w: layoutOf(v.widgets), synced: v.synced === true, unsent: v.synced === false };
  } catch { return { w: null, synced: true, unsent: false } }
}

/** An unsent Reset (w null) is kept too, so it isn't lost to a reload before it is sent. */
function cache(person: number, team: number, w: readonly Widget[] | null, synced: boolean) {
  if (w || !synced) LS.set(K.dash(person, team), JSON.stringify({ widgets: w, synced }));
  else LS.del(K.dash(person, team));
}

/** The server's layout for this person and team: null while they use the team's. */
export const fetchLayout = (team: number) => api<{ widgets: Widget[] | null }>('GET', '/api/dashboard/layout?team=' + team).then(r => layoutOf(r.widgets));

interface Pending { person: number; team: number; w: Widget[] | null; t: ReturnType<typeof setTimeout> }
const pending = new Map<string, Pending>();
const DEBOUNCE = 800;

async function send(key: string) {
  const p = pending.get(key);
  if (!p) return;
  clearTimeout(p.t);
  pending.delete(key);
  await api('PUT', '/api/dashboard/layout?team=' + p.team, { widgets: p.w }).then(() => {
    // A newer change waits its turn; this one only marks the copy synced when it is still the copy.
    if (!pending.has(key)) cache(p.person, p.team, p.w, true);
  }, (e: Error) => toast('Couldn\'t save your dashboard layout: ' + e.message));
}

/** Keeps a change: this browser's copy now, the server's after a pause (one PUT for a burst of changes). */
export function saveLayout(person: number, team: number, w: Widget[] | null) {
  const key = `${person}.${team}`, was = pending.get(key);
  if (was) clearTimeout(was.t);
  cache(person, team, w, false);
  pending.set(key, { person, team, w, t: setTimeout(() => void send(key), DEBOUNCE) });
}

/** Sends every change still waiting, as the page leaves the dashboard or the person leaves. */
export const flushLayouts = () => Promise.all([...pending.keys()].map(send));

/** Settles this browser's copy against the server's: the server's wins, except over a change made here that wasn't
 * sent yet (#683: the page reloaded or closed within the pause before sending), which is sent now. A copy from before
 * #517 is uploaded only while the server has none. Returns what to show. */
export function reconcile(person: number, team: number, server: Widget[] | null): Widget[] | null {
  if (pending.has(`${person}.${team}`)) return cachedLayout(person, team).w;
  const mine = cachedLayout(person, team);
  if (mine.unsent || server === null && mine.w && !mine.synced) { saveLayout(person, team, mine.w); return mine.w }
  cache(person, team, server, true);
  return server;
}
