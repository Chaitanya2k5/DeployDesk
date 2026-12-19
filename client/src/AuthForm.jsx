import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { auth } from './api.js';

function Field({ label, icon: Icon, children, ...input }) {
  return (
    <div>
      <label htmlFor={input.name}>{label}</label>
      <div className="field">
        <Icon size={19} aria-hidden="true" />
        <input id={input.name} required {...input} />
        {children}
      </div>
    </div>
  );
}

export default function AuthForm({ register = false, onSuccess }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const action = register ? 'Create account' : 'Sign in';

  useEffect(() => { document.title = action + ' · DeployDesk'; }, [action]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      onSuccess(await auth(register ? 'register' : 'login', data));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="form-wrap">
      <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
      <p className="subtitle">
        {register ? 'Get started with DeployDesk.' : 'Sign in to your DeployDesk account.'}
      </p>
      <form className="grid grid-cols-1 gap-5" onSubmit={submit}>
        {register && (
          <Field label="Full name" icon={UserRound} name="name" autoComplete="name"
            placeholder="Your name" maxLength={80} />
        )}
        <Field label="Email address" icon={Mail} name="email" type="email"
          autoComplete="email" maxLength={254} placeholder="you@example.com" />
        <Field label="Password" icon={LockKeyhole} name="password" type={visible ? 'text' : 'password'}
          autoComplete={register ? 'new-password' : 'current-password'} minLength={8}
          maxLength={128} placeholder={register ? 'At least 8 characters' : 'Enter your password'}>
          <button type="button" className="eye" aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible(value => !value)}>
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </Field>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary mt-2" disabled={busy}>
          {busy ? (register ? 'Creating account…' : 'Signing in…') : action}
          {!busy && <ArrowRight size={19} />}
        </button>
      </form>
      <p className="mt-8 text-center text-sm font-medium text-[#586a64]">
        {register ? 'Already have an account? ' : 'Don’t have an account? '}
        <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create account'}</Link>
      </p>
    </section>
  );
}
