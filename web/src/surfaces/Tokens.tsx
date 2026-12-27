// Settings > Access tokens (#710): make, see and revoke your access tokens (#707), and for an admin everyone's. Shown
// only while the module is on and you may use it. The secret shows once, in the dialog that made it, as the calendar
// feed's address does (Subscribe.tsx): the server keeps only its hash.
import * as Form from '@radix-ui/react-form';
import { useEffect, useState, type FormEvent } from 'react';
import { dayNum, isoDay, today } from '../../../shared/dates';
import { ago, toast } from '../state/store';
import { people, type Role } from '../state/team';
import { allTokens, makeToken, myTokens, revokeToken, type OwnedToken, type Token } from '../state/tokens';
import { Field, FormError, Text, useSend, val } from '../ui/authForm';
import { Segmented } from '../ui/controls';
import { DateField } from '../ui/DateField';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Empty, Skeleton } from '../ui/parts';

const ROLE_AS: Record<Role, string> = { admin: 'an admin', pm: 'a PM', member: 'a member' };
const ROLE_NAME: Record<Role, string> = { admin: 'Admin', pm: 'PM', member: 'Member' };
/** A YYYY-MM-DD day as "Mar 21, 2027". */
const longDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
/** How long a new token lasts unless you pick another day. */
const DEFAULT_DAYS = 90;

/** The secret, once: Copy, the warning that it won't be shown again, and where a program sends it. */
function Secret({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false), [err, setErr] = useState('');
  const copy = () => {
    // navigator.clipboard is missing on plain-http pages reached by IP, so a missing API fails like a refusal.
    Promise.resolve().then(() => navigator.clipboard.writeText(secret)).then(() => { setCopied(true); setErr('') }, () => setErr('Copy didn\'t work here: select the token and copy it yourself.'));
  };
  const mcp = location.origin + '/ext/mcp', base = location.origin + '/ext/api/';
  return <>
    <label className="field">Your token<span className="feed-row">
      <input id="tok-secret" readOnly value={secret} onFocus={e => e.currentTarget.select()} />
      <button type="button" className="btn" id="tok-copy" onClick={copy}><Ico n={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy'}</button>
    </span></label>
    <p className="hint" id="tok-once">Copy it now; for safety it won't be shown again. Anyone who has it can act as you until it expires or you revoke it.</p>
    {err ? <p className="ferr" role="alert">{err}</p> : null}
    <label className="field">Address for an AI app (MCP)<input id="tok-mcp" readOnly value={mcp} onFocus={e => e.currentTarget.select()} /></label>
    <label className="field">Address for scripts (the API)<input id="tok-base" readOnly value={base} onFocus={e => e.currentTarget.select()} /></label>
    <p className="hint">The app or script sends the token as <code>Authorization: Bearer &lt;token&gt;</code>.</p>
  </>;
}

/** New token…: a name and an expiry (a day, 90 days on to start with, or Never), then the secret once. */
function NewToken({ role, onMade }: { role: Role; onMade: () => void }) {
  const [open, setOpen] = useState(false), [dirty, setDirty] = useState(false), [secret, setSecret] = useState('');
  const [mode, setMode] = useState<'date' | 'never'>('date'), [day, setDay] = useState('');
  const { busy, errs, setErrs, send, clear } = useSend();
  const start = () => { setDay(isoDay(dayNum(today())! + DEFAULT_DAYS)); setMode('date'); setSecret(''); setErrs({}); setDirty(false); setOpen(true) };
  // The secret goes with the dialog: nothing keeps it once it closes.
  const close = () => { setOpen(false); setSecret('') };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (mode === 'date' && !day) { setErrs({ expires: 'Pick a day, or Never' }); return }
    const name = val(new FormData(e.currentTarget), 'name').trim();
    send(async () => { const t = await makeToken(name, mode === 'never' ? null : day); setSecret(t.token); onMade() }, () => setDirty(false));
  };
  return <>
    <button className="btn sm pri" id="tok-new" onClick={start}><Ico n="plus" />New token</button>
    <DialogShell open={open} onClose={close} className="pt-dlg" id="tok-dlg" labelledBy="tok-h" dismiss={secret ? 'none' : 'form'} dirty={dirty}>
      <h2 id="tok-h">{secret ? 'Your new token' : 'New access token'}</h2>
      {/* Once made, only Done closes it, so a stray click or Esc can't lose the secret before it's copied. */}
      {secret ? <><Secret secret={secret} />
        <div className="btns"><span className="grow"></span><button type="button" className="btn pri" id="tok-done" onClick={close}>Done</button></div></>
        : <Form.Root id="tok-form" onSubmit={submit} onChange={() => { setDirty(true); clear() }}>
          <p className="tok-can" id="tok-can"><Ico n="lock" />{`This token can do everything you can do in Relyk Chains as ${ROLE_AS[role]}. It can't make tokens, sign in or set passwords.`}</p>
          <Field name="name" label="Name" err={errs.name} hint="Say what uses it, such as Claude or a nightly script."><Text autoFocus autoComplete="off" /></Field>
          <div className="field" role="group" aria-labelledby="tok-exp-l"><span id="tok-exp-l">Expires</span>
            <div className="tok-exp">
              <Segmented aria-labelledby="tok-exp-l" id="tok-exp" attr="data-exp" value={mode} onPick={m => { setMode(m); setDirty(true); clear() }}
                choices={[{ v: 'date', label: 'On a day' }, { v: 'never', label: 'Never' }]} />
              {mode === 'date' ? <DateField id="tok-day" aria-label="Expiry day" value={day} min={today()} clearable={false}
                onChange={v => { setDay(v); setDirty(true); clear() }} onRefuse={() => setErrs({ expires: 'Pick today or a later day' })} /> : null}
            </div>
            {errs.expires ? <span className="fmsg ferr" role="alert">{errs.expires}</span> : null}
          </div>
          <FormError err={errs.form} />
          <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={close}>Cancel</button>
            <Form.Submit className="btn pri" id="tok-make" disabled={busy}>Create</Form.Submit></div>
        </Form.Root>}
    </DialogShell>
  </>;
}

/** Revoke asks first: programs using the token stop at once. */
function Revoke({ t, onClose, onDone }: { t: Token | OwnedToken; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const owner = 'person' in t ? t.person.name : '';
  const go = () => {
    setBusy(true); setErr('');
    revokeToken(t.id).then(() => { onClose(); onDone(); toast(`Revoked "${t.name}".`) }, (e: Error) => { setBusy(false); setErr(e.message) });
  };
  return <DialogShell open onClose={onClose} className="pt-dlg" id="tok-rev-dlg" labelledBy="tok-rev-h" onOpenAutoFocus={focusCancel} dismiss="backdrop">
    <h2 id="tok-rev-h">{`Revoke "${t.name}"?`}</h2>
    <p>{`${owner ? `${owner}'s programs` : 'Programs'} using this token stop working at once. This can't be undone.`}</p>
    <FormError err={err} />
    <div className="btns"><span className="grow"></span><button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn danger" id="tok-rev-yes" disabled={busy} onClick={go}><Ico n="trash" />Revoke</button></div>
  </DialogShell>;
}

/** A list of tokens; with owners, each one's name and role first (an admin's Everyone's tokens). */
function Table({ id, list, onRevoke }: { id: string; list: (Token | OwnedToken)[]; onRevoke: (t: Token | OwnedToken) => void }) {
  const owners = list.some(t => 'person' in t);
  return <table className="tok-t" id={id}>
    <thead><tr>{owners ? <><th>Owner</th><th className="tok-opt">Role</th></> : null}<th>Name</th><th className="tok-opt">Made</th><th>Expires</th>
      <th className="tok-opt">Last used</th><th><span className="vh">Revoke</span></th></tr></thead>
    <tbody>{list.map(t => <tr key={t.id} data-tok={t.id} className={t.expired ? 'off' : undefined}>
      {'person' in t ? <><td>{t.person.name}</td><td className="tok-opt">{t.person.role ? ROLE_NAME[t.person.role] : ''}</td></> : null}
      <td>{t.name}</td>
      <td className="tok-opt">{ago(t.created)}</td>
      <td>{t.expires === null ? 'Never' : t.expired ? `Expired ${longDay(t.expires)}` : longDay(t.expires)}</td>
      <td className="tok-opt">{t.last_used === null ? 'Not yet' : ago(t.last_used)}</td>
      <td><button className="btn sm quiet danger" data-tok-revoke={t.id} aria-label={`Revoke ${t.name}${'person' in t ? `, ${t.person.name}'s` : ''}`} onClick={() => onRevoke(t)}>Revoke</button></td>
    </tr>)}</tbody>
  </table>;
}

export function Tokens() {
  const me = people.use()?.me, admin = me?.role === 'admin';
  const [mine, setMine] = useState<Token[] | null>(null), [all, setAll] = useState<OwnedToken[] | null>(null);
  const [seq, setSeq] = useState(0), [revoking, setRevoking] = useState<Token | OwnedToken | null>(null);
  const reload = () => setSeq(n => n + 1);
  useEffect(() => {
    let live = true;
    myTokens().then(l => { if (live) setMine(l) }, (e: Error) => { if (live) { setMine(l => l ?? []); toast('Couldn\'t load your tokens: ' + e.message) } });
    if (admin) allTokens().then(l => { if (live) setAll(l) }, (e: Error) => { if (live) toast('Couldn\'t load everyone\'s tokens: ' + e.message) });
    return () => { live = false };
  }, [seq, admin]);
  if (!me) return <Skeleton label="Loading" />;
  return <div id="tok-sec">
    <p className="hint">A token lets a script or an AI assistant act as you through the API. It can do what you can do, until it expires or you revoke it. History names the token beside you.</p>
    <div className="btns"><NewToken role={me.role} onMade={reload} /></div>
    <h4 className="tok-sub" id="tok-mine-h">Your tokens</h4>
    {!mine ? <Skeleton label="Loading your tokens" /> : mine.length ? <Table id="tok-mine" list={mine} onRevoke={setRevoking} />
      : <Empty id="tok-none" icon="lock">You have no tokens.</Empty>}
    {admin ? <>
      <h4 className="tok-sub" id="tok-all-h">Everyone's tokens</h4>
      {!all ? <Skeleton label="Loading everyone's tokens" /> : all.length ? <Table id="tok-all" list={all} onRevoke={setRevoking} />
        : <Empty id="tok-all-none" icon="lock">Nobody has a token.</Empty>}
    </> : null}
    {revoking ? <Revoke t={revoking} onClose={() => setRevoking(null)} onDone={reload} /> : null}
  </div>;
}
