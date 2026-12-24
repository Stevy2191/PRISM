import { useState } from 'react';
import { IconFingerprint } from '@tabler/icons-react';
import Notice from '../ui/Notice';
import { errMessage } from '../../api/api';

// Runs `onClick`, which opens the browser's passkey prompt, and shows what
// went wrong.
export default function PasskeyButton({ children, onClick, primary = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      await onClick();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {error && <Notice tone="bad">{error}</Notice>}
      <button type="button" onClick={run} disabled={busy} className={`${primary ? 'btn-primary' : 'btn-secondary'} h-11 w-full justify-center gap-2 text-[15px]`}>
        <IconFingerprint size={18} stroke={1.8} aria-hidden="true" />
        {children}
      </button>
    </div>
  );
}
