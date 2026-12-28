// Settings, Integrations: the Calendar sync card (#358). Like a tracker's card, it is only its head row while off, and
// its switch turns sync on or off (#398) without dropping the hosts or anyone's address. While on, the admin lists the
// hosts people's calendar addresses may be on; each person pastes their own address in the Calendar (Sync my calendar).
import { useState } from 'react';
import type { ApiError } from '../state/api';
import { CheckRow } from '../ui/controls';
import { Checkbox } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { fieldBad, intApi, refused, sayText, type IntApi } from './Integrations';

export interface CalAdmin { enabled: boolean; hosts: string[]; ca_file: string; allow_http: boolean }

export function CalHosts({ c, locked, a }: { c: CalAdmin; locked: boolean; a: IntApi }) {
  const [hosts, setHosts] = useState(c.hosts.join(', ')), [ca, setCa] = useState(c.ca_file), [http, setHttp] = useState(c.allow_http);
  const on = c.enabled || !!a.on.calendar, s = a.say.calendar, edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); a.markDirty('calendar') };
  const put = async (b: Record<string, unknown>) => {
    const n = await intApi<CalAdmin>('PUT', '/api/integrations/calendar', b);
    a.setIntg(g => g && { ...g, calendar: n }); a.setOn(o => { const x = { ...o }; delete x.calendar; return x });
  };
  const badHosts = fieldBad('calendar', 'hosts', s), badCa = fieldBad('calendar', 'ca_file', s);
  const failed = async (err: unknown, bad: boolean) => {
    const e = err as ApiError;
    if (e.body?.admin) { await a.load(); a.setSay(x => ({ ...x, calendar: { text: e.message } })) }
    else if (bad) refused(a, 'calendar', e);
    else a.setSay(x => ({ ...x, calendar: { text: e.message } }));
  };
  // The switch saves at once; with no host listed yet it opens the settings instead, and Save turns sync on.
  const toggle = async (want: boolean) => {
    if (want && !c.hosts.length) { a.setOn(o => ({ ...o, calendar: true })); a.redraw('calendar'); return }
    try { await put({ enabled: want }); a.redraw('calendar') }
    catch (err) { await failed(err, false) }
  };
  const save = async () => {
    try { await put({ enabled: on, hosts, ca_file: ca, allow_http: http }); a.redraw('calendar', { text: 'Saved.' }) }
    catch (err) { await failed(err, true) }
  };
  const chip = c.enabled ? <span className="chip ok"><Ico n="check" />On</span> : <span className="chip">{a.on.calendar ? 'Not saved yet' : 'Off'}</span>;
  const hd = <div className="icard-hd"><h4>Calendar sync</h4>{chip}<span className="grow"></span><Checkbox role="switch" className="tgl" data-ion="" aria-label="Use Calendar sync" checked={on} disabled={locked} onChange={v => void toggle(v)} /></div>;
  if (!on) return <div className="icard off" data-int="calendar">{hd}{s ? <p className="hint ferr" role="status">{s.text}</p> : null}</div>;
  return <div className="icard" data-int="calendar" data-dirty={a.dirty.calendar ? '' : undefined}>
    {hd}
    {c.enabled ? null : <p className="hint">Fill in the settings below, then Save to turn Calendar sync on.</p>}
    <p className="hint">People bring time off in from their own calendars by pasting each calendar's secret iCal address in the Calendar (Sync my calendar). The server fetches it every few hours, only from the hosts listed here.</p>
    <div className="icard-f">
      <div><label className="field">Allowed calendar hosts<input id="cal-hosts" value={hosts} onChange={e => edit(setHosts)(e.target.value)} placeholder="calendar.google.com, outlook.office365.com" autoComplete="off" disabled={locked} {...badHosts.attrs} /></label>{badHosts.err}
        <p className="hint">Separate them with commas; a host also allows its subdomains.</p></div>
      <div><label className="field">CA bundle on the server<input id="cal-ca" value={ca} onChange={e => edit(setCa)(e.target.value)} placeholder="/etc/pki/tls/certs/agency-ca.pem" autoComplete="off" disabled={locked} {...badCa.attrs} /></label>{badCa.err}
        <p className="hint">A PEM file, for an in-house calendar server.</p></div>
      <div className="ifw"><CheckRow cls="ckf" id="cal-http" checked={http} onChange={edit(setHttp)} disabled={locked} inner={<span>Allow plain http:// addresses<span className="hint">Sends the secret address unencrypted. Test setups only.</span></span>} /></div>
    </div>
    <div className="btns"><button className="btn pri" id="cal-save" data-ia="save" disabled={locked} onClick={() => void save()}>Save</button><p className={'hint' + (s?.bad ? ' ferr' : '')} role="status">{sayText(s)}</p></div>
  </div>;
}
