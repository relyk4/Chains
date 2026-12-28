// Settings, Integrations: the Chat and webhooks card (#415). The address is a secret, so the server only ever says
// its host; typing a new one replaces it.
import { useState } from 'react';
import { CheckRow } from '../ui/controls';
import { IntCard, useIntCard } from './intCard';
import { fieldBad, intApi, type IntApi } from './Integrations';

export interface HookAdmin { enabled: boolean; allow_http: boolean; host: string }

export function HookCard({ c, locked, a }: { c: HookAdmin; locked: boolean; a: IntApi }) {
  const [url, setUrl] = useState(''), [http, setHttp] = useState(c.allow_http);
  const card = useIntCard('webhook', c, !!c.host, a), { s, edit, tell } = card;
  const badUrl = fieldBad('webhook', 'url', s), [testing, setTesting] = useState(false);
  const test = async () => {
    if (testing) return;
    setTesting(true); tell('Sending…');
    try { const r = await intApi<{ ok: boolean; message: string }>('POST', '/api/integrations/webhook/test'); tell(r.message, !r.ok) }
    catch (err) { await card.failed(err, true) }
    setTesting(false);
  };
  return <IntCard card={card} title="Chat and webhooks" use="Post plan changes" start="Paste the webhook address below, then Save to turn posts on." locked={locked}
    btns={<><button className="btn pri" id="hook-save" data-ia="save" disabled={locked} onClick={() => void card.save({ url, allow_http: http })}>Save</button>
      <button className="btn" id="hook-test" disabled={locked || !c.enabled} aria-disabled={testing} aria-busy={testing} onClick={() => void test()}>{testing ? 'Sending…' : 'Send a test message'}</button></>}>
    <p className="hint">Posts each change to a plan open to everyone, at most once a minute per plan, to a Slack or Microsoft Teams incoming webhook or any address that takes JSON. Restricted plans are never posted.</p>
    <div className="icard-f">
      <div><label className="field">Webhook address<input id="hook-url" type="password" value={url} onChange={e => edit(setUrl)(e.target.value)} placeholder={c.host ? `Saved, on ${c.host}. Paste a new one to replace it.` : 'https://hooks.slack.com/services/…'} autoComplete="off" disabled={locked} {...badUrl.attrs} /></label>{badUrl.err}
        <p className="hint">The address is a secret: anyone holding it can post to the channel. It is kept with the server's tokens, not in backups.</p></div>
      <div className="ifw"><CheckRow cls="ckf" id="hook-http" checked={http} onChange={edit(setHttp)} disabled={locked} inner={<span>Allow plain http:// addresses<span className="hint">Sends plan changes unencrypted. Test setups only.</span></span>} /></div>
    </div>
  </IntCard>;
}
