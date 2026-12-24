import { useEffect, useState } from 'react';
import api, { errMessage } from '../../api/api';
import Modal from '../../components/Modal';
import Notice from '../../components/ui/Notice';
import StatusChip from '../../components/ui/StatusChip';
import {
  useRolesAndDepartments, choiceProblem, RoleSelect, DepartmentSelect,
} from '../../components/users/RoleAndDepartment';
import {
  canAdd, entryLine, needsRole, resultLine,
} from './directoryPeople';

// Who can sign in with Active Directory: people and groups
// (services/directoryAccess).
const Kind = ({ kind }) => <StatusChip tone={kind === 'person' ? 'info' : 'neutral'}>{kind === 'person' ? 'Person' : 'Group'}</StatusChip>;

function AddDialog({ existing, onAdded, onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState([]); // search results, each with its roleId and departmentId
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { roles, departments } = useRolesAndDepartments(setError);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); setSearching(false); return undefined; }
    let current = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api.get('/settings/directory-access/search', { params: { q } })
        .then(({ data }) => { if (current) { setResults(data.results); setError(''); } })
        .catch((err) => { if (current) setError(errMessage(err)); })
        .finally(() => { if (current) setSearching(false); });
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);

  // Picked ones stay in view while searching for the next.
  const shown = [...picked, ...(results || []).filter((r) => !picked.some((p) => p.guid === r.guid))];
  const toggle = (r) => setPicked((ps) => (ps.some((p) => p.guid === r.guid) ? ps.filter((p) => p.guid !== r.guid) : [...ps, r]));
  const choose = (guid, change) => setPicked((ps) => ps.map((p) => (p.guid === guid ? { ...p, ...change } : p)));

  const submit = async (e) => {
    e.preventDefault();
    const problem = picked.filter(needsRole).map((p) => choiceProblem(p.name, p, roles)).find(Boolean);
    if (problem) { setError(problem); return; }
    setSaving(true); setError('');
    try {
      const items = picked.map((p) => ({
        guid: p.guid, ...(needsRole(p) && { roleId: Number(p.roleId), departmentId: p.departmentId ? Number(p.departmentId) : null }),
      }));
      onAdded((await api.post('/settings/directory-access', { items })).data);
    } catch (err) {
      setError(errMessage(err));
      setSaving(false);
    }
  };

  return (
    <Modal title="Add people or a group" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice tone="bad">{error}</Notice>}
        {existing.length > 0 && (
          <Notice tone="warn">
            From now on only the people and groups you add can sign in. Anyone left out is signed out.
            These people sign in with Active Directory today: {existing.join(', ')}.
          </Notice>
        )}
        <div>
          <label className="label" htmlFor="directory-search">Search Active Directory</label>
          <input
            id="directory-search" className="input h-11" autoComplete="off" autoFocus value={query}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          />
        </div>
        <div className="h-44 overflow-y-auto rounded-md border border-navy-100" aria-busy={searching}>
          {shown.map((r) => (
            <label key={r.guid} className={`flex min-h-[56px] items-center gap-3 border-b border-navy-100 px-3.5 py-1.5 ${canAdd(r) ? 'cursor-pointer hover:bg-[var(--color-hover)]' : 'opacity-60'}`}>
              <input type="checkbox" className="h-4 w-4 rounded border-navy-300 text-prism" disabled={!canAdd(r)} checked={picked.some((p) => p.guid === r.guid)} onChange={() => toggle(r)} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-navy-900">{r.name}</span>
                <span className="block text-xs text-navy-500">{resultLine(r)}</span>
              </span>
              <Kind kind={r.kind} />
            </label>
          ))}
          {!shown.length && <p role="status" className="p-3.5 text-sm text-navy-400">{searching ? 'Searching…' : results && 'Nobody found'}</p>}
        </div>
        {picked.filter(needsRole).map((p) => (
          <div key={p.guid} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`role-${p.guid}`}>Role for {p.name}</label>
              <RoleSelect id={`role-${p.guid}`} roles={roles} value={p.roleId} onChange={(roleId) => choose(p.guid, { roleId })} />
            </div>
            <div>
              <label className="label" htmlFor={`department-${p.guid}`}>Department</label>
              <DepartmentSelect id={`department-${p.guid}`} departments={departments} value={p.departmentId} onChange={(departmentId) => choose(p.guid, { departmentId })} />
            </div>
          </div>
        ))}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!picked.length || saving}>{saving ? 'Adding…' : 'Add'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function DirectoryAccessSection() {
  const [data, setData] = useState(null);
  const [sizes, setSizes] = useState({});
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Group sizes come from the directory, so the list doesn't wait for them.
  const show = (next) => {
    setData(next);
    if (next.entries.some((e) => e.kind === 'group')) {
      api.get('/settings/directory-access/group-sizes').then((r) => setSizes(r.data.sizes)).catch(() => {});
    }
  };
  useEffect(() => {
    api.get('/settings/directory-access').then((r) => show(r.data)).catch((err) => setError(errMessage(err)));
  }, []);

  const remove = async (entry) => {
    const who = entry.kind === 'person' ? entry.name : `Everyone who gets in only through ${entry.name}`;
    if (!window.confirm(`Remove ${entry.name}? ${who} is signed out and can't sign in again. Their API keys and Claude connections end.`)) return;
    setBusy(true); setError('');
    try { show((await api.delete(`/settings/directory-access/${entry.id}`)).data); } catch (err) { setError(errMessage(err)); } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="directory-access" className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-navy-100 px-5 py-3">
        <h2 id="directory-access" className="font-semibold text-navy-900">Who can sign in with Active Directory</h2>
        <button type="button" className="btn-primary" disabled={!data?.configured} onClick={() => setAdding(true)}>Add</button>
      </div>
      {error && <div className="p-5 pb-0"><Notice tone="bad">{error}</Notice></div>}
      {data?.entries.length > 0 && (
        <ul className="max-h-80 divide-y divide-navy-100 overflow-y-auto border-b border-navy-100">
          {data.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3.5 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-navy-900">{e.name}</span>
                <span className="block text-sm text-navy-500">{entryLine(e, sizes[e.id])}</span>
              </span>
              <Kind kind={e.kind} />
              <button type="button" className="btn-secondary" aria-label={`Remove ${e.name}`} disabled={busy} onClick={() => remove(e)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {data && (
        <p className="px-5 py-3.5 text-sm text-navy-500">
          {data.inUse ? 'Nobody else in Active Directory can sign in as staff.'
            : `${data.configured ? '' : 'Connect Active Directory first. '}Until you add someone, people who already have an account can sign in and nobody new can.`}
        </p>
      )}
      {adding && <AddDialog existing={data.existing} onClose={() => setAdding(false)} onAdded={(next) => { setAdding(false); show(next); }} />}
    </section>
  );
}
