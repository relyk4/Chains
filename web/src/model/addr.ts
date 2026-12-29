// The address of each page (#649), read and written in one place. A plan's own pages are #plan/<plan id>/<tab>, with
// the release, decision, entry or saved report that is open after it; Portfolio, What's new and each Team page have
// one of their own. Settings (#settings…, state/route.ts), an item's page (#item/…, itemAddr.ts) and the invite links
// of a poker session and a retro board (#poker=…, #retro=…) keep theirs. The words are what people bookmark and paste:
// never rename one; a new name for a page is a second word that reads back as the same page.
import type { View } from './types';

/** A tab of the plan: its eight views and its four pages. */
export type AddrTab = View | 'decisions' | 'raid' | 'report' | 'roadmap';
export type TeamPage = 'calendar' | 'pio' | 'poker' | 'retro' | 'standup' | 'health' | 'ideas' | 'dashboard';
/** tab null: the plan as it was last left. id: what is open on the tab (a release, a decision, an entry, a saved report). */
export type Addr = { at: 'plan'; plan: string; tab: AddrTab | null; id: string | null } | { at: 'team'; page: TeamPage } | { at: 'portfolio' } | { at: 'news' };

const TAB: Record<AddrTab, string> = { map: 'map', grid: 'grid', gantt: 'gantt', rel: 'releases', board: 'board', backlog: 'backlog', metrics: 'metrics', story: 'story-map',
  decisions: 'decisions', raid: 'risks', report: 'report', roadmap: 'roadmap' };
const TEAM: Record<TeamPage, string> = { calendar: 'calendar', pio: 'objectives', poker: 'poker', retro: 'retros', standup: 'standup', health: 'health', ideas: 'ideas', dashboard: 'dashboard' };
const back = <K extends string>(o: Record<K, string>) => new Map((Object.keys(o) as K[]).map(k => [o[k], k]));
const TAB_OF = back(TAB), TEAM_OF = back(TEAM);
/** The tabs that can have something open: the id norm() allows, and a saved report's number. */
const OPEN: Partial<Record<AddrTab, RegExp>> = { rel: /^[\w-]{1,64}$/, decisions: /^[\w-]{1,64}$/, raid: /^[\w-]{1,64}$/, report: /^\d{1,15}$/ };
const PLAN = /^#plan\/([\w-]{1,64})(?:\/([a-z-]{1,20})(?:\/([\w-]{1,64}))?)?$/;

/** The page an address names, or null when it is none of these. A tab this build doesn't know still opens its plan. */
export function parseAddr(hash: string): Addr | null {
  if (hash === '#portfolio') return { at: 'portfolio' };
  if (hash === '#news') return { at: 'news' };
  const t = /^#team\/([a-z]{1,20})$/.exec(hash);
  if (t) { const page = TEAM_OF.get(t[1]!); return page ? { at: 'team', page } : null }
  const m = PLAN.exec(hash);
  if (!m) return null;
  const tab = m[2] === undefined ? null : TAB_OF.get(m[2]) ?? null, id = tab && m[3] !== undefined && OPEN[tab]?.test(m[3]) ? m[3] : null;
  return { at: 'plan', plan: m[1]!, tab, id };
}
/** The plan an address opens, or null. */
export const addrPlan = (hash: string) => { const a = parseAddr(hash); return a?.at === 'plan' ? a.plan : null };
export const planHash = (plan: string, tab: AddrTab, id?: string | number | null) => `#plan/${plan}/${TAB[tab]}` + (id != null && OPEN[tab]?.test(String(id)) ? '/' + id : '');
export const teamHash = (page: TeamPage) => '#team/' + TEAM[page];
