import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMessage } from '../../api/api';
import { usePermission } from '../../context/AuthContext';
import Notice from '../ui/Notice';
import StatusChip from '../ui/StatusChip';
import { shortDate } from '../agent/agentFormat';

// Who the Help desk app on this computer shows tickets to. Someone the
// computer only names is listed as not confirmed, until they confirm
// themselves or staff do it here.
const HOW = { code: 'by email code', staff: 'by staff', windows: 'by Windows sign-in' };

export default function DevicePeople({ device, onChange }) {
  const canManage = usePermission('devices.manage');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const people = device.people || [];
  if (!people.length) return null;
  const act = async (action, p) => {
    setBusy(p.account); setError('');
    try {
      const { data } = await api.post(`/devices/${device.id}/people/${action}`, { account: p.account, contactId: p.contact.id });
      onChange(data.people);
    } catch (err) { setError(errMessage(err)); } finally { setBusy(''); }
  };
  const border = { borderColor: 'var(--color-border)' };
  return (
    <section aria-label="People on this computer" className="card overflow-hidden">
      <div className="border-b px-5 py-3.5" style={border}>
        <h2 className="text-[15px] font-semibold text-navy-900">People on this computer</h2>
        <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--color-text-muted)' }}>Only confirmed people see their tickets in the Help desk app.</p>
      </div>
      {error && <div className="px-5 pt-4"><Notice tone="bad">{error}</Notice></div>}
      <div className="max-h-80 overflow-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="table-th">Account</th><th className="table-th">Contact</th><th className="table-th">Status</th>
              {canManage && <th className="table-th"><span className="sr-only">Action</span></th>}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.account} className="border-t" style={border}>
                <td className="table-td font-mono text-[12.5px]">{p.account}</td>
                <td className="table-td"><Link to={`/contacts/${p.contact.id}`} className="text-prism hover:underline">{p.contact.displayName}</Link></td>
                <td className="table-td">
                  {p.confirmedAt
                    ? <StatusChip tone="good">Confirmed {HOW[p.confirmedVia] || ''}, {shortDate(p.confirmedAt)}</StatusChip>
                    : <StatusChip tone="waiting">Not confirmed</StatusChip>}
                </td>
                {canManage && (
                  <td className="table-td text-right">
                    {p.confirmedAt
                      ? <button type="button" className="btn-secondary h-8 px-3 text-sm" disabled={busy === p.account} onClick={() => act('remove', p)} aria-label={`Remove ${p.contact.displayName}`}>Remove</button>
                      : <button type="button" className="btn-primary h-8 px-3 text-sm" disabled={busy === p.account} onClick={() => act('confirm', p)} aria-label={`Confirm ${p.contact.displayName}`}>Confirm</button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
