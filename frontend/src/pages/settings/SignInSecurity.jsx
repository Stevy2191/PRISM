import { useCallback, useEffect, useState } from 'react';
import api, { errMessage } from '../../api/api';
import SettingsPage from '../../components/settings/SettingsPage';
import Modal from '../../components/Modal';
import Notice from '../../components/ui/Notice';
import Spinner from '../../components/Spinner';
import CodeForm from '../../components/signin/CodeForm';
import AuthenticatorSetup from '../../components/signin/AuthenticatorSetup';
import RecoveryCodes from '../../components/signin/RecoveryCodes';

const BASE = '/auth/second-step';
const startAuthenticator = () => api.post(`${BASE}/authenticator`).then((r) => r.data);

function Row({ name, hint, action }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
      <div>
        <p className="text-sm font-semibold text-navy-900">{name}</p>
        <p className="text-sm text-navy-500">{hint}</p>
      </div>
      {action}
    </div>
  );
}

// Settings › You › Sign-in security: your own second step.
export default function SignInSecurity() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  // What's open: { step: 'confirm', next } | { step: 'authenticator' } | { step: 'codes', codes }
  const [open, setOpen] = useState(null);

  const load = useCallback(() => (
    api.get(BASE).then((r) => setStatus(r.data)).catch((err) => setError(errMessage(err)))
  ), []);
  useEffect(() => { load(); }, [load]);

  const close = () => { setOpen(null); load(); };

  const newCodes = async () => {
    const { data } = await api.post(`${BASE}/recovery-codes`);
    setOpen({ step: 'codes', codes: data.recoveryCodes });
  };
  const replaceApp = async () => setOpen({ step: 'authenticator' });

  const confirm = async (body) => {
    await api.post(`${BASE}/confirm`, body);
    await open.next();
  };
  const confirmApp = async (body) => {
    const { data } = await api.post(`${BASE}/authenticator/confirm`, body);
    if (data.recoveryCodes) setOpen({ step: 'codes', codes: data.recoveryCodes });
    else close();
  };

  const TITLES = { confirm: 'Enter a code to continue', authenticator: 'Replace your authenticator app', codes: 'Save your recovery codes' };
  return (
    <SettingsPage>
      {error && <Notice tone="bad">{error}</Notice>}
      {!status && !error && <Spinner />}
      {status?.byProvider && (
        <Notice tone="info">You signed in through your organization&apos;s sign-on, which handles your second step.</Notice>
      )}
      {status && !status.byProvider && (
        <div className="card divide-y divide-navy-100 px-5">
          <Row
            name="Authenticator app"
            hint="A 6-digit code after your password, from any authenticator app"
            action={<button type="button" className="btn-secondary" onClick={() => setOpen({ step: 'confirm', next: replaceApp })}>Replace</button>}
          />
          <Row
            name="Recovery codes"
            hint={`${status.recoveryCodesLeft} of 10 left`}
            action={<button type="button" className="btn-secondary" onClick={() => setOpen({ step: 'confirm', next: newCodes })}>Get new codes</button>}
          />
        </div>
      )}
      {open && (
        // Recovery codes are shown once: only "I saved them" closes those.
        <Modal title={TITLES[open.step]} onClose={open.step === 'codes' ? () => {} : close}>
          {open.step === 'confirm' && <CodeForm onSubmit={confirm} />}
          {open.step === 'authenticator' && <AuthenticatorSetup start={startAuthenticator} confirm={confirmApp} />}
          {open.step === 'codes' && <RecoveryCodes codes={open.codes} onDone={close} />}
          {open.step !== 'codes' && (
            <button type="button" onClick={close} className="mt-1 min-h-[44px] w-full text-center text-sm text-navy-400 hover:text-navy-700">Cancel</button>
          )}
        </Modal>
      )}
    </SettingsPage>
  );
}
