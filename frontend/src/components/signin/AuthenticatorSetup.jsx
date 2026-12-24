import { useEffect, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import Notice from '../ui/Notice';
import Spinner from '../Spinner';
import CodeForm from './CodeForm';
import { errMessage } from '../../api/api';

// Drawn here, in the browser: the secret never goes to an outside service.
// Dark on white in both themes, which every camera can read.
function QrCode({ text }) {
  const { size, path } = useMemo(() => {
    const { data, size: n } = encode(text, { border: 2 });
    const squares = [];
    data.forEach((row, y) => row.forEach((on, x) => { if (on) squares.push(`M${x} ${y}h1v1h-1z`); }));
    return { size: n, path: squares.join('') };
  }, [text]);
  return (
    <svg role="img" aria-label="QR code for your authenticator app" viewBox={`0 0 ${size} ${size}`} width="188" height="188" shapeRendering="crispEdges" className="mx-auto rounded-md">
      <path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
      <path d={path} fill="#111820" />
    </svg>
  );
}

// Adds an authenticator app. `start` returns { secret, otpauthUrl }; `confirm`
// gets { code }.
export default function AuthenticatorSetup({ start, confirm }) {
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const started = useRef(false);

  // Once: a second start would replace the secret just shown.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start().then(setSetup).catch((err) => setError(errMessage(err)));
  }, [start]);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!setup) return <Spinner />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-navy-700">Scan this with any authenticator app.</p>
      <QrCode text={setup.otpauthUrl} />
      {showSecret ? (
        <div>
          <p className="label">Type this into the app instead</p>
          <p className="break-all rounded-md border border-navy-100 p-3 font-mono text-sm text-navy-900">{setup.secret.match(/.{4}/g).join(' ')}</p>
        </div>
      ) : (
        <button type="button" onClick={() => setShowSecret(true)} className="block min-h-[44px] w-full text-center text-sm text-[var(--color-accent)] hover:underline">
          Can&apos;t scan it?
        </button>
      )}
      <CodeForm onSubmit={confirm} allowRecovery={false} />
    </div>
  );
}
