import { useEffect, useState } from 'react';
import api, { errMessage } from '../api/api';
import Spinner from '../components/Spinner';
import Notice from '../components/ui/Notice';
import SettingsPage from '../components/settings/SettingsPage';
import { fmtDate, fmtDateTime } from '../utils/formatDate';
import NewApiKey from './settings/NewApiKey';
import { describeScopes, endsSoon, lifetimeLabel } from './settings/apiKeyAreas';

export default function AdminApiKeys() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(null); // { name } while the dialog is open

  useEffect(() => {
    api.get('/apikeys').then((res) => setData(res.data)).catch((err) => setError(errMessage(err)));
  }, []);

  const attempt = async (action) => {
    setError('');
    try { await action(); } catch (err) { setError(errMessage(err)); }
  };
  const revoke = (key) => attempt(async () => {
    if (!window.confirm(`Revoke ${key.name}? Anything using it stops working right away.`)) return;
    await api.delete(`/apikeys/${key.id}`);
    setData((d) => ({ ...d, apiKeys: d.apiKeys.filter((k) => k.id !== key.id) }));
  });
  const setMaxDays = (maxDays) => attempt(async () => {
    await api.put('/apikeys/policy', { maxDays });
    setData((d) => ({ ...d, maxDays }));
  });
  const added = () => api.get('/apikeys').then((res) => setData(res.data));

  if (!data) return error ? <Notice tone="bad">{error}</Notice> : <Spinner />;
  const unlimited = data.apiKeys.filter((k) => !k.scopes);

  return (
    <SettingsPage actions={<button type="button" className="btn-primary" onClick={() => setCreating({ name: '' })}>New API key</button>}>
      {error && <Notice tone="bad">{error}</Notice>}
      {unlimited.map((k) => (
        <Notice key={k.id} tone="info">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span><strong>{k.name}</strong> was made before API keys had limits. Create a limited one, switch over, then revoke it.</span>
            <button type="button" className="btn-secondary" onClick={() => setCreating({ name: k.name })}>Replace</button>
          </span>
        </Notice>
      ))}

      <div className="card max-h-[60vh] overflow-auto">
        <table className="min-w-full divide-y divide-navy-100">
          <thead className="sticky top-0 bg-navy-50">
            <tr>
              {['Name', 'Can do', 'Owner', 'Last used', 'Expires'].map((h) => <th key={h} className="table-th">{h}</th>)}
              <th className="table-th"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {data.apiKeys.map((k) => (
              <tr key={k.id}>
                <td className="table-td"><span className="font-medium">{k.name}</span><span className="block font-mono text-xs text-navy-400">prism_{k.prefix}…</span></td>
                <td className="table-td">
                  {describeScopes(k.scopes, k.user?.displayName)}
                  {k.allowedIps && <span className="block text-xs text-navy-500">Only from {k.allowedIps.join(', ')}</span>}
                </td>
                <td className="table-td text-navy-500">{k.user?.displayName || '—'}</td>
                <td className="table-td text-navy-500">{fmtDateTime(k.lastUsed, 'Never')}</td>
                <td className={`table-td whitespace-nowrap ${endsSoon(k.expiresAt) ? 'font-semibold text-amber-700' : ''}`}>{fmtDate(k.expiresAt, 'No end date')}</td>
                <td className="table-td"><button type="button" onClick={() => revoke(k)} aria-label={`Revoke ${k.name}`} className="text-sm text-[var(--color-accent)] hover:underline">Revoke</button></td>
              </tr>
            ))}
            {data.apiKeys.length === 0 && <tr><td colSpan={6} className="table-td text-navy-500">No API keys</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card divide-y divide-navy-100 px-5">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <div>
            <p className="text-sm font-semibold text-navy-900">Who can create API keys</p>
            <p className="text-sm text-navy-500">An API key can never do more than its owner</p>
          </div>
          <span className="text-sm text-navy-900">Administrators</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <label htmlFor="max-days" className="text-sm font-semibold text-navy-900">Longest an API key can last</label>
          <select id="max-days" className="input w-40" value={data.maxDays} onChange={(e) => setMaxDays(Number(e.target.value))}>
            {data.lifetimes.map((days) => <option key={days} value={days}>{lifetimeLabel(days)}</option>)}
          </select>
        </div>
      </div>

      {creating && (
        <NewApiKey initialName={creating.name} lifetimes={data.lifetimes} maxDays={data.maxDays} onCreated={added} onClose={() => setCreating(null)} />
      )}
    </SettingsPage>
  );
}
