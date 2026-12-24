import { useEffect, useRef, useState } from 'react';
import api, { errMessage } from '../../api/api';
import Notice from '../../components/ui/Notice';
import StatusChip from '../../components/ui/StatusChip';
import { shortDate } from '../../components/agent/agentFormat';
import { setupCommands } from './windowsSignInSetup';

// Confirming people on domain computers by their Windows sign-in: one key
// file from Active Directory, added once (services/agent/windowsSignIn).
const border = { borderColor: 'var(--color-border)' };
const muted = { color: 'var(--color-text-muted)' };

const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('The file could not be read'));
  r.readAsDataURL(file);
});

export default function WindowsSignInSection() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const picker = useRef(null);

  useEffect(() => {
    api.get('/settings/windows-sign-in').then(({ data }) => setInfo(data)).catch((err) => setError(errMessage(err)));
  }, []);

  const run = async (name, work) => {
    setBusy(name); setError(''); setResult(null);
    try { await work(); } catch (err) { setError(errMessage(err)); } finally { setBusy(''); }
  };
  const test = async () => { setResult((await api.post('/settings/windows-sign-in/test')).data); };
  const upload = (file) => run('upload', async () => {
    setInfo((await api.put('/settings/windows-sign-in', { keyFile: await readBase64(file) })).data);
    await test();
  });
  const turnOff = () => run('remove', async () => { setInfo((await api.delete('/settings/windows-sign-in')).data); });

  const commands = info ? setupCommands(info.host) : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(commands); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ }
  };

  return (
    <section aria-labelledby="windows-sign-in" className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5" style={border}>
        <h2 id="windows-sign-in" className="font-semibold text-navy-900">Confirm people by their Windows sign-in</h2>
        {info && <StatusChip tone={info.configured ? 'good' : 'neutral'}>{info.configured ? 'On' : 'Off'}</StatusChip>}
      </div>
      <div className="space-y-4 p-5 text-sm">
        {error && <Notice tone="bad">{error}</Notice>}
        {info && !info.configured && (
          <>
            <p style={muted}>People on domain computers see their tickets in the Help desk app with nothing to do.</p>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="label mb-0">1. Run this in PowerShell on a domain controller</span>
                <button type="button" className="btn-secondary h-8 px-3 text-sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              </div>
              <pre className="max-h-48 overflow-auto rounded-md border p-3 text-[12.5px]" style={{ ...border, backgroundColor: 'var(--color-input-bg)' }}>{commands}</pre>
            </div>
            <span className="label mb-0">2. Add the prism.keytab file it makes, then delete the file</span>
          </>
        )}
        {info && info.configured && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            <dt style={muted}>PRISM&apos;s name</dt><dd className="break-all text-navy-900">{info.serviceName}</dd>
            <dt style={muted}>Domain</dt><dd className="text-navy-900">{info.realm}</dd>
            <dt style={muted}>Key file</dt><dd className="text-navy-900">Added {shortDate(info.addedAt)}. Stored encrypted.</dd>
          </dl>
        )}
        {result && <Notice tone={result.success ? 'info' : 'bad'}>{result.message}</Notice>}
        {info && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={picker} type="file" className="sr-only" aria-label="Key file" tabIndex={-1}
              onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); }}
            />
            {info.configured && <button type="button" className="btn-primary h-9 px-3 text-sm" disabled={!!busy} onClick={() => run('test', test)}>{busy === 'test' ? 'Testing…' : 'Test'}</button>}
            <button type="button" className={`${info.configured ? 'btn-secondary' : 'btn-primary'} h-9 px-3 text-sm`} disabled={!!busy} onClick={() => picker.current.click()}>
              {info.configured ? 'Replace key file' : 'Add key file'}
            </button>
            {info.configured && <button type="button" className="btn-secondary h-9 px-3 text-sm" disabled={!!busy} onClick={turnOff}>Turn off</button>}
          </div>
        )}
      </div>
    </section>
  );
}
