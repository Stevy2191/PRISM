import { useEffect, useState } from 'react';
import { useLocation, Navigate } from 'react-router-dom';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import api, { errMessage } from '../api/api';
import Notice from '../components/ui/Notice';
import CodeForm from '../components/signin/CodeForm';
import AuthenticatorSetup from '../components/signin/AuthenticatorSetup';
import PasskeyButton from '../components/signin/PasskeyButton';
import NewPasskey from '../components/signin/NewPasskey';
import { askForPasskey, createPasskey, passkeysWorkHere } from '../components/signin/passkeys';
import RecoveryCodes from '../components/signin/RecoveryCodes';
import SignInBoard from '../components/splitflap/SignInBoard';

const TITLES = { code: 'Second step', setup: 'Set up your second step', passkey: 'Create a passkey', recovery: 'Save your recovery codes', DIRECTORY_WAITING: 'Waiting for approval', DIRECTORY_NO_ACCESS: 'You don\'t have access' };
// The password was right, but the directory account can't come in (yet).
const STOPPED = ['DIRECTORY_WAITING', 'DIRECTORY_NO_ACCESS'];
const startAuthenticator = () => api.post('/auth/login/authenticator').then((r) => r.data);

export default function Login() {
  const { user, login, finishLogin, loading } = useAuth();
  const { settings } = useSettings();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState('password'); // password | code | setup | passkey | recovery, or one of STOPPED
  const [methods, setMethods] = useState(undefined); // what the account does its second step with
  const [passkeys, setPasskeys] = useState(false); // whether they work at this address
  const [signedIn, setSignedIn] = useState(null); // held back until the recovery codes are saved
  const [ssoProviders, setSsoProviders] = useState([]);

  // Configured sign-on providers, if any. A failure here is not worth
  // surfacing — the password form still works, so it just means no buttons.
  useEffect(() => {
    let cancelled = false;
    api.get('/sso/providers')
      .then(({ data }) => { if (!cancelled) setSsoProviders(data.providers || []); })
      .catch(() => {});
    api.get('/auth/login/options')
      .then(({ data }) => { if (!cancelled) setPasskeys(passkeysWorkHere(data.passkeyOrigin)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // A failed sign-on redirects back here with the reason in the query string
  // (the callback cannot render an error itself — it is an API route).
  useEffect(() => {
    const ssoError = new URLSearchParams(location.search).get('ssoError');
    if (ssoError) setError(ssoError);
  }, [location.search]);

  if (!loading && user) {
    const dest = location.state?.from?.pathname || '/dashboard';
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const next = await login(username, password);
      setMethods(next.methods);
      setStep(next.secondStep);
      setPassword('');
    } catch (err) {
      setError(errMessage(err, 'Login failed'));
      if (STOPPED.includes(err.response?.data?.code)) { setStep(err.response.data.code); setPassword(''); }
    } finally {
      setSubmitting(false);
    }
  };

  const startOver = () => {
    setError('');
    setStep('password');
    setPassword('');
  };
  // The time allowed for the second step ran out: back to the password.
  const orStartOver = (request) => request.catch((err) => {
    if (err.response?.data?.code !== 'SIGN_IN_ENDED') throw err;
    startOver();
    setError(errMessage(err));
    return null;
  });

  const submitCode = async (body) => {
    const res = await orStartOver(api.post('/auth/login/second-step', body));
    if (res) await finishLogin(res.data);
  };
  const signInWithPasskey = async () => {
    const response = await askForPasskey('/auth/login/passkey/options');
    await finishLogin((await api.post('/auth/login/passkey', { response })).data);
  };
  const passkeyAsSecondStep = async () => {
    const secondStep = true;
    const response = await orStartOver(askForPasskey('/auth/login/passkey/options', { secondStep }));
    const res = response && await orStartOver(api.post('/auth/login/passkey', { response, secondStep }));
    if (res) await finishLogin(res.data);
  };
  const setUpPasskey = async (name) => {
    const response = await orStartOver(createPasskey('/auth/login/new-passkey/options'));
    if (response) await finishSetup(api.post('/auth/login/new-passkey', { response, name }));
  };
  const confirmSetup = (body) => finishSetup(api.post('/auth/login/authenticator/confirm', body));
  const finishSetup = async (request) => {
    const res = await orStartOver(request);
    if (!res) return;
    if (!res.data.recoveryCodes) { await finishLogin(res.data); return; }
    setSignedIn(res.data);
    setStep('recovery');
  };

  const detectCaps = (e) => {
    if (typeof e.getModifierState === 'function') setCapsLock(e.getModifierState('CapsLock'));
  };

  const wordmark = settings.appName || settings.branding?.appName || 'PRISM';
  const tagline = settings.branding?.tagline || 'Project & Request Integrated Service Manager';

  return (
    <div className="relative min-h-screen overflow-hidden" style={{ backgroundColor: 'var(--color-bg)' }}>
      <SignInBoard name={wordmark} tagline={tagline} />

      <main className="flap-page relative flex min-h-screen flex-col items-center justify-center px-5 pt-8">
        <h1 className="sr-only">{`Sign in to ${wordmark}`}</h1>
        <div className="card w-full max-w-[400px] rounded-[14px] p-6">
          {settings.logoUrl && <img src={settings.logoUrl} alt="" className="mb-5 h-10 max-w-full object-contain" />}
          {TITLES[step] && <h2 className="mb-5 text-xl font-semibold tracking-tight text-navy-900">{TITLES[step]}</h2>}

          {step === 'code' && <CodeForm onSubmit={submitCode} methods={methods} onPasskey={passkeys ? passkeyAsSecondStep : null} />}
          {step === 'setup' && (
            <>
              <p className="mb-4 text-sm text-navy-500">{wordmark} asks for this after your password.</p>
              <AuthenticatorSetup start={startAuthenticator} confirm={confirmSetup} />
              {passkeys && (
                <button type="button" onClick={() => setStep('passkey')} className="mt-1 min-h-[44px] w-full text-center text-sm text-[var(--color-accent)] hover:underline">Create a passkey instead</button>
              )}
            </>
          )}
          {step === 'passkey' && <NewPasskey onCreate={setUpPasskey} />}
          {STOPPED.includes(step) && (
            <>
              <p role="status" className="text-[15px] text-navy-600">{error}</p>
              <button type="button" onClick={startOver} className="mt-3 min-h-[44px] font-semibold text-[var(--color-accent)] hover:underline">Back to sign-in</button>
            </>
          )}
          {step === 'recovery' && <RecoveryCodes codes={signedIn.recoveryCodes} onDone={() => finishLogin(signedIn)} />}
          {['code', 'setup', 'passkey'].includes(step) && (
            <button type="button" onClick={startOver} className="min-h-[44px] w-full text-center text-sm text-navy-400 hover:text-navy-700">Start over</button>
          )}

          {step === 'password' && <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Notice tone="bad">{error}</Notice>}

            <div>
              <label htmlFor="username" className="mb-1.5 block text-sm font-medium text-navy-700">Username or email</label>
              <input
                id="username"
                className="input h-11 text-[15px]"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username or email address"
                required
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-navy-700">Password</label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className="input h-11 pr-12 text-[15px]"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={detectCaps}
                  onKeyDown={detectCaps}
                  onBlur={() => setCapsLock(false)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  tabIndex={-1}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-navy-400 hover:text-navy-700"
                >
                  {showPassword ? <IconEyeOff size={18} stroke={1.8} /> : <IconEye size={18} stroke={1.8} />}
                </button>
              </div>
              {capsLock && (
                <p className="mt-1.5 text-xs font-semibold" style={{ color: 'var(--color-warning)' }}>Caps Lock is on</p>
              )}
            </div>

            <button type="submit" disabled={submitting} className="btn-primary h-11 w-full justify-center text-[15px] disabled:opacity-70">
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>

            {(passkeys || ssoProviders.length > 0) && (
              <>
                <div className="flex items-center gap-3 pt-1 text-xs text-navy-400">
                  <span className="h-px flex-1" style={{ backgroundColor: 'var(--color-border)' }} />
                  or
                  <span className="h-px flex-1" style={{ backgroundColor: 'var(--color-border)' }} />
                </div>
                <div className="flex flex-col gap-2">
                  {passkeys && <PasskeyButton onClick={signInWithPasskey}>Sign in with a passkey</PasskeyButton>}
                  {ssoProviders.map((p) => (
                    // A full page navigation, not fetch: the browser has to
                    // follow the redirect to the identity provider itself.
                    <a
                      key={p.slug}
                      href={`/api/v1/sso/${encodeURIComponent(p.slug)}/start?returnTo=${encodeURIComponent(location.state?.from?.pathname || '/dashboard')}`}
                      className="flex h-11 w-full items-center justify-center rounded-md border border-navy-100 bg-surface text-sm font-semibold text-navy-900 hover:bg-[var(--color-hover)]"
                    >
                      {p.label}
                    </a>
                  ))}
                </div>
              </>
            )}

          </form>}
        </div>
      </main>
    </div>
  );
}
