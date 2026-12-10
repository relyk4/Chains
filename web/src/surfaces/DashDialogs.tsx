// The dashboard's two dialogs (#486): the gallery that adds a widget, and one widget's settings.
import { useState } from 'react';
import { WEEKS, newWidget, type Kind, type Widget, type Width } from '../state/dashboard';
import { useStore } from '../state/hooks';
import { planOptions } from '../state/planNames';
import { CheckRow, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { FieldGroup } from '../ui/parts';
import { KIND, titleOf } from './DashWidgets';

const WIDTHS = [{ v: '1', label: 'Narrow' }, { v: '2', label: 'Wide' }, { v: '3', label: 'Full' }] as const;
const UNITS = [{ v: 'sp', label: 'Story points' }, { v: 'count', label: 'Tasks' }] as const;

/** The kinds on offer, each with why it can't be added when it can't. */
export function AddWidget({ off, onAdd, onClose }: { off: Partial<Record<Kind, string>>; onAdd: (w: Widget) => void; onClose: () => void }) {
  const plans = planOptions(useStore(s => s.plans)), kinds = (Object.keys(KIND) as Kind[]);
  const [kind, setKind] = useState<Kind | null>(kinds.find(k => !off[k]) ?? null), [plan, setPlan] = useState('');
  const pid = plans.some(x => x.v === plan) ? plan : plans[0]?.v ?? '', needPlan = kind !== null && kind !== 'velocity';
  const ok = kind !== null && !off[kind] && (!needPlan || !!pid);
  return <DialogShell open onClose={onClose} className="dw-dlg" id="db-add-dlg" labelledBy="db-add-h" dismiss="any">
    <h2 id="db-add-h">Add a widget</h2>
    <div className="dw-gal" role="radiogroup" aria-labelledby="db-add-h">
      {kinds.map(k => <button key={k} type="button" role="radio" className="dw-kind" data-kind={k} aria-checked={kind === k} disabled={!!off[k]}
        onClick={() => setKind(k)} onKeyDown={e => {
          const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const on = kinds.filter(x => !off[x]), next = on[(on.indexOf(k) + d + on.length) % on.length];
          if (next) { setKind(next); (e.currentTarget.parentElement?.querySelector(`[data-kind="${next}"]`) as HTMLElement | null)?.focus() }
        }} tabIndex={kind === k ? 0 : -1}>
        <Ico n={KIND[k].icon} /><span className="dw-kn">{KIND[k].name}</span><span className="dw-ka">{off[k] ?? KIND[k].about}</span>
      </button>)}
    </div>
    {needPlan ? plans.length ? <label className="field">Plan<Select id="db-plan" value={pid} onChange={setPlan} options={plans} /></label>
      : <p className="hint">There is no plan to chart yet. Make one first.</p> : null}
    <div className="btns">
      <span className="grow"></span>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn pri" id="db-pin" disabled={!ok} onClick={() => { if (kind) onAdd(newWidget(kind, needPlan ? pid : null)) }}><Ico n="plus" />Add widget</button>
    </div>
  </DialogShell>;
}

/** One widget's settings: its title, plan, time window or unit, and size. */
export function WidgetSettings({ w, onSave, onClose }: { w: Widget; onSave: (w: Widget) => void; onClose: () => void }) {
  const plans = planOptions(useStore(s => s.plans)), [d, setD] = useState(w), dirty = d !== w;
  const set = (x: Partial<Widget>) => setD(o => ({ ...o, ...x }));
  const save = () => { const t = d.title?.trim(); const n = { ...d }; if (t) n.title = t; else delete n.title; onSave(n) };
  return <DialogShell open onClose={onClose} className="dw-dlg" id="db-set-dlg" labelledBy="db-set-h" dismiss="form" dirty={dirty}>
    <h2 id="db-set-h">{`${titleOf(w)} settings`}</h2>
    <form className="dw-form" onSubmit={e => { e.preventDefault(); save() }}>
      <label className="field">Title<input id="db-title" value={d.title ?? ''} placeholder={KIND[w.kind].name} maxLength={80} onChange={e => set({ title: e.target.value })} /></label>
      {w.kind !== 'velocity' ? <label className="field">Plan<Select id="db-set-plan" value={d.plan ?? ''} onChange={v => set({ plan: v })}
        options={plans.some(x => x.v === d.plan) ? plans : [{ v: d.plan ?? '', l: 'Pick a plan' }, ...plans]} /></label> : null}
      {w.kind === 'flow' ? <FieldGroup label="Time window" labelId="db-weeks-l">
        <Segmented aria-labelledby="db-weeks-l" attr="data-weeks" value={String(d.weeks ?? 4)} onPick={v => set({ weeks: +v })}
          choices={WEEKS.map(n => ({ v: String(n), label: `${n} weeks` }))} /></FieldGroup> : null}
      {w.kind === 'burndown' ? <FieldGroup label="Count" labelId="db-unit-l">
        <Segmented aria-labelledby="db-unit-l" attr="data-unit" value={d.unit ?? 'sp'} onPick={v => set({ unit: v })} choices={UNITS} /></FieldGroup> : null}
      <FieldGroup label="Width" labelId="db-w-l">
        <Segmented aria-labelledby="db-w-l" attr="data-w" value={String(d.w) as '1'} onPick={v => set({ w: +v as Width })} choices={WIDTHS} /></FieldGroup>
      <CheckRow cls="ckf" id="db-tall" checked={d.tall} onChange={v => set({ tall: v })} inner={<span>Tall: twice the height</span>} />
      <div className="btns">
        <span className="grow"></span>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="db-set-save" disabled={!dirty || (w.kind !== 'velocity' && !plans.some(x => x.v === d.plan))}>Save</button>
      </div>
    </form>
  </DialogShell>;
}
