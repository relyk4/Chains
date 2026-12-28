// Setting the shared filter (v.flt) from its two places: the toolbar's Filter menu and the Backlog's quick filters (#744).
import type { Flt } from '../model/types';
import { setFlt } from './store';

/** Sets the filter without the parts that are off, so a saved filter stays small. */
export const putFlt = (f: Flt) => setFlt({ hide: f.hide, compact: f.compact, ...f.stuck ? { stuck: true } : {}, ...f.owner ? { owner: true } : {}, ...f.owners?.length ? { owners: f.owners } : {}, ...f.teams?.length ? { teams: f.teams } : {}, ...f.mine !== undefined ? { mine: f.mine } : {}, ...f.labels?.length ? { labels: f.labels } : {}, ...f.sts?.length ? { sts: f.sts } : {}, ...f.q?.trim() ? { q: f.q } : {}, ...f.sprints?.length ? { sprints: f.sprints } : {}, ...f.rels?.length ? { rels: f.rels } : {}, ...f.feats?.length ? { feats: f.feats } : {} });
/** list with x in it or not, compared by key. */
export const flip = (list: readonly string[] | undefined, x: string, on: boolean, key: (s: string) => string = s => s) => { const rest = (list ?? []).filter(y => key(y) !== key(x)); return on ? [...rest, x] : rest };
