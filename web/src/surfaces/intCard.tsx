// The Calendar sync and Chat and webhooks cards' common part (Settings, Integrations): only the head row while off, and a
// switch that turns it on or off (#398) without dropping what was saved.
import type { ReactNode } from 'react';
import type { ApiError } from '../state/api';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { intApi, refused, sayText, type IntApi } from './Integrations';

/** ready: enough is saved for the switch to turn it on. */
export function useIntCard<T extends { enabled: boolean }>(kind: 'calendar' | 'webhook', c: T, ready: boolean, a: IntApi) {
  const on = c.enabled || !!a.on[kind], tell = (text: string, bad?: boolean) => a.setSay(x => ({ ...x, [kind]: { text, bad } }));
  const put = async (b: Record<string, unknown>) => {
    const n = await intApi<T>('PUT', '/api/integrations/' + kind, b);
    a.setIntg(g => g && { ...g, [kind]: n }); a.setOn(o => { const x = { ...o }; delete x[kind]; return x });
  };
  /** bad: a refusal shows as an error, on the field it names. */
  const failed = async (err: unknown, bad: boolean) => {
    const e = err as ApiError;
    if (e.body?.admin) { await a.load(); tell(e.message) }
    else if (bad) refused(a, kind, e);
    else tell(e.message);
  };
  // The switch saves at once; with nothing to use yet it opens the settings instead, and Save turns it on.
  const toggle = async (want: boolean) => {
    if (want && !ready) { a.setOn(o => ({ ...o, [kind]: true })); a.redraw(kind); return }
    try { await put({ enabled: want }); a.redraw(kind) }
    catch (err) { await failed(err, false) }
  };
  const save = async (fields: Record<string, unknown>) => {
    try { await put({ enabled: on, ...fields }); a.redraw(kind, { text: 'Saved.' }) }
    catch (err) { await failed(err, true) }
  };
  return { kind, on, enabled: c.enabled, s: a.say[kind], dirty: !!a.dirty[kind], tell, failed, toggle, save, edit: <V,>(set: (v: V) => void) => (v: V) => { set(v); a.markDirty(kind) } };
}

/** use: the switch's name. start: what to do first, while it isn't on yet. btns: the buttons under the settings. */
export function IntCard({ card, title, use, start, locked, btns, children }: { card: ReturnType<typeof useIntCard>; title: string; use: string; start: string; locked: boolean; btns: ReactNode; children: ReactNode }) {
  const { kind, on, enabled, s, dirty, toggle } = card;
  return <div className={'icard' + (on ? '' : ' off')} data-int={kind} data-dirty={on && dirty ? '' : undefined}>
    <div className="icard-hd"><h4>{title}</h4>{enabled ? <span className="chip ok"><Ico n="check" />On</span> : <span className="chip">{on ? 'Not saved yet' : 'Off'}</span>}
      <span className="grow"></span><Checkbox role="switch" className="tgl" data-ion="" aria-label={use} checked={on} disabled={locked} onChange={v => void toggle(v)} /></div>
    {on ? <>
      {enabled ? null : <p className="hint">{start}</p>}
      {children}
      <div className="btns">{btns}<p className={'hint' + (s?.bad ? ' ferr' : '')} role="status">{sayText(s)}</p></div>
    </> : s ? <p className="hint ferr" role="status">{s.text}</p> : null}
  </div>;
}
