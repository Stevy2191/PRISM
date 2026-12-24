import { useState } from 'react';
import Notice from '../ui/Notice';
import { errMessage } from '../../api/api';

// Asks for the second step: a code from the authenticator app, or a recovery
// code. `onSubmit` gets { code } or { recoveryCode } and throws if it's wrong.
export default function CodeForm({ onSubmit, allowRecovery = true, submitLabel = 'Continue' }) {
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(recovery ? { recoveryCode: value } : { code: value });
    } catch (err) {
      setError(errMessage(err));
      setValue('');
      setBusy(false);
    }
  };

  const swap = () => {
    setRecovery((r) => !r);
    setValue('');
    setError('');
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Notice tone="bad">{error}</Notice>}
      <div>
        <label className="label" htmlFor="second-step-code">
          {recovery ? 'Recovery code' : 'Code from your authenticator app'}
        </label>
        <input
          key={recovery ? 'recovery' : 'code'}
          id="second-step-code"
          className="input h-11 text-[17px] tracking-widest"
          inputMode={recovery ? 'text' : 'numeric'}
          autoComplete={recovery ? 'off' : 'one-time-code'}
          maxLength={recovery ? 12 : 7}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          required
        />
      </div>
      <button type="submit" disabled={busy} className="btn-primary h-11 w-full justify-center text-[15px]">
        {submitLabel}
      </button>
      {allowRecovery && (
        <button type="button" onClick={swap} className="block min-h-[44px] w-full text-center text-sm text-[var(--color-accent)] hover:underline">
          {recovery ? 'Use your authenticator app' : 'Use a recovery code'}
        </button>
      )}
    </form>
  );
}
