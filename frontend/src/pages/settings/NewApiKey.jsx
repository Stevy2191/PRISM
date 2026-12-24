import { useState } from 'react';
import api, { errMessage } from '../../api/api';
import Modal from '../../components/Modal';
import Notice from '../../components/ui/Notice';
import { AREAS, lifetimeLabel } from './apiKeyAreas';

const LEVELS = [['none', 'None'], ['read', 'Read'], ['change', 'Change']];

function Level({ area, name, value, onChange }) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
      <legend className="sr-only">{name}</legend>
      <span aria-hidden="true" className="text-sm font-semibold text-navy-900">{name}</span>
      <div className="flex overflow-hidden rounded-md border border-navy-100">
        {LEVELS.map(([level, label]) => (
          <label
            key={level}
            className={`flex min-h-[36px] cursor-pointer items-center px-3 text-sm focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--color-accent)] ${value === level ? 'bg-[var(--color-accent-soft)] font-semibold text-[var(--color-accent)]' : 'text-navy-500 hover:bg-[var(--color-hover)]'}`}
          >
            <input type="radio" name={`scope-${area}`} value={level} checked={value === level} onChange={() => onChange(level)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Makes an API key, then shows it once.
export default function NewApiKey({ initialName = '', lifetimes, maxDays, onCreated, onClose }) {
  const choices = lifetimes.filter((days) => days <= maxDays);
  const [form, setForm] = useState({ name: initialName, days: choices.includes(90) ? 90 : choices[0], allowedIps: '' });
  const [scopes, setScopes] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(null);
  const [copied, setCopied] = useState(false);
  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/apikeys', { ...form, scopes });
      onCreated(data.apiKey);
      setKey(data.key);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (key) {
    return (
      // Shown once: only "I saved it" closes this.
      <Modal title="Copy your API key" onClose={() => {}}>
        <div className="space-y-4">
          <p className="text-sm text-navy-500">PRISM shows it only now.</p>
          <code className="block break-all rounded-md border border-navy-100 p-3 font-mono text-sm text-navy-900">{key}</code>
          <div className="flex justify-end gap-2">
            {/* The clipboard only exists over HTTPS. */}
            {navigator.clipboard && (
              <button type="button" className="btn-secondary" onClick={() => navigator.clipboard.writeText(key).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
            )}
            <button type="button" className="btn-primary" onClick={onClose}>I saved it</button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="New API key" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <div>
            <label className="label" htmlFor="key-name">Name</label>
            <input id="key-name" className="input" maxLength={255} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus required />
          </div>
          <div>
            <label className="label" htmlFor="key-days">Expires</label>
            <select id="key-days" className="input" value={form.days} onChange={(e) => set('days', Number(e.target.value))}>
              {choices.map((days) => <option key={days} value={days}>In {lifetimeLabel(days)}</option>)}
            </select>
          </div>
        </div>
        <div>
          <p className="label">What it can do</p>
          <div className="max-h-72 divide-y divide-navy-100 overflow-y-auto rounded-md border border-navy-100">
            {AREAS.map(([area, name]) => (
              <Level key={area} area={area} name={name} value={scopes[area] || 'none'} onChange={(level) => setScopes((s) => ({ ...s, [area]: level }))} />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-navy-500">Users, settings and sign-in can&apos;t be reached with an API key.</p>
        </div>
        <div>
          <label className="label" htmlFor="key-ips">Only from these addresses (optional)</label>
          <input id="key-ips" className="input" placeholder="10.0.4.12, 10.0.5.0/24" value={form.allowedIps} onChange={(e) => set('allowedIps', e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 border-t border-navy-100 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>Create API key</button>
        </div>
      </form>
    </Modal>
  );
}
