// Settings › Users: members of an allowed Active Directory group who signed
// in and wait for an account. Shown only while someone waits.
import { useEffect, useState } from 'react';
import api, { errMessage } from '../../api/api';
import { useToast } from '../../context/ToastContext';
import Notice from '../ui/Notice';
import StatusChip from '../ui/StatusChip';
import { fmtDate } from '../../utils/formatDate';
import {
  useRolesAndDepartments, choiceProblem, RoleSelect, DepartmentSelect,
} from './RoleAndDepartment';

export default function WaitingAccounts({ onApproved }) {
  const { showToast } = useToast();
  const [waiting, setWaiting] = useState([]);
  const [choices, setChoices] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { roles, departments } = useRolesAndDepartments(setError);

  const load = () => api.get('/users/waiting').then(({ data }) => setWaiting(data.waiting)).catch((err) => setError(errMessage(err)));
  useEffect(() => { load(); }, []);

  const choose = (id, change) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...change } }));
  const run = async (work) => {
    setBusy(true); setError('');
    try { await work(); } catch (err) { setError(errMessage(err)); }
    await load();
    setBusy(false);
  };
  const approve = (w) => {
    const choice = choices[w.id];
    const problem = choiceProblem(w.displayName, choice, roles);
    if (problem) { setError(problem); return; }
    run(async () => {
      const { data } = await api.post(`/users/waiting/${w.id}/approve`, { roleId: Number(choice.roleId), departmentId: choice.departmentId ? Number(choice.departmentId) : null });
      showToast(data.emailed ? `${w.displayName} can sign in now and was emailed.` : `${w.displayName} can sign in now. No email was sent, so let them know.`, 'success');
      onApproved();
    });
  };
  const decline = (w) => {
    if (!window.confirm(`Decline ${w.displayName}? They can't sign in unless an Owner adds them in Settings › Directory.`)) return;
    run(() => api.post(`/users/waiting/${w.id}/decline`));
  };

  if (!waiting.length) return error ? <Notice tone="bad">{error}</Notice> : null;
  return (
    <section aria-labelledby="waiting-accounts" className="card">
      <div className="flex items-center gap-2.5 border-b border-navy-100 px-4 py-3">
        <h2 id="waiting-accounts" className="font-semibold text-navy-900">Waiting for approval</h2>
        <StatusChip tone="waiting">{waiting.length}</StatusChip>
      </div>
      {error && <div className="p-4 pb-0"><Notice tone="bad">{error}</Notice></div>}
      <div className="max-h-96 overflow-auto">
        <table className="min-w-full divide-y divide-navy-100">
          <thead>
            <tr>
              <th className="table-th">Person</th>
              <th className="table-th">Asked</th>
              <th className="table-th">Role</th>
              <th className="table-th">Department</th>
              <th className="table-th"><span className="sr-only">Decision</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {waiting.map((w) => (
              <tr key={w.id}>
                <td className="table-td min-w-[11rem] font-semibold">
                  {w.displayName}
                  <p className="mt-0.5 text-xs font-normal text-navy-400">{w.username}{w.email && <> · {w.email}</>}</p>
                </td>
                <td className="table-td num whitespace-nowrap text-navy-500">{fmtDate(w.createdAt)}</td>
                <td className="table-td min-w-[10rem]">
                  <RoleSelect aria-label={`Role for ${w.displayName}`} roles={roles} value={choices[w.id]?.roleId} onChange={(roleId) => choose(w.id, { roleId })} />
                </td>
                <td className="table-td min-w-[8rem]">
                  <DepartmentSelect aria-label={`Department for ${w.displayName}`} departments={departments} value={choices[w.id]?.departmentId} onChange={(departmentId) => choose(w.id, { departmentId })} />
                </td>
                <td className="table-td">
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => decline(w)}>Decline</button>
                    <button type="button" className="btn-primary" disabled={busy} onClick={() => approve(w)}>Approve</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
