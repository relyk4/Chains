// What the search dialog lists (#242), built from the query: suggestions for a filter being typed, actions, this
// plan's items, other plans' items, plans, people and sprints, each a group with its count. Picking runs `run`.
import { planLabels } from '../model/labels';
import type { ReactNode } from 'react';
import { FILTER_KEYS, isEmpty, itemOnly, tooLong, TOO_LONG, typeOf, type Query } from '../../../shared/search';
import { dayPair } from '../../../shared/dates';
import { GLYPH } from '../model/core';
import { findPlans, hitSnippet, rankHits, type PlanHit } from '../model/search';
import type { Plan } from '../model/types';
import { openRel } from '../state/actions';
import { go } from '../state/items';
import { showCal, showView } from '../state/ooo';
import type { PlanMeta } from '../state/api';
import { showPlan } from '../state/plan';
import { leaveSettings } from '../state/route';
import type { Recent } from '../model/search';
import { rememberPick, type Remote } from '../state/search';
import type { Sprints } from '../state/sprints';
import { ago, openPlan, setView, store, toPlan } from '../state/store';
import { showDecisions } from '../state/decisions';
import { showRaid } from '../state/raid';
import { people, type Team } from '../state/team';
import { Ico } from '../ui/Icon';
import { CMD_GROUPS, COMMANDS, goCalendar } from './commands';

/** One row. A run that doesn't close the dialog leaves it open (a suggestion, Show all). */
export interface Opt { key: string; icon: ReactNode; code?: string; name: string; sub?: string; st?: string; kbd?: string; snip?: string; label: string; run: () => void;
  /** The open plan's item it stands for: Ctrl/Cmd+K offers its actions. */
  item?: string | undefined;
  /** The value the item has now; picking goes on to another step. */
  on?: boolean; next?: boolean }
export interface Group { key: string; title: string; total: number; rows: Opt[]; more?: Opt; note?: string;
  /** Rows are left to draw as the list is scrolled (Show all). */
  grow?: boolean }
const CAP = 8;
/** How many rows Show all, and then each scroll near their end, draws: thousands at once would hold up every key. */
export const PAGE = 200;

export const kindIcon = (type: string | undefined, eff = '') => <span className="qf-ic">{type === 'rel' ? <Ico n="flag" /> : type === 'dec' ? <Ico n="scale" /> : type === 'raid' ? <Ico n="alert" /> : GLYPH[type!] ? <span className={`${GLYPH[type!]} ${eff}`}></span> : <Ico n={type === 'obj' ? 'tree' : 'gantt'} />}</span>;
export const ico = (n: string) => <span className="qf-ic"><Ico n={n} /></span>;
const TYPE_WORD: Record<string, string> = { obj: 'Objective', feat: 'Feature', task: 'Task', ms: 'Milestone', ext: 'External', rel: 'Release', dec: 'Decision', raid: 'RAID entry' };
/** Open a release on its page, a decision in the Decision log (#330), a RAID entry in its log (#328) or an item in the editor, in the open plan. */
function openHere(kind: 'item' | 'rel' | 'dec' | 'raid', id: string) {
  if (kind === 'rel') { openRel(id); setView({ selRel: id }) } else if (kind === 'dec') showDecisions(id); else if (kind === 'raid') showRaid(id); else go(id);
}

/** Close, leave Settings if it allows, then go. */
export function leave(close: () => void, f: () => void) { close(); if (leaveSettings()) f() }
/** Bring a Calendar row or the plan into view once it has drawn (it loads after the switch). */
export function whenShown(sel: string, tries = 60) {
  const el = document.querySelector(sel);
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); return }
  if (tries) requestAnimationFrame(() => whenShown(sel, tries - 1));
}
export function openCal(f: () => void) { if (!store.get().v.calendar) goCalendar(); f() }

/** The last token is a filter being typed (owner:jo): its key and what's typed so far. */
function typingFilter(q: string): { key: string; val: string; at: number } | null {
  const m = /(\w+):("?)([^"\s]*)$/.exec(q);
  return m && (FILTER_KEYS as readonly string[]).includes(m[1]!.toLowerCase()) ? { key: m[1]!.toLowerCase(), val: m[3]!.toLowerCase(), at: m.index } : null;
}
const quote = (v: string) => (/\s/.test(v) ? `"${v}"` : v);

function suggestions(q: string, S: Plan, planNames: string[], setQ: (s: string) => void): Group | null {
  const t = typingFilter(q); if (!t) return null;
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const vals = t.key === 'type' ? ['task', 'feature', 'objective', 'milestone', 'external', 'release', 'decision', 'raid']
    : t.key === 'status' ? ['todo', 'doing', 'done', 'blocked', 'ready', 'waiting', 'pending', 'committed', 'atrisk', 'delivered', 'planned', 'active', 'released', 'proposed', 'decided', 'superseded', 'open', 'closed', 'resolved', 'owned', 'accepted', 'mitigated', ...(S.statuses ?? []).map(s => s.name)]
    : t.key === 'owner' ? uniq(S.items.map(i => i.owner)) : t.key === 'release' ? uniq(S.releases.map(r => r.name))
    : t.key === 'label' ? planLabels(S.items).map(x => x.l) : t.key === 'sprint' || t.key === 'pi' ? uniq(S.items.map(i => i[t.key as 'sprint' | 'pi'] ?? '')) : uniq(planNames);
  const rows = vals.filter(v => v.toLowerCase().includes(t.val) && v.toLowerCase() !== t.val).slice(0, CAP).map((v): Opt => ({
    key: 'sg' + v, icon: ico('filter'), name: `${t.key}:${quote(v)}`, label: `Filter ${t.key} ${v}`, run: () => setQ(q.slice(0, t.at) + `${t.key}:${quote(v)} `),
  }));
  return rows.length ? { key: 'sg', title: 'Suggestions', total: rows.length, rows } : null;
}

/** close: for a pick that moves the focus itself; done: one that leaves it where search was opened. */
export interface Ctx { pool: PlanHit[]; sprints: Sprints | null; teams: Team[]; planNames: string[]; plans: PlanMeta[]; arch: PlanMeta[]; q: string; query: Query; S: Plan; cur: string | null; remote: Remote | null; remoteErr: string; more: ReadonlyMap<string, number>; close: () => void; done: () => void; setQ: (s: string) => void; grow: (k: string) => void; runCmd: (run: () => void) => void;
  /** The item search was opened on: what it is called, and what can be done with it. */
  sel: { name: string; rows: Opt[] } | null }

/** all's first rows as a group; only those drawn are built, since every key typed comes through here. */
export function capped<T>(key: string, title: string, all: readonly T[], opt: (x: T) => Opt, ctx: Ctx, total = all.length): Group {
  const n = ctx.more.get(key) ?? 0, rows = all.slice(0, n || CAP).map(opt);
  const more = !n && total > CAP ? { key: 'more' + key, icon: ico('chev-down'), name: `Show all ${total}`, label: `Show all ${total} in ${title}`, run: () => ctx.grow(key) } : undefined;
  return { key, title, total, rows, more, grow: n > 0 && rows.length < all.length };
}

export function planOpt(h: PlanHit, ctx: Ctx): Opt {
  const r: Recent = { kind: h.kind, id: h.id, plan: ctx.cur ?? undefined, name: h.name, sub: h.code };
  return { key: h.kind + h.id, item: h.kind === 'item' ? h.id : undefined, icon: kindIcon(h.kind === 'rel' ? 'rel' : h.type, h.eff), code: h.code, name: h.name, sub: h.owner, st: h.st, snip: hitSnippet(h, ctx.query),
    label: `${TYPE_WORD[h.kind === 'rel' ? 'rel' : h.type!]} ${h.code} ${h.name}${h.owner ? ', ' + h.owner : ''}${h.st ? ', ' + h.st : ''}`,
    run: () => { rememberPick(r, ctx.q); leave(ctx.close, () => {
      if (h.kind !== 'item') { openHere(h.kind, h.id); return }
      go(h.id); setTimeout(() => document.getElementById('f-name')?.focus());
    }) } };
}

/** Open another plan, then the item in it. */
function openIn(plan: string, kind: 'item' | 'rel' | 'dec' | 'raid', id: string) {
  void openPlan(plan).then(ok => { if (ok) openHere(kind, id) });
}

function remoteGroups(ctx: Ctx): Group[] {
  const r = ctx.remote; if (!r) return ctx.remoteErr ? [{ key: 'op', title: 'Other plans', total: 0, rows: [], note: ctx.remoteErr }] : [];
  const out: Group[] = [];
  if (r.items.length) out.push(capped('op', 'Other plans', r.items, x => {
    const kind = x.type === 'rel' || x.type === 'dec' || x.type === 'raid' ? x.type : 'item';
    return { key: `op${x.plan}:${x.id}`, icon: kindIcon(x.type), code: x.key, name: x.name || 'Untitled', sub: x.plan_name, st: x.owner, snip: x.snippet, label: `${TYPE_WORD[x.type] ?? 'Item'} ${x.name} in plan ${x.plan_name}`,
      run: () => { rememberPick({ kind, id: x.id, plan: x.plan, name: x.name, sub: x.plan_name }, ctx.q); leave(ctx.close, () => openIn(x.plan, kind, x.id)) } };
  }, ctx, r.items_total));
  const teams = ctx.teams;
  if (r.people.length) out.push(capped('pp', 'People', r.people, p => {
    const team = teams.find(t => t.id === p.team_id)?.name ?? '';
    return { key: 'pp' + p.id, icon: ico('user'), name: p.name, sub: team, label: `Person ${p.name}${team ? ', ' + team : ''}`,
      run: () => { rememberPick({ kind: 'person', id: String(p.id), name: p.name, sub: team, team: p.team_id }, ctx.q); leave(ctx.close, () => openPerson(p.id, p.team_id)) } };
  }, ctx));
  return out;
}
/** A plan's row: its team, and what sets it apart (archived, view only, open now) or when it last changed. */
function planRow(ctx: Ctx, p: PlanMeta): Opt {
  const name = p.name || 'Untitled plan', team = ctx.teams.find(t => t.id === p.team)?.name ?? '';
  const st = [p.id === ctx.cur && 'Open now', p.archived && 'Archived', p.my_access === 'view' && 'View only'].filter(Boolean).join(', ');
  return { key: 'pl' + p.id, icon: ico(p.archived ? 'archive' : 'gantt'), name, sub: team, st: st || ago(p.updated), label: `Plan ${name}${team ? ', ' + team : ''}${st ? ', ' + st : ''}`,
    run: () => { rememberPick({ kind: 'plan', id: p.id, name, sub: 'Plan' }, ctx.q); leave(ctx.close, () => toPlan(p.id)) } };
}
/** Live plans, then archived ones; one restored a moment ago may still be in both lists. */
function allPlans(ctx: Ctx): PlanMeta[] { const live = new Set(ctx.plans.map(p => p.id)); return [...ctx.plans, ...ctx.arch.filter(p => !live.has(p.id))] }
const RECENT_PLANS = 5;
/** With nothing typed: the plans changed last, but the open one and those already under Recent. */
function recentPlans(ctx: Ctx, picks: Recent[]): Group[] {
  const rows = ctx.plans.filter(p => p.id !== ctx.cur && !picks.some(r => r.kind === 'plan' && r.id === p.id)).sort((a, b) => b.updated - a.updated).slice(0, RECENT_PLANS).map(p => planRow(ctx, p));
  return rows.length ? [{ key: 'pr', title: 'Recent plans', total: 0, rows }] : [];
}
function openPerson(id: number, team: number | null) {
  openCal(() => { if (team !== null && people.get()?.me.role === 'admin') showCal({ team }); showView('team'); whenShown(`tr[data-person="${id}"]`) });
}
function openSprint(kind: 'sprint' | 'pi', id: number) {
  openCal(() => { showPlan(kind === 'pi' ? { zoom: 'pi', pi: id } : { zoom: 'sprint', sprint: id }); showView('team') });
}

function sprintGroup(ctx: Ctx, only: boolean): Group | null {
  const list = ctx.sprints, ws = ctx.query.words;
  if (!list || only || ctx.query.f.plan || !ws.length) return null;
  const has = (s: string) => ws.every(w => s.toLowerCase().includes(w));
  const rows: Opt[] = [
    ...list.pis.filter(p => has(p.name)).map((p): Opt => ({ key: 'pi' + p.id, icon: ico('calendar'), name: p.name, sub: 'PI', st: p.start && p.end ? dayPair(p.start, p.end).join(' – ') : '', label: `PI ${p.name}`,
      run: () => { rememberPick({ kind: 'pi', id: String(p.id), name: p.name, sub: 'PI' }, ctx.q); leave(ctx.close, () => openSprint('pi', p.id)) } })),
    ...list.sprints.filter(s => has(s.name)).map((s): Opt => ({ key: 'sp' + s.id, icon: ico('calendar'), name: s.name, sub: 'Sprint', st: dayPair(s.start, s.end).join(' – '), label: `Sprint ${s.name}`,
      run: () => { rememberPick({ kind: 'sprint', id: String(s.id), name: s.name, sub: 'Sprint' }, ctx.q); leave(ctx.close, () => openSprint('sprint', s.id)) } })),
  ];
  return rows.length ? capped('sp', 'Sprints and PIs', rows, o => o, ctx) : null;
}

function recentGroups(ctx: Ctx, rec: { picks: Recent[]; qs: string[] }): Group[] {
  const out: Group[] = [];
  if (rec.picks.length) out.push({ key: 'rc', title: 'Recent', total: rec.picks.length, rows: rec.picks.map(p => ({
    key: `rc${p.kind}${p.plan ?? ''}:${p.id}`, icon: p.kind === 'plan' ? ico('gantt') : p.kind === 'person' ? ico('user') : p.kind === 'sprint' || p.kind === 'pi' ? ico('calendar') : kindIcon(p.kind === 'item' ? 'task' : p.kind),
    name: p.name || 'Untitled', sub: p.sub, label: `Recent: ${p.name}`, item: p.kind === 'item' && p.plan === ctx.cur ? p.id : undefined,
    run: () => leave(ctx.close, () => {
      if (p.kind === 'plan') toPlan(p.id);
      else if (p.kind === 'person') openPerson(Number(p.id), p.team ?? null);
      else if (p.kind === 'sprint' || p.kind === 'pi') openSprint(p.kind, Number(p.id));
      else if (p.plan && p.plan !== ctx.cur) openIn(p.plan, p.kind, p.id);
      else openHere(p.kind, p.id);
    }),
  })) });
  if (rec.qs.length) out.push({ key: 'rq', title: 'Recent searches', total: rec.qs.length, rows: rec.qs.map(s => ({ key: 'rq' + s, icon: ico('history'), name: s, label: `Search again for ${s}`, run: () => ctx.setQ(s) })) });
  return out;
}

/** Every group for the query, in order. planHits: this plan's matching items, for Find on map. */
export function buildGroups(ctx: Ctx, rec: { picks: Recent[]; qs: string[] }): { groups: Group[]; planHits: PlanHit[] } {
  const { query, S } = ctx, empty = isEmpty(query), f = query.f;
  // What couldn't be read (too long, a bad date or number) is said first; with nothing left to search, it's all there is.
  const err: Group | null = query.err ? { key: 'qe', title: 'Search', total: 0, rows: [], note: query.err } : null;
  if (err && empty) return { groups: [err], planHits: [] };
  const only = itemOnly(query);
  const groups: Group[] = [], sg = suggestions(ctx.q, S, ctx.planNames, ctx.setQ);
  if (sg) groups.push(sg);
  if (empty) groups.push(...recentGroups(ctx, rec));
  // Actions follow the plan's items, unless the query asks for one: it starts with ">" or names one exactly.
  let acts: Group[] = [], actsFirst = false;
  if (!only && !f.plan) {
    const raw = ctx.q.trim().toLowerCase(), gt = raw.startsWith('>'), ws = gt ? raw.slice(1).split(/\s+/).filter(Boolean) : query.words;
    const hit = (s: string) => { const t = s.toLowerCase(); return ws.every(w => t.includes(w)) };
    const cs = COMMANDS.filter(c => c.on() && hit(`${c.name} ${c.words ?? ''}`));
    actsFirst = gt || cs.some(c => c.name.toLowerCase() === raw);
    const opt = (c: (typeof COMMANDS)[number]): Opt => ({ key: 'cmd' + c.id, icon: ico(c.icon), name: c.name, kbd: c.key, label: c.name, run: () => ctx.runCmd(c.run) });
    acts = CMD_GROUPS.flatMap(([g, title]) => {
      const rows = g === 'sel' ? (ctx.sel?.rows ?? []).filter(o => hit(o.name)) : cs.filter(c => c.g === g).map(opt);
      return rows.length ? [capped('cmd-' + g, g === 'sel' && ctx.sel ? `Selected: ${ctx.sel.name}` : title, rows, o => o, ctx)] : [];
    });
  }
  const named = empty || sg || ctx.q.trim().startsWith('>') ? [] : findPlans(allPlans(ctx), query, ctx.q);
  const plans = named.length ? [capped('pl', 'Plans', named, p => planRow(ctx, p), ctx)] : [], exact = named[0]?.name.toLowerCase() === ctx.q.trim().toLowerCase();
  // A plan typed in full comes first; otherwise plans follow this plan's items.
  if (exact) groups.push(...plans);
  if (empty) { groups.push(...acts.filter(g => g.key === 'cmd-sel'), ...recentPlans(ctx, rec.picks)); acts = acts.filter(g => g.key !== 'cmd-sel') }
  if (actsFirst) groups.push(...acts);
  const planHits = ctx.cur && !empty && (!f.plan || (S.title || '').toLowerCase().includes(f.plan)) ? rankHits(ctx.pool, query) : [];
  if (planHits.length) groups.push(capped('tp', 'This plan', planHits, h => planOpt(h, ctx), ctx));
  else if (ctx.cur && !empty && !sg && !(acts.length && actsFirst)) groups.push({ key: 'tp', title: 'This plan', total: 0, rows: [], note: 'Nothing matches in this plan.' });
  if (!exact) groups.push(...plans);
  if (!actsFirst) groups.push(...acts);
  if (!empty && tooLong(ctx.q, query)) groups.push({ key: 'op', title: 'Other plans', total: 0, rows: [], note: `${TOO_LONG}, so other plans aren't searched. Shorten it to search them too.` });
  else if (!empty && (query.late || query.risk)) groups.push({ key: 'op', title: 'Other plans', total: 0, rows: [], note: 'Late and at risk only apply to the open plan: other plans work out their dates when opened.' });
  else if (!empty) groups.push(...remoteGroups(ctx));
  const sp = empty ? null : sprintGroup(ctx, only);
  if (sp) groups.push(sp);
  if (f.type && typeOf(f.type) === f.type && !Object.hasOwn(TYPE_WORD, f.type)) groups.unshift({ key: 'bad', title: 'Filter', total: 0, rows: [], note: `No type called "${f.type}". Try task, feature, objective, milestone, external, release, decision or raid.` });
  if (err) groups.unshift(err);
  return { groups, planHits: planHits.filter(h => h.kind === 'item') };
}
