// The sections of an item's page (#754), in the order they show. The page draws whatever this list holds, so a new
// section is one more entry here and nothing in ItemPage.tsx (web/ARCHITECTURE.md, Adding a section to the item page).
import { useCallback, type ComponentType } from 'react';
import { checkTxt } from '../model/core';
import { featsOf, tasksUnder } from '../model/compute';
import { linksText } from '../model/textLinks';
import type { Computed, Decision, Item, ItemType, Plan, Raid } from '../model/types';
import { addRow } from '../state/items';
import { linkOpens } from '../state/itemPage';
import { statuses, stOf } from '../model/statuses';
import { Ico } from '../ui/Icon';
import { Checklist } from './Checklist';
import { Activity } from './ItemActivity';
import { ItemMap, litOn, mapSay } from './ItemMap';
import { Details } from './ItemDetails';
import { DepBlock, featFlow, FeatFlow, FeatureList, NotesF, type Change } from './ItemEditor';
import { ItemDecisions } from './decparts';
import { ItemChip } from './edparts';
import { ItemFiles } from './ItemFiles';
import { hasMrs, ItemMrs } from './ItemMrs';
import { ItemRaid } from './raidparts';

/** What a section is drawn from. */
export interface PageItem {
  S: Plan; C: Computed; it: Item;
  /** The plan on the server. */
  pid: string;
  signedIn: boolean;
  /** This item's decisions and risks & issues; null while their module is off. */
  decs: Decision[] | null; raid: Raid[] | null;
  /** Its recorded changes, newest first; null while they load, or a message when they can't. */
  changes: Change[] | string | null;
}
export interface ItemSection {
  id: string; title: string;
  /** The kinds it applies to; every kind without it. */
  kinds?: readonly ItemType[];
  /** Shown only when this holds. */
  when?: (p: PageItem) => boolean;
  /** What is set inside, said beside its title. */
  say?: (p: PageItem) => string;
  /** say: for a section that learns its summary as it loads (Files). */
  Body: ComponentType<PageItem & { say: (s: string) => void }>;
  /** The body turns its own fields off for someone who may only view, since some of it still works for them. */
  free?: boolean;
}

function Notes({ it }: PageItem) { return <NotesF it={it} /> }
function Check({ it }: PageItem) { return <Checklist it={it} /> }
function Links({ C, it }: PageItem) {
  const opens = linkOpens.use();
  return <div className="itp-links" {...litOn}><DepBlock key={`${it.id}:${opens}`} C={C} it={it} H="h4" />{it.type === 'feat' ? <FeatFlow C={C} it={it} H="h4" /> : null}</div>;
}
function Tasks({ S, C, it }: PageItem) {
  const ts = tasksUnder(C, it), L = statuses(S);
  return <>
    <div className="ilist">{ts.length ? ts.map(t => <ItemChip key={t.id} C={C} d={t.id} all meta={<span className="muted">{stOf(L, t).name}</span>} />) : <p className="muted">No tasks yet.</p>}</div>
    <div className="btns"><button className="btn sm" data-act="add-task" onClick={() => { addRow('task', it.id) }}><Ico n="plus" />Add task</button></div>
  </>;
}
function Features({ C, it }: PageItem) {
  return <>
    <FeatureList C={C} it={it} />
    <div className="btns"><button className="btn sm" data-act="add-feat" onClick={() => { addRow('feat', it.id) }}><Ico n="plus" />Add feature</button></div>
  </>;
}
function Files({ pid, it, say }: PageItem & { say: (s: string) => void }) {
  return <ItemFiles key={pid + ':' + it.id} pid={pid} id={it.id} onCount={n => say(n ? String(n) : '')} />;
}
function Mrs({ pid, it, say }: PageItem & { say: (s: string) => void }) {
  const k = (it.key || '').trim(), count = useCallback((n: number) => { say(n ? String(n) : '') }, [say]);
  return <ItemMrs key={pid + ':' + k} pid={pid} k={k} onCount={count} />;
}
function Decs({ it, decs }: PageItem) { return decs ? <ItemDecisions ds={decs} id={it.id} /> : null }
function Raids({ it, raid }: PageItem) { return raid ? <ItemRaid rs={raid} id={it.id} /> : null }

function linksSay({ C, it }: PageItem) {
  const { waits, feeds } = it.type === 'feat' ? featFlow(C, it) : { waits: C.links(it), feeds: C.succL[it.id] ?? [] };
  return `waits on ${waits.length}, ${feeds.length} waiting on this`;
}

export const SECTIONS: readonly ItemSection[] = [
  { id: 'details', title: 'Details', Body: Details },
  { id: 'notes', title: 'Description', say: ({ S, C, it }) => linksText(it.notes || '', S, C).trim() ? '' : 'none yet', Body: Notes },
  { id: 'check', title: 'Checklist', say: ({ it }) => checkTxt(it), Body: Check },
  { id: 'map', title: 'Dependency map', say: mapSay, free: true, Body: ItemMap },
  { id: 'links', title: 'Linked tickets', kinds: ['task', 'feat', 'ms', 'ext'], say: linksSay, Body: Links },
  { id: 'tasks', title: 'Tasks', kinds: ['feat'], say: ({ C, it }) => `${tasksUnder(C, it).filter(t => t.status === 'done').length} of ${tasksUnder(C, it).length} done`, Body: Tasks },
  { id: 'features', title: 'Features', kinds: ['obj'], say: ({ C, it }) => String(featsOf(C, it).length), Body: Features },
  { id: 'files', title: 'Files', Body: Files },
  { id: 'mrs', title: 'Merge requests', when: ({ S, it }) => hasMrs(S, it.key || ''), Body: Mrs },
  { id: 'decs', title: 'Decisions', when: p => p.decs !== null, say: p => p.decs?.length ? String(p.decs.length) : '', Body: Decs },
  { id: 'raid', title: 'Risks & issues', when: p => p.raid !== null, say: p => p.raid?.length ? `${p.raid.filter(r => r.status === 'open').length} open of ${p.raid.length}` : '', Body: Raids },
  { id: 'activity', title: 'Activity', free: true, Body: Activity },
];

/** The sections an item's page shows, in order. */
export const sectionsFor = (p: PageItem) => SECTIONS.filter(s => (!s.kinds || s.kinds.includes(p.it.type)) && (!s.when || s.when(p)));
