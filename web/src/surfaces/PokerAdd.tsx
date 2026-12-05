// Scrum poker's Add stories dialog (#157): tasks from any plan, Jira keys pasted one per line, or a story typed.
import { useRef, useState, type FormEvent } from 'react';
import { compute } from '../model/compute';
import { norm } from '../model/core';
import type { Item } from '../model/types';
import { db } from '../state/api';
import { useStore } from '../state/hooks';
import { addStories, type NewStory, type Session } from '../state/poker';
import { CheckRow, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';

export type AddTab = 'plan' | 'keys' | 'type';
const TABS = [{ v: 'plan', label: 'From a plan' }, { v: 'keys', label: 'Jira keys' }, { v: 'type', label: 'Type a story' }] as const;
interface Task { it: Item; code: string; step: string }

export function AddStories({ tab, onTab, s }: { tab: AddTab | null; onTab: (t: AddTab | null) => void; s: Session }) {
  return <DialogShell open={tab !== null} onClose={() => onTab(null)} dismiss="backdrop" labelledBy="pk-add-h" id="pk-add-dlg">
    <h2 id="pk-add-h">Add stories</h2>
    <Segmented choices={TABS} value={tab ?? 'plan'} onPick={onTab} attr="data-addtab" aria-label="Add stories from" />
    {tab === 'plan' ? <FromPlan s={s} done={() => onTab(null)} /> : tab === 'keys' ? <Keys done={() => onTab(null)} /> : <Typed done={() => onTab(null)} />}
  </DialogShell>;
}

const Buttons = ({ ok, n, done }: { ok: string; n: boolean; done: () => void }) =>
  <div className="btns"><button className="btn pri" id="pk-add-ok" type="submit" disabled={!n}>{ok}</button><button className="btn" type="button" onClick={done}>Cancel</button></div>;

function FromPlan({ s, done }: { s: Session; done: () => void }) {
  const plans = useStore(st => st.plans), [pid, setPid] = useState(''), [tasks, setTasks] = useState<Task[] | null>(null), [err, setErr] = useState('');
  const [picked, setPicked] = useState<string[]>([]), asked = useRef('');
  const have = new Set(s.stories.flatMap(x => x.plan?.id === pid ? [x.plan.item] : []));
  const load = (id: string) => {
    setPid(id); setTasks(null); setPicked([]); setErr(''); asked.current = id;
    db.get(id).then(p => {
      const S = norm(p.data); if (!S) throw new Error('that plan could not be read');
      const C = compute(S);
      // Drop a reply for a plan picked before this one.
      if (asked.current === id) setTasks(C.order.filter(it => it.type === 'task').map(it => ({ it, code: C.code[it.id] ?? '', step: String(C.step[it.id] ?? '') })));
    }).catch((e: Error) => { if (asked.current === id) setErr('Couldn\'t open that plan: ' + e.message) });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const add: NewStory[] = (tasks ?? []).filter(t => picked.includes(t.it.id)).map(t => ({ plan: pid, item: t.it.id, code: t.code, step: t.step }));
    void addStories(add).then(ok => { if (ok) done() });
  };
  return <form onSubmit={submit}>
    <label className="field">Plan<Select id="pk-plan" value={pid} options={[{ v: '', l: 'Pick a plan' }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={load} /></label>
    {err ? <p className="hint ferr" role="alert">{err}</p> : null}
    {pid && !tasks && !err ? <p className="hint">Loading…</p> : null}
    {tasks ? tasks.length ? <div className="pk-tasks" id="pk-tasks" role="group" aria-label="Tasks">
      {tasks.map(t => <CheckRow key={t.it.id} cls={'pk' + (have.has(t.it.id) ? ' off' : '')} data-task={t.it.id} disabled={have.has(t.it.id)} checked={have.has(t.it.id) || picked.includes(t.it.id)}
        onChange={on => setPicked(p => on ? [...p, t.it.id] : p.filter(x => x !== t.it.id))}
        inner={<><span className="cd">{t.code}</span><span className="nm">{`${t.it.key ? t.it.key + ' ' : ''}${t.it.name || 'Untitled task'}${have.has(t.it.id) ? ' (in this session)' : ''}`}</span></>} />)}
    </div> : <p className="hint">That plan has no tasks.</p> : null}
    <Buttons ok={picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'task' : 'tasks'}` : 'Add tasks'} n={picked.length > 0} done={done} />
  </form>;
}

function Keys({ done }: { done: () => void }) {
  const [text, setText] = useState(''), keys = [...new Set(text.split(/\r?\n/).map(l => l.trim()).filter(Boolean))];
  const submit = (e: FormEvent) => { e.preventDefault(); void addStories(keys.map(key => ({ key }))).then(ok => { if (ok) done() }) };
  return <form onSubmit={submit}>
    <label className="field">Jira keys, one per line<textarea id="pk-keys-in" className="pk-keysin" value={text} onChange={e => setText(e.target.value)} placeholder={'UDM-1077\nUDM-1078'} /></label>
    <p className="hint">Each key becomes a story titled with the key. Its points stay in this session.</p>
    <Buttons ok={keys.length ? `Add ${keys.length} ${keys.length === 1 ? 'story' : 'stories'}` : 'Add stories'} n={keys.length > 0} done={done} />
  </form>;
}

function Typed({ done }: { done: () => void }) {
  const [title, setTitle] = useState(''), [desc, setDesc] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); void addStories([{ title: title.trim(), desc: desc.trim() }]).then(ok => { if (ok) done() }) };
  return <form onSubmit={submit}>
    <label className="field">Title<input id="pk-title-in" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="Spike: retry strategy" /></label>
    <label className="field">Description (optional)<textarea id="pk-desc-in" className="pk-descin" maxLength={2000} value={desc} onChange={e => setDesc(e.target.value)} /></label>
    <p className="hint">Its points stay in this session.</p>
    <Buttons ok="Add story" n={!!title.trim()} done={done} />
  </form>;
}
