// People & teams with built-in sign-in (#395): an admin or PM adds someone with a temporary password, and sets a new
// temporary one or turns password sign-in off from a person's details panel. The server decides who may (`can`).
import * as Form from '@radix-ui/react-form';
import { useState, type FormEvent } from 'react';
import { toast } from '../state/store';
import { addPerson, dropPassword, setTempPassword, type People as P, type Person } from '../state/team';
import { Field, FormError, NEW_MIN, NewPasswordMessages, Password, Text, useSend, val } from '../ui/authForm';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

const TEMP_HINT = 'They choose their own at their first sign-in.';

/** Add person: sign-in name, display name, temporary password and, for an admin, a team (a PM's join theirs). */
export function AddPerson({ data }: { data: P }) {
  const { me, team } = data, admin = me.role === 'admin';
  const [open, setOpen] = useState(false), [teamId, setTeamId] = useState(admin ? '' : String(me.team_id ?? ''));
  const { busy, errs, setErrs, send, clear } = useSend();
  const close = () => { setErrs({}); setOpen(false) };
  if (!open) return <button className="btn sm quiet" id="pt-add-open" onClick={() => setOpen(true)}><Ico n="plus" />Add person</button>;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget), login = val(fd, 'login').trim();
    send(() => addPerson({ login, name: val(fd, 'name').trim(), password: val(fd, 'password'), team_id: teamId ? +teamId : null }),
      () => { close(); toast(`Added ${login}. Give them their temporary password.`) });
  };
  const teams = data.teams.filter(t => !t.follows);
  return <Form.Root className="pt-addp" id="pt-addp" onSubmit={submit} onChange={clear}>
    <Field name="login" label="Sign-in name" err={errs.login}><Text autoFocus autoComplete="off" /></Field>
    <Field name="name" label="Display name" err={errs.name}><Form.Control type="text" autoComplete="off" /></Field>
    <Field name="password" label="Temporary password" err={errs.password} hint={TEMP_HINT}><Password minLength={NEW_MIN} /><NewPasswordMessages /></Field>
    {admin ? <div className="field">Team<Select id="pt-addp-team" aria-label="Team" value={teamId} onChange={setTeamId} options={[{ v: '', l: 'No team' }, ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /></div>
      : <p className="hint">{`They join ${team?.name ?? 'your team'} as a member.`}</p>}
    <FormError err={errs.form} />
    <div className="btns"><Form.Submit className="btn pri" id="pt-addp-go" disabled={busy}><Ico n="plus" />Add person</Form.Submit><button type="button" className="btn quiet" onClick={close}>Cancel</button></div>
  </Form.Root>;
}

/** In a person's details panel: a new temporary password, and turning password sign-in off (asked twice). */
export function PasswordActions({ p }: { p: Person }) {
  const [mode, setMode] = useState<'' | 'set' | 'off'>('');
  const { busy, errs, setErrs, send, clear } = useSend();
  const close = () => { setErrs({}); setMode('') };
  const who = p.name || p.login;
  if (mode === 'set') {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      send(() => setTempPassword(p, val(new FormData(e.currentTarget), 'password')), () => { close(); toast(`${who} has a new temporary password. Their sign-ins were ended.`) });
    };
    return <Form.Root className="pt-wide" data-pwd={p.id} onSubmit={submit} onChange={clear}>
      <Field name="password" label={`Temporary password for ${who}`} err={errs.password} hint={TEMP_HINT}><Password autoFocus minLength={NEW_MIN} /><NewPasswordMessages /></Field>
      <FormError err={errs.form} />
      <div className="btns"><Form.Submit className="btn sm pri" disabled={busy}>Set password</Form.Submit><button type="button" className="btn sm quiet" onClick={close}>Cancel</button></div>
    </Form.Root>;
  }
  if (mode === 'off') return <div className="pt-wide" role="group" aria-label={`Turn off password sign-in for ${who}`}>
    <p className="hint">{`${who} won't be able to sign in with a password, and their sign-ins end now.`}</p>
    <FormError err={errs.form} />
    <div className="btns"><button className="btn sm danger" data-pwd-off-yes={p.id} autoFocus disabled={busy} onClick={() => send(() => dropPassword(p), () => { close(); toast(`Password sign-in is off for ${who}.`) })}>Turn off</button>
      <button className="btn sm quiet" onClick={close}>Cancel</button></div>
  </div>;
  return <div className="pt-wide btns">
    <button className="btn sm" data-pwd-set={p.id} onClick={() => setMode('set')}><Ico n="lock" />Set temporary password</button>
    {p.has_password ? <button className="btn sm quiet" data-pwd-off={p.id} onClick={() => setMode('off')}><Ico n="unlock" />Turn off password sign-in</button> : null}
  </div>;
}
