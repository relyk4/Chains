// Settings, Integrations: the Calendar sync card (#358). The admin lists the hosts people's calendar addresses may be
// on; with none, calendar sync is off. Each person pastes their own address in the Calendar (Sync my calendar).
import { useState } from 'react';
import type { ApiError } from '../state/api';
import { CheckRow } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { intApi, type IntApi } from './Integrations';

export interface CalAdmin { hosts: string[]; ca_file: string; allow_http: boolean }

export function CalHosts({ c, locked, a }: { c: CalAdmin; locked: boolean; a: IntApi }) {
  const [hosts, setHosts] = useState(c.hosts.join(', ')), [ca, setCa] = useState(c.ca_file), [http, setHttp] = useState(c.allow_http);
  const s = a.say.calendar, edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); a.markDirty('calendar') };
  const save = async () => {
    try {
      const n = await intApi<CalAdmin>('PUT', '/api/integrations/calendar', { hosts, ca_file: ca, allow_http: http });
      a.setIntg(g => g && { ...g, calendar: n }); a.redraw('calendar', { text: 'Saved.' });
    } catch (err) {
      const e = err as ApiError;
      if (e.body?.admin) { await a.load(); a.setSay(x => ({ ...x, calendar: { text: e.message } })) }
      else a.setSay(x => ({ ...x, calendar: { text: e.message, bad: true } }));
    }
  };
  return <div className="icard" data-int="calendar" data-dirty={a.dirty.calendar ? '' : undefined}>
    <div className="icard-hd"><h4>Calendar sync</h4>{c.hosts.length ? <span className="chip ok"><Ico n="check" />On</span> : <span className="chip">Off</span>}</div>
    <p className="hint">People bring time off in from their own calendars by pasting each calendar's secret iCal address in the Calendar (Sync my calendar). The server fetches it every few hours, only from the hosts listed here.</p>
    <div className="icard-f">
      <div><label className="field">Allowed calendar hosts<input id="cal-hosts" value={hosts} onChange={e => edit(setHosts)(e.target.value)} placeholder="calendar.google.com, outlook.office365.com" autoComplete="off" disabled={locked} /></label>
        <p className="hint">Separate them with commas; a host also allows its subdomains. If you leave it empty, calendar sync is off.</p></div>
      <div><label className="field">CA bundle on the server<input id="cal-ca" value={ca} onChange={e => edit(setCa)(e.target.value)} placeholder="/etc/pki/tls/certs/agency-ca.pem" autoComplete="off" disabled={locked} /></label>
        <p className="hint">A PEM file, for an in-house calendar server.</p></div>
      <div className="ifw"><CheckRow cls="ckf" id="cal-http" checked={http} onChange={edit(setHttp)} disabled={locked} inner={<span>Allow plain http:// addresses<span className="hint">Sends the secret address unencrypted. Test setups only.</span></span>} /></div>
    </div>
    <div className="btns"><button className="btn pri" id="cal-save" data-ia="save" disabled={locked} onClick={() => void save()}>Save</button><p className={'hint' + (s?.bad ? ' ferr' : '')} role="status">{s?.text ?? ''}</p></div>
  </div>;
}
