// Settings, Integrations: the Calendar sync card (#358). While on, the admin lists the hosts people's
// calendar addresses may be on; each person pastes their own address in the Calendar (Sync my calendar).
import { useState } from 'react';
import { CheckRow } from '../ui/controls';
import { IntCard, useIntCard } from './intCard';
import { fieldBad, type IntApi } from './Integrations';

export interface CalAdmin { enabled: boolean; hosts: string[]; ca_file: string; allow_http: boolean }

export function CalHosts({ c, locked, a }: { c: CalAdmin; locked: boolean; a: IntApi }) {
  const [hosts, setHosts] = useState(c.hosts.join(', ')), [ca, setCa] = useState(c.ca_file), [http, setHttp] = useState(c.allow_http);
  const card = useIntCard('calendar', c, !!c.hosts.length, a), { s, edit } = card;
  const badHosts = fieldBad('calendar', 'hosts', s), badCa = fieldBad('calendar', 'ca_file', s);
  return <IntCard card={card} title="Calendar sync" use="Use Calendar sync" start="Fill in the settings below, then Save to turn Calendar sync on." locked={locked}
    btns={<button className="btn pri" id="cal-save" data-ia="save" disabled={locked} onClick={() => void card.save({ hosts, ca_file: ca, allow_http: http })}>Save</button>}>
    <p className="hint">People bring time off in from their own calendars by pasting each calendar's secret iCal address in the Calendar (Sync my calendar). The server fetches it every few hours, only from the hosts listed here.</p>
    <div className="icard-f">
      <div><label className="field">Allowed calendar hosts<input id="cal-hosts" value={hosts} onChange={e => edit(setHosts)(e.target.value)} placeholder="calendar.google.com, outlook.office365.com" autoComplete="off" disabled={locked} {...badHosts.attrs} /></label>{badHosts.err}
        <p className="hint">Separate them with commas; a host also allows its subdomains.</p></div>
      <div><label className="field">CA bundle on the server<input id="cal-ca" value={ca} onChange={e => edit(setCa)(e.target.value)} placeholder="/etc/pki/tls/certs/agency-ca.pem" autoComplete="off" disabled={locked} {...badCa.attrs} /></label>{badCa.err}
        <p className="hint">A PEM file, for an in-house calendar server.</p></div>
      <div className="ifw"><CheckRow cls="ckf" id="cal-http" checked={http} onChange={edit(setHttp)} disabled={locked} inner={<span>Allow plain http:// addresses<span className="hint">Sends the secret address unencrypted. Test setups only.</span></span>} /></div>
    </div>
  </IntCard>;
}
