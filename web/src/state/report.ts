// The Status report (#332): the open plan's report page (view state `report`) and its saved reports, which live on the
// server (/api/plans/<id>/reports, decision 106), not in the plan. Its module is plan data like the Decision log: off,
// the page hides the report and the server keeps the saved ones.
import type { ReportData, Rag } from '../model/report';
import { api } from './api';
import { usePlanModOn } from './planModules';
import { setView } from './store';

/** Is the Status report on? */
export const useRepOn = () => usePlanModOn('reports');

/** A saved report as listed: at_vid is the newest version when it was saved, the next report's default starting point. */
export interface SavedMeta { id: number; ts: number; user: string; rag: Rag; since_vid: number | null; at_vid: number | null; archived: boolean }
/** What a saved report froze: the rows as rendered and the version it was compared with. */
/** links: the summary's link chip texts at save time (freezeLinks()), absent in reports saved before #353. */
export interface Frozen { report: ReportData; since: { vid: number; ts: number; note: string } | null; links?: Record<string, string> }
export interface Saved extends SavedMeta { summary: string; data: Frozen }

const url = (plan: string, rest = '') => `/api/plans/${encodeURIComponent(plan)}/reports${rest}`;
export const listReports = (plan: string) => api<SavedMeta[]>('GET', url(plan));
export const getReport = (plan: string, id: number) => api<Saved>('GET', url(plan, '/' + id));
export const saveReport = (plan: string, body: { rag: Rag; summary: string; since_vid: number | null; data: Frozen }) => api<SavedMeta>('POST', url(plan), body);

/** Archive (true) or restore (false) a saved report (#356). */
export const archiveReport = (plan: string, id: number, archived: boolean) => api<SavedMeta>('PATCH', url(plan, '/' + id), { archived });
export const deleteReport = (plan: string, id: number) => api<unknown>('DELETE', url(plan, '/' + id));

/** The open plan's Status report in the main area; saved: the saved report to show, else the one being written. */
export function showReport(saved: number | null = null) {
  setView({ report: true, selRep: saved, roadmap: false, decisions: false, raid: false, calendar: false, poker: false, retro: false, tool: null, pio: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], calOpen: false });
}
