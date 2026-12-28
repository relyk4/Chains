// Built-in sign-in (#395): the page shown instead of the app while the server's own sign-in needs a form. First run
// (no account has a password yet) sets up the first admin with the code the server printed; otherwise sign in; after
// signing in with a temporary password, change it. Each succeeds by reloading, so the app starts signed in.
import * as Form from '@radix-ui/react-form';
import { useState, type FormEvent } from 'react';
import { auth } from '../state/api';
import { useStore } from '../state/hooks';
import { CODE_LEN, Field, FormError, NEW_MIN, NewPasswordMessages, Password, SameMessage, SetupCode, Text, useSend, val } from '../ui/authForm';
import { Logo } from '../ui/Logo';

const reload = () => location.reload();

function SignInForm() {
  const { busy, errs, send, clear } = useSend();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    send(() => auth.login(val(fd, 'login').trim(), val(fd, 'password')), reload);
  };
  return <Form.Root id="au-signin" onSubmit={submit} onChange={clear}>
    <h2>Sign in</h2>
    <Field name="login" label="Username" empty="Enter your username" err={errs.login}><Text autoFocus autoComplete="username" /></Field>
    <Field name="password" label="Password" empty="Enter your password" err={errs.password}><Password current /></Field>
    <FormError err={errs.form} />
    <Form.Submit className="btn pri au-go" id="au-go" disabled={busy}>Sign in</Form.Submit>
    <p className="hint">Forgot your password? Ask an admin or your team's PM to set a temporary one.</p>
  </Form.Root>;
}

function SetupForm() {
  const { busy, errs, setErrs, send, clear } = useSend(), [code, setCode] = useState(''), short = code.length < CODE_LEN;
  // On the button, not in submit: the browser's own check of the empty fields stops a submit first, and the code is to
  // be marked along with them.
  const check = () => { if (short) setErrs({ code: code ? `Enter all ${CODE_LEN} characters of the setup code` : 'Enter the setup code' }) };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (short) return;
    const fd = new FormData(e.currentTarget);
    send(() => auth.setup({ code, login: val(fd, 'login').trim(), name: val(fd, 'name').trim(), password: val(fd, 'password') }), reload);
  };
  return <Form.Root id="au-setup" onSubmit={submit} onChange={clear}>
    <h2>Create the first admin</h2>
    <p className="hint">Nobody can sign in yet. Make the first account; it will be an admin who can add everyone else.</p>
    <Form.Field name="code" className="field" serverInvalid={!!errs.code}>
      <span id="au-code-l">Setup code</span>
      <SetupCode value={code} onChange={v => { setCode(v); clear() }} autoFocus />
      <span className="fmsg hint">The server printed it in its console when it started, and saved it as setup-code.txt in its data folder.</span>
      {errs.code ? <Form.Message forceMatch className="fmsg ferr">{errs.code}</Form.Message> : null}
    </Form.Field>
    <Field name="name" label="Your name" empty="Enter your name" err={errs.name} hint="Shown next to your changes"><Text autoComplete="name" /></Field>
    <Field name="login" label="Username" empty="Enter a username" err={errs.login}><Text autoComplete="username" /></Field>
    <Field name="password" label="Password" empty="Enter a password" err={errs.password} hint={`At least ${NEW_MIN} characters`}><Password minLength={NEW_MIN} /><NewPasswordMessages /></Field>
    <Field name="confirm" label="Confirm password" empty="Type the password again"><Password /><SameMessage /></Field>
    <FormError err={errs.form} />
    <Form.Submit className="btn pri au-go" id="au-go" disabled={busy} onClick={check}>Create admin account</Form.Submit>
  </Form.Root>;
}

/** After signing in with a temporary password: choose your own before anything else. */
export function ChangeFields({ current, autoFocus, errs }: { current: boolean; autoFocus?: boolean; errs: Partial<Record<string, string>> }) {
  return <>
    {current ? <Field name="current" label="Current password" empty="Enter your current password" err={errs.current}><Password current autoFocus={autoFocus} /></Field> : null}
    <Field name="password" label="New password" empty="Enter a new password" err={errs.password} hint={`At least ${NEW_MIN} characters`}><Password minLength={NEW_MIN} autoFocus={autoFocus && !current} /><NewPasswordMessages /></Field>
    <Field name="confirm" label="Confirm new password" empty="Type the new password again"><Password /><SameMessage /></Field>
  </>;
}

function ForcedChange() {
  const { busy, errs, send, clear } = useSend();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The temporary password just signed in with is the session's own proof; the server asks for no current one here.
    send(() => auth.password('', val(new FormData(e.currentTarget), 'password')), reload);
  };
  return <Form.Root id="au-change" onSubmit={submit} onChange={clear}>
    <h2>Choose a new password</h2>
    <p className="hint">You signed in with a temporary password. Choose your own to go on.</p>
    <ChangeFields current={false} autoFocus errs={errs} />
    <FormError err={errs.form} />
    <Form.Submit className="btn pri au-go" id="au-go" disabled={busy}>Change password</Form.Submit>
    <button type="button" className="btn quiet au-go" id="au-out" onClick={() => { auth.logout().then(reload, reload) }}>Sign out</button>
  </Form.Root>;
}

export function SignIn() {
  const gate = useStore(s => s.gate);
  return <main className="auth" id="auth">
    <div className="auth-card">
      <div className="auth-brand"><Logo /><h1>Relyk Chains</h1></div>
      {gate === 'setup' ? <SetupForm /> : gate === 'change' ? <ForcedChange /> : <SignInForm />}
    </div>
  </main>;
}
