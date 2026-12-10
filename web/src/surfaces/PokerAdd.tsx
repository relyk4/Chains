// Scrum poker's Add stories dialog (#157): tasks from any plan (filter, select all, by feature, objective or release,
// only unestimated, shift-click ranges), Jira keys pasted one per line, or a story typed.
import { useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { compute } from '../model/compute';
import { norm } from '../model/core';
import type { Item } from '../model/types';
import { db } from '../state/api';
import { useStore } from '../state/hooks';
import { addStories, type NewStory, type Session } from '../state/poker';
import { toast } from '../state/store';
import { Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Skeleton } from '../ui/parts';

export type AddTab = 'plan' | 'keys' | 'type';
const TABS = [
  { v: 'plan', label: <><Ico n="map" />From a plan</> },
  { v: 'keys', label: <><Ico n="link" />Jira keys</> },
  { v: 'type', label: <><Ico n="pencil" />Type a story</> },
] as const;
/** A task and what it can be picked by: its feature, objective and release (ids, '' for none). */
interface Task { it: Item; code: string; step: string; feat: string; obj: string; rel: string }
interface Loaded { tasks: Task[]; groups: { v: string; l: string }[] }

const stories = (n: number) => `${n} ${n === 1 ? 'story' : 'stories'}`;

/** Add, then say how many went in; true when they did. */
async function add(list: NewStory[]) {
  const ok = await addStories(list);
  if (ok) toast(list.length === 1 ? 'Story added.' : `${stories(list.length)} added.`);
  return ok;
}

export function AddStories({ tab, onTab, s }: { tab: AddTab | null; onTab: (t: AddTab | null) => void; s: Session }) {
  return <DialogShell open={tab !== null} onClose={() => onTab(null)} dismiss="backdrop" labelledBy="pk-add-h" id="pk-add-dlg">
    <h2 id="pk-add-h">Add stories</h2>
    <Segmented choices={TABS} value={tab ?? 'plan'} onPick={onTab} attr="data-addtab" aria-label="Add stories from" />
    {tab === 'plan' ? <FromPlan s={s} done={() => onTab(null)} /> : tab === 'keys' ? <Keys done={() => onTab(null)} /> : <Typed done={() => onTab(null)} />}
  </DialogShell>;
}

const Buttons = ({ ok, n, done }: { ok: string; n: boolean; done: () => void }) =>
  <div className="btns"><button className="btn pri" id="pk-add-ok" type="submit" disabled={!n}><Ico n="plus" />{ok}</button><button className="btn" type="button" onClick={done}>Cancel</button></div>;

function loadPlan(data: unknown): Loaded {
  const S = norm(data); if (!S) throw new Error('that plan could not be read');
  const C = compute(S), map = C.map, rels = new Map(S.releases.map(r => [r.id, r.name]));
  const tasks = C.order.filter(it => it.type === 'task').map(it => {
    const f = it.parent ? map[it.parent] : undefined, feat = f?.type === 'feat' ? f.id : '';
    const o = f?.type === 'feat' && f.parent ? map[f.parent] : f;
    return { it, code: C.code[it.id] ?? '', step: String(C.step[it.id] ?? ''), feat, obj: o?.type === 'obj' ? o.id : '', rel: C.relOf[it.id] ?? '' };
  });
  const name = (id: string) => `${C.code[id] ? C.code[id] + ' ' : ''}${map[id]?.name || 'Untitled'}`;
  const uniq = (k: 'feat' | 'obj' | 'rel') => [...new Set(tasks.map(t => t[k]).filter(Boolean))];
  return {
    tasks,
    groups: [
      ...uniq('obj').map(id => ({ v: 'obj:' + id, l: `Objective ${name(id)}` })),
      ...uniq('feat').map(id => ({ v: 'feat:' + id, l: `Feature ${name(id)}` })),
      ...uniq('rel').map(id => ({ v: 'rel:' + id, l: `Release ${rels.get(id) || 'Untitled'}` })),
    ],
  };
}

function FromPlan({ s, done }: { s: Session; done: () => void }) {
  const plans = useStore(st => st.plans), [pid, setPid] = useState(''), [got, setGot] = useState<Loaded | null>(null), [err, setErr] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [q, setQ] = useState(''), [open, setOpen] = useState(true);
  const asked = useRef(''), last = useRef(-1), shift = useRef(false);
  const have = useMemo(() => new Set(s.stories.flatMap(x => x.plan?.id === pid ? [x.plan.item] : [])), [s.stories, pid]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return (got?.tasks ?? []).filter(t => !have.has(t.it.id) && (!open || t.it.sp === undefined)
      && (!words || `${t.code} ${t.it.key ?? ''} ${t.it.name} ${t.it.owner}`.toLowerCase().includes(words)));
  }, [got, have, q, open]);
  // Ticks hidden by the filter still count: Add takes every ticked task not yet in the session.
  const sel = (got?.tasks ?? []).filter(t => picked.has(t.it.id) && !have.has(t.it.id)), nShown = shown.filter(t => picked.has(t.it.id)).length;
  const all = shown.length > 0 && nShown === shown.length;
  const load = (id: string) => {
    setPid(id); setGot(null); setPicked(new Set()); setErr(''); asked.current = id; last.current = -1;
    db.get(id).then(p => {
      const l = loadPlan(p.data);
      // Drop a reply for a plan picked before this one.
      if (asked.current === id) setGot(l);
    }).catch((e: Error) => { if (asked.current === id) setErr('Couldn\'t open that plan: ' + e.message) });
  };
  const set = (ids: string[], on: boolean) => setPicked(p => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id) } return n });
  // Shift-click sets every row from the last one clicked to this one, to this one's new state.
  const tick = (i: number, on: boolean) => {
    const from = shift.current && last.current >= 0 ? Math.min(last.current, i) : i, to = shift.current && last.current >= 0 ? Math.max(last.current, i) : i;
    set(shown.slice(from, to + 1).map(t => t.it.id), on);
    last.current = i;
  };
  const by = (v: string) => {
    const [k, id] = v.split(':') as ['feat' | 'obj' | 'rel', string];
    const ids = shown.filter(t => t[k] === id).map(t => t.it.id);
    set(ids, true);
    if (!ids.length) toast('Nothing to add there with these filters.');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void add(sel.map(t => ({ plan: pid, item: t.it.id, code: t.code, step: t.step }))).then(ok => { if (ok) done() });
  };
  return <form onSubmit={submit}>
    <label className="field">Plan<Select id="pk-plan" value={pid} options={[{ v: '', l: 'Pick a plan' }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={load} /></label>
    {err ? <p className="hint ferr" role="alert">{err}</p> : null}
    {pid && !got && !err ? <Skeleton label="Loading" /> : null}
    {got ? <>
      <div className="pk-pickbar">
        <span className="srch"><Ico n="search" /><input id="pk-filter" type="search" aria-label="Filter tasks" placeholder="Filter tasks" value={q} onChange={e => { setQ(e.target.value); last.current = -1 }} /></span>
        {got.groups.length ? <Select id="pk-by" value="" aria-label="Select by feature, objective or release" options={[{ v: '', l: 'Select by…' }, ...got.groups]} onChange={v => { if (v) by(v) }} /> : null}
      </div>
      <div className="pk-pickbar">
        <label className="pk-ck"><Checkbox id="pk-all" checked={all ? true : nShown ? 'indeterminate' : false} disabled={!shown.length} onChange={() => set(shown.map(t => t.it.id), !all)} />Select all</label>
        <label className="pk-ck"><Checkbox id="pk-unest" checked={open} onChange={v => { setOpen(v); last.current = -1 }} />Only unestimated</label>
        <span className="pk-sp" />
        <span className="pk-count" id="pk-count" aria-live="polite">{`${sel.length} selected, ${shown.length} shown`}</span>
      </div>
      {shown.length ? <div className="pk-tasks" id="pk-tasks" role="group" aria-label="Tasks">
        {shown.map((t, i) => <label key={t.it.id} className="pk" data-task={t.it.id} onClickCapture={(e: MouseEvent) => { shift.current = e.shiftKey }}>
          <Checkbox checked={picked.has(t.it.id)} onChange={on => tick(i, on)} />
          <span className="cd">{t.code}</span><span className="nm">{`${t.it.key ? t.it.key + ' ' : ''}${t.it.name || 'Untitled task'}`}</span>
          {t.it.sp !== undefined ? <em>{`${t.it.sp} SP`}</em> : null}
        </label>)}
      </div> : <p className="hint pk-none2">{got.tasks.length ? 'No tasks match. Everything here is in the session, estimated or filtered out.' : 'That plan has no tasks.'}</p>}
      {have.size ? <p className="hint">{`${stories(have.size)} from this plan already in the session.`}</p> : null}
    </> : null}
    <Buttons ok={sel.length ? `Add ${stories(sel.length)}` : 'Add stories'} n={sel.length > 0} done={done} />
  </form>;
}

function Keys({ done }: { done: () => void }) {
  const [text, setText] = useState(''), keys = [...new Set(text.split(/[\r\n,]+/).map(l => l.trim()).filter(Boolean))];
  const submit = (e: FormEvent) => { e.preventDefault(); void add(keys.map(key => ({ key }))).then(ok => { if (ok) done() }) };
  return <form onSubmit={submit}>
    <label className="field">Jira keys, one per line<textarea id="pk-keys-in" className="pk-keysin" value={text} onChange={e => setText(e.target.value)} placeholder={'UDM-1077\nUDM-1078'} /></label>
    <p className="hint">Each key becomes a story titled with the key. Its points stay in this session.</p>
    <Buttons ok={keys.length ? `Add ${stories(keys.length)}` : 'Add stories'} n={keys.length > 0} done={done} />
  </form>;
}

function Typed({ done }: { done: () => void }) {
  const [title, setTitle] = useState(''), [desc, setDesc] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); void add([{ title: title.trim(), desc: desc.trim() }]).then(ok => { if (ok) done() }) };
  return <form onSubmit={submit}>
    <label className="field">Title<input id="pk-title-in" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="Spike: retry strategy" /></label>
    <label className="field">Description (optional)<textarea id="pk-desc-in" className="pk-descin" maxLength={2000} value={desc} onChange={e => setDesc(e.target.value)} /></label>
    <p className="hint">Its points stay in this session.</p>
    <Buttons ok="Add story" n={!!title.trim()} done={done} />
  </form>;
}
