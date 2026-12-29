// The sidebar's Export, beside Import (#1073, decision 291): the open plan as a file (plan JSON, CSV, Jira CSV) and,
// while the Dependency map is on screen, the map as a picture or a PDF (state/mapExport.ts). The sidebar shows on every
// page, so the menu starts with the name of the plan it exports; with no plan open the button is off and says so.
import { csv, exportText, jiraCsv } from '../model/export';
import { fileSafe } from '../model/fileName';
import type { Computed, Plan } from '../model/types';
import { download } from '../state/api';
import { useStore } from '../state/hooks';
import { exportPdf, exportPng } from '../state/mapExport';
import { setView, store } from '../state/store';
import { Ico } from '../ui/Icon';
import { Item, Menu } from '../ui/menus';
import { Tip } from '../ui/Tip';

/** onPlan: the plan's own views are the page, so its map can be on screen. */
export function ExportMenu({ onPlan }: { onPlan: boolean }) {
  const has = useStore(s => s.cur !== null), name = useStore(s => s.plan.S.title.trim()) || 'Untitled plan', map = useStore(s => s.v.view === 'map') && onPlan;
  // The plan is read as the file is asked for, and the phone's drawer closes so the "Downloaded" message shows.
  const file = (ext: string, text: (S: Plan, C: Computed) => string, type?: string) => () => { const { S, C } = store.get().plan; setView({ railOpen: false }); download('relyk-chains-' + fileSafe(S.title) + ext, text(S, C), type) };
  const picture = (go: () => Promise<void>) => () => { setView({ railOpen: false }); void go() };
  return <Menu id="export" label={`Export ${name}`}
    trigger={<Tip tip={has ? 'Save the open plan as a file, or its map as a picture' : 'Open a plan to export it'} wrap={!has}><button className="btn" id="export-btn" disabled={!has}><Ico n="download" />Export</button></Tip>}>
    <p className="cm-hd" id="export-of">{name}</p>
    <p className="fh" aria-hidden="true">This plan as a file</p>
    <Item data-m="json" aria-label="Download plan file (JSON)" onSelect={file('.json', exportText)}><Ico n="download" />Plan file (JSON)</Item>
    <Item data-m="csv" aria-label="Download CSV" onSelect={file('.csv', csv, 'text/csv')}><Ico n="download" />CSV</Item>
    <Item data-m="jira" aria-label="Download for Jira (CSV)" onSelect={file('-jira.csv', jiraCsv, 'text/csv')}><Ico n="download" />For Jira (CSV)</Item>
    {map ? <>
      <p className="fh" aria-hidden="true">The map as a picture</p>
      <Item data-m="png" aria-label="Export map as image (PNG)" onSelect={picture(() => exportPng(false))}><Ico n="download" />Image (PNG)</Item>
      <Item data-m="pngl" aria-label="Export map as image in the light theme (PNG)" onSelect={picture(() => exportPng(true))}><Ico n="sun" />Image, light theme (PNG)</Item>
      <Item data-m="pdf" aria-label="Export map as PDF (print)" onSelect={picture(exportPdf)}><Ico n="download" />PDF</Item>
    </> : null}
  </Menu>;
}
