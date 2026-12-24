import { useCallback, useEffect, useState } from 'react';
import api, { errMessage } from '../../api/api';
import SettingsPage from '../../components/settings/SettingsPage';
import Modal from '../../components/Modal';
import Notice from '../../components/ui/Notice';
import Spinner from '../../components/Spinner';
import CodeForm from '../../components/signin/CodeForm';
import AuthenticatorSetup from '../../components/signin/AuthenticatorSetup';
import NewPasskey from '../../components/signin/NewPasskey';
import { askForPasskey, createPasskey, passkeysWorkHere } from '../../components/signin/passkeys';
import { fmtDate } from '../../utils/formatDate';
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
  // What's open: { step: 'confirm', next } | { step: 'authenticator' }
  // | { step: 'passkey' } | { step: 'codes', codes }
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

  const removeApp = async () => { await api.delete(`${BASE}/authenticator`); close(); };
  const newPasskey = async () => setOpen({ step: 'passkey' });
  const removePasskey = (id) => async () => { await api.delete(`${BASE}/passkeys/${id}`); close(); };

  const showCodesOnce = ({ data }) => {
    if (data.recoveryCodes) setOpen({ step: 'codes', codes: data.recoveryCodes });
    else close();
  };
  const addPasskey = async (name) => {
    const response = await createPasskey(`${BASE}/passkeys/options`);
    showCodesOnce(await api.post(`${BASE}/passkeys`, { response, name }));
  };
  const confirmPasskey = async () => confirm({ passkey: await askForPasskey(`${BASE}/confirm/passkey`) });
  const confirm = async (body) => {
    await api.post(`${BASE}/confirm`, body);
    await open.next();
  };
  const confirmApp = async (body) => showCodesOnce(await api.post(`${BASE}/authenticator/confirm`, body));

  const methods = { authenticator: !!status?.authenticator, passkey: !!status?.passkeys?.length };
  const passkeysHere = passkeysWorkHere(status?.passkeyOrigin);
  const button = (label, next) => (
    <button type="button" className="btn-secondary" onClick={() => setOpen({ step: 'confirm', next })}>{label}</button>
  );
  let passkeysHint = 'Sign in with your face, fingerprint or device PIN instead of a password';
  if (status && !passkeysHere) {
    passkeysHint = status.passkeyOrigin ? `They only work at ${status.passkeyOrigin}` : 'They need PRISM to have an https:// address';
  }
  const TITLES = { confirm: 'Confirm it\'s you', authenticator: 'Set up your authenticator app', passkey: 'Create a passkey', codes: 'Save your recovery codes' };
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
            action={(
              <div className="flex gap-2">
                {methods.authenticator && methods.passkey && button('Remove', removeApp)}
                {button(methods.authenticator ? 'Replace' : 'Set up', replaceApp)}
              </div>
            )}
          />
          <Row
            name="Passkeys"
            hint={passkeysHint}
            action={passkeysHere && button('Add a passkey', newPasskey)}
          />
          {status.passkeys.length > 0 && (
            <div className="max-h-64 divide-y divide-navy-100 overflow-y-auto pl-5">
              {status.passkeys.map((p) => (
                <Row
                  key={p.id}
                  name={p.name}
                  hint={`Added ${fmtDate(p.createdAt)} · ${p.lastUsedAt ? `Last used ${fmtDate(p.lastUsedAt)}` : 'Not used yet'}`}
                  action={(methods.authenticator || status.passkeys.length > 1) && button('Remove', removePasskey(p.id))}
                />
              ))}
            </div>
          )}
          <Row
            name="Recovery codes"
            hint={`${status.recoveryCodesLeft} of 10 left`}
            action={button('Get new codes', newCodes)}
          />
        </div>
      )}
      {open && (
        // Recovery codes are shown once: only "I saved them" closes those.
        <Modal title={TITLES[open.step]} onClose={open.step === 'codes' ? () => {} : close}>
          {open.step === 'confirm' && <CodeForm onSubmit={confirm} methods={methods} onPasskey={passkeysHere ? confirmPasskey : null} />}
          {open.step === 'passkey' && <NewPasskey onCreate={addPasskey} />}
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
