// People & teams with built-in sign-in (#395): an admin or PM adds someone with a temporary password, and sets a new
// temporary one or turns password sign-in off from a person's ⋯ menu (#428). The server decides who may (`can`).
import * as Form from '@radix-ui/react-form';
import { useState, type FormEvent } from 'react';
import { NAME_MAX } from '../../../shared/plan';
import { toast } from '../state/store';
import { addPerson, dropPassword, ROLE_LABEL, setTempPassword, type People as P, type Person, type Role } from '../state/team';
import { Field, FormError, NEW_MIN, NewPasswordMessages, Password, Text, useSend, val } from '../ui/authForm';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

const TEMP_HINT = 'They choose their own at their first sign-in.';

/** Add person: the toolbar's button and its dialog with username, display name, temporary password and, for an admin,
 * a team and a role (a PM's join theirs as members). */
export function AddPerson({ data }: { data: P }) {
  const { me, team } = data, admin = me.role === 'admin', myTeam = admin ? '' : String(me.team_id ?? '');
  const [open, setOpen] = useState(false), [dirty, setDirty] = useState(false), [teamId, setTeamId] = useState(myTeam), [role, setRole] = useState<Role>('member');
  const { busy, errs, setErrs, send, clear } = useSend();
  const close = () => { setErrs({}); setDirty(false); setTeamId(myTeam); setRole('member'); setOpen(false) };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget), login = val(fd, 'login').trim();
    send(() => addPerson({ login, name: val(fd, 'name').trim(), password: val(fd, 'password'), team_id: teamId ? +teamId : null, ...admin ? { role } : {} }),
      () => { close(); toast(`Added ${login}. Give them their temporary password.`) });
  };
  const teams = data.teams.filter(t => !t.follows);
  return <>
    <button className="btn sm pri" id="pt-add-open" onClick={() => setOpen(true)}><Ico n="plus" />Add person</button>
    <DialogShell open={open} onClose={close} className="pt-dlg" id="pt-add-dlg" labelledBy="pt-add-h" dismiss="form" dirty={dirty}>
      <h2 id="pt-add-h">Add person</h2>
      <Form.Root className="pt-addp" id="pt-addp" onSubmit={submit} onChange={() => { clear(); setDirty(true) }}>
        <Field name="login" label="Username" empty="Enter a username" err={errs.login}><Text autoFocus autoComplete="off" /></Field>
        <Field name="name" label="Display name" err={errs.name}><Form.Control type="text" autoComplete="off" maxLength={NAME_MAX} /></Field>
        <Field name="password" label="Temporary password" empty="Enter a temporary password" err={errs.password} hint={TEMP_HINT}><Password minLength={NEW_MIN} /><NewPasswordMessages /></Field>
        {admin ? <div className="two">
          <div className="field">Team<Select id="pt-addp-team" aria-label="Team" value={teamId} onChange={v => { setTeamId(v); setDirty(true) }} options={[{ v: '', l: 'No team' }, ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /></div>
          <div className="field">Role<Select id="pt-addp-role" aria-label="Role" value={role} onChange={v => { setRole(v as Role); setDirty(true) }} options={(['member', 'pm', 'admin'] as Role[]).map(r => ({ v: r, l: ROLE_LABEL[r] }))} /></div>
        </div> : <p className="hint">{`They join ${team?.name ?? 'your team'} as a member.`}</p>}
        <FormError err={errs.form} />
        <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={close}>Cancel</button><Form.Submit className="btn pri" id="pt-addp-go" disabled={busy}><Ico n="plus" />Add person</Form.Submit></div>
      </Form.Root>
    </DialogShell>
  </>;
}

/** From a person's ⋯ menu: a new temporary password ('set'), or password sign-in off ('off'). `self`: it is the
 * viewer's own account, which they are signed out of at once (#691). */
export function PasswordDialog({ p, mode, self, onClose }: { p: Person; mode: 'set' | 'off'; self: boolean; onClose: () => void }) {
  const { busy, errs, setErrs, send, clear } = useSend();
  const close = () => { setErrs({}); onClose() };
  const who = p.name || p.login;
  if (mode === 'set') {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      send(() => setTempPassword(p, val(new FormData(e.currentTarget), 'password')), () => { close(); toast(`${who} has a new temporary password and can sign in with it now. Their sign-ins were ended.`) });
    };
    return <DialogShell open onClose={close} className="pt-dlg" id="pt-pwd-dlg" labelledBy="pt-pwd-h" dismiss="backdrop">
      <h2 id="pt-pwd-h">Set temporary password</h2>
      <Form.Root data-pwd={p.id} onSubmit={submit} onChange={clear}>
        <Field name="password" label={`Temporary password for ${who}`} empty="Enter a temporary password" err={errs.password} hint={TEMP_HINT}><Password autoFocus minLength={NEW_MIN} /><NewPasswordMessages /></Field>
        <FormError err={errs.form} />
        <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={close}>Cancel</button><Form.Submit className="btn pri" disabled={busy}>Set password</Form.Submit></div>
      </Form.Root>
    </DialogShell>;
  }
  // Nothing to turn off, so nothing to warn about (#772).
  if (p.only_admin) return <DialogShell open onClose={close} className="pt-dlg" id="pt-off-dlg" labelledBy="pt-off-h" dismiss="backdrop">
    <h2 id="pt-off-h">Turn off password sign-in</h2>
    <p>{`${self ? 'You are' : `${who} is`} the only admin who can sign in. Give another admin a password first: without one, nobody can manage people, modules or access.`}</p>
    <div className="btns"><span className="grow"></span><button className="btn" onClick={close}>Close</button></div>
  </DialogShell>;
  return <DialogShell open onClose={close} className="pt-dlg" id="pt-off-dlg" labelledBy="pt-off-h" onOpenAutoFocus={focusCancel} dismiss="backdrop">
    <h2 id="pt-off-h">Turn off password sign-in</h2>
    <p>{self ? 'This is your own account. You will be signed out now and can\'t sign in with a password again until another admin sets you a temporary one.'
      : `${who} won't be able to sign in with a password, and their sign-ins end now.`}</p>
    <FormError err={errs.form} />
    <div className="btns"><span className="grow"></span><button className="btn" onClick={close}>Cancel</button>
      <button className="btn danger" data-pwd-off-yes={p.id} disabled={busy} onClick={() => send(() => dropPassword(p), () => { close(); toast(`Password sign-in is off for ${who}.`) })}>Turn off</button></div>
  </DialogShell>;
}
