import { useEffect, useMemo, useState } from 'react';
import CompanyAccessPanel from '../components/companies/CompanyAccessPanel';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { errMessage } from '../api/api';
import { useAuth, usePermission } from '../context/AuthContext';
import Spinner from '../components/Spinner';
import Modal from '../components/Modal';
import OwnerBadge from '../components/users/OwnerBadge';
import OwnershipPanel from '../components/users/OwnershipPanel';
import Collapsible from '../components/Collapsible';
import AccessRestricted, { isForbidden } from '../components/AccessRestricted';
import { formatPhone, formatExtension } from '../utils/formatPhone';
import SettingsPage from '../components/settings/SettingsPage';
import { canOpen, findPage } from './settings/registry';
import DepartmentOptions from '../components/companies/DepartmentOptions';
import { fmtDateTime } from '../utils/formatDate';

function formatDate(value) {
  return value ? fmtDateTime(value) : 'Never';
}

// "System-wide" vs "Department-scoped" is driven by role.scope, not the
// (separate) role.departmentId, which only locks a *custom* role to one
// specific department. A department-scoped role with no locked department
// is a reusable template — the actual department is chosen per assignment.
function roleScopeLabel(role) {
  if (role.scope === 'department') {
    return role.department?.name ? `Department-scoped — ${role.department.name}` : 'Department-scoped';
  }
  return 'System-wide';
}

// ---- Assign role modal ----

// Left-edge accent color per seed role, so admins can eyeball access level
// at a glance in the assign-role list. Custom (non-system) roles fall back
// to the neutral accent color.
const ROLE_ACCENT_BY_NAME = {
  'System Administrator': 'var(--color-danger)',
  'System Technician': 'var(--color-accent)',
  'Department Manager': 'var(--color-relation-accent)',
  'Department Staff': 'var(--color-success)',
  'Read Only': 'var(--color-text-muted)',
};
function roleAccentColor(role) {
  return ROLE_ACCENT_BY_NAME[role.name] || 'var(--color-accent)';
}

function AssignRoleOption({ role, onPick }) {
  const count = role.permissionCount ?? (role.permissions?.length || 0);
  return (
    <div className="relative flex items-stretch gap-2 overflow-hidden rounded-md border border-transparent hover:border-navy-100 hover:bg-navy-50">
      <div className="w-1 flex-shrink-0" style={{ backgroundColor: roleAccentColor(role) }} />
      <button
        type="button"
        onClick={() => onPick(role)}
        className="min-w-0 flex-1 py-2 pr-2 text-left"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-navy-800">{role.name}</span>
          <span className="flex-shrink-0 whitespace-nowrap rounded-full bg-navy-100 px-2 py-0.5 text-xs font-medium text-navy-600">
            {count} permission{count === 1 ? '' : 's'}
          </span>
        </div>
        {role.description && <p className="mt-0.5 line-clamp-2 text-xs text-navy-500">{role.description}</p>}
        <p className="mt-0.5 text-xs text-navy-400">{roleScopeLabel(role)}</p>
      </button>
      <a
        href={`/admin/roles/${role.id}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex-shrink-0 self-center whitespace-nowrap pr-3 text-xs text-prism hover:underline"
      >
        View details
      </a>
    </div>
  );
}

function AssignRoleModal({ roles, departments, assignedRoleIds, onAssign, onClose }) {
  const [search, setSearch] = useState('');
  const [pendingRole, setPendingRole] = useState(null); // role awaiting a department pick
  const [deptChoice, setDeptChoice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const q = search.toLowerCase();
  const available = roles.filter(
    (r) =>
      // "Requester" is retired — contacts replace it, and no PRISM user
      // should be newly assigned it. Kept in the DB (not deleted) so
      // historical UserRoles rows stay valid; just hidden here.
      r.name !== 'Requester' &&
      !assignedRoleIds.has(r.id) &&
      (r.name.toLowerCase().includes(q) || (r.description || '').toLowerCase().includes(q))
  );
  const systemRoles = available.filter((r) => r.isSystemRole);
  const customRoles = available.filter((r) => !r.isSystemRole);

  const pick = (role) => {
    setError('');
    if (role.scope === 'department') {
      setPendingRole(role);
      setDeptChoice('');
    } else {
      confirm(role, null);
    }
  };

  const confirm = async (role, departmentId) => {
    setSaving(true);
    setError('');
    try {
      await onAssign(role.id, departmentId);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (pendingRole) {
    return (
      <Modal title={`Assign "${pendingRole.name}"`} onClose={onClose}>
        <p className="mb-3 text-sm text-navy-600">Which department does this role apply to?</p>
        {error && <div className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <select className="input mb-4" value={deptChoice} onChange={(e) => setDeptChoice(e.target.value)}>
          <option value="">Select department…</option>
          <DepartmentOptions departments={departments} />
        </select>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={() => setPendingRole(null)}>Back</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!deptChoice || saving}
            onClick={() => confirm(pendingRole, deptChoice)}
          >
            {saving ? 'Assigning…' : 'Assign role'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Assign a role" onClose={onClose} wide>
      <input
        className="input mb-3"
        placeholder="Search by name or description…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoFocus
      />
      {error && <div className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <div className="max-h-96 space-y-1 overflow-y-auto">
        {systemRoles.length > 0 && (
          <>
            <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-navy-400">System roles</p>
            {systemRoles.map((r) => <AssignRoleOption key={r.id} role={r} onPick={pick} />)}
          </>
        )}
        {customRoles.length > 0 && (
          <>
            <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-navy-400">Custom roles</p>
            {customRoles.map((r) => <AssignRoleOption key={r.id} role={r} onPick={pick} />)}
          </>
        )}
        {available.length === 0 && <p className="px-3 py-4 text-sm text-navy-400">No matching roles.</p>}
      </div>
    </Modal>
  );
}

// ---- Add override modal ----

function AddOverrideModal({ permissions, onSave, onClose }) {
  const [search, setSearch] = useState('');
  const [permissionKey, setPermissionKey] = useState('');
  const [granted, setGranted] = useState(true);
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filtered = permissions.filter(
    (p) => p.label.toLowerCase().includes(search.toLowerCase()) || p.key.toLowerCase().includes(search.toLowerCase())
  );
  const selected = permissions.find((p) => p.key === permissionKey);

  const submit = async (e) => {
    e.preventDefault();
    if (!permissionKey) {
      setError('Choose a permission');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({ permissionKey, granted, reason: reason || null, expiresAt: expiresAt || null });
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Add permission override" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

        <div>
          <label className="label">Permission</label>
          {selected ? (
            <div className="flex items-center justify-between rounded-md border border-navy-200 px-3 py-2">
              <div>
                <p className="text-sm font-medium text-navy-800">{selected.label}</p>
                <p className="text-xs text-navy-400">{selected.key}</p>
              </div>
              <button type="button" className="text-xs text-prism hover:underline" onClick={() => setPermissionKey('')}>
                change
              </button>
            </div>
          ) : (
            <>
              <input
                className="input mb-2"
                placeholder="Search permissions…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
              />
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-navy-100 p-1">
                {filtered.map((p) => (
                  <button
                    type="button"
                    key={p.key}
                    onClick={() => setPermissionKey(p.key)}
                    className="flex w-full flex-col items-start rounded px-2 py-1.5 text-left hover:bg-navy-50"
                  >
                    <span className="text-sm text-navy-800">{p.label}</span>
                    <span className="text-xs text-navy-400">{p.key}</span>
                  </button>
                ))}
                {filtered.length === 0 && <p className="px-2 py-3 text-sm text-navy-400">No matches.</p>}
              </div>
            </>
          )}
        </div>

        <div>
          <label className="label">Access</label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setGranted(true)}
              className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${granted ? 'border-prism bg-prism/10 text-prism' : 'border-navy-200 text-navy-600'}`}
            >
              Grant
            </button>
            <button
              type="button"
              onClick={() => setGranted(false)}
              className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${!granted ? 'border-red-400 bg-red-50 text-red-600' : 'border-navy-200 text-navy-600'}`}
            >
              Deny
            </button>
          </div>
        </div>

        <div>
          <label className="label">Reason (optional)</label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Temporary access for Q3 audit" />
        </div>

        <div>
          <label className="label">Expires (optional — leave blank for a permanent override)</label>
          <input type="datetime-local" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>

        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---- Effective permissions (read-only, searchable, category-grouped) ----

const CATEGORY_LABELS = { tickets: 'Tickets', projects: 'Projects', people: 'People', reports: 'Reports', settings: 'Settings' };

function EffectivePermissionsSection({ effective, error }) {
  const [search, setSearch] = useState('');
  const [openCategories, setOpenCategories] = useState(() => new Set(Object.keys(CATEGORY_LABELS)));

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return effective;
    return effective.filter((p) => p.label.toLowerCase().includes(term) || p.key.toLowerCase().includes(term));
  }, [effective, search]);

  const byCategory = useMemo(() => {
    const map = new Map();
    filtered.forEach((p) => {
      if (!map.has(p.category)) map.set(p.category, []);
      map.get(p.category).push(p);
    });
    return map;
  }, [filtered]);

  const toggleCategory = (cat) => setOpenCategories((prev) => {
    const next = new Set(prev);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    return next;
  });

  return (
    <Collapsible title="View effective permissions" subtitle={`${effective.length} permission${effective.length === 1 ? '' : 's'}`} defaultOpen={false}>
      {error ? (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
      ) : (
        <div className="space-y-3">
          <input
            className="input"
            placeholder="Filter by permission name or key…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {[...byCategory.entries()].map(([cat, perms]) => (
            <div key={cat} className="overflow-hidden rounded-md border border-navy-100">
              <button
                type="button"
                onClick={() => toggleCategory(cat)}
                className="flex w-full items-center justify-between bg-navy-50 px-3 py-2 text-left"
              >
                <span className="flex items-center gap-2">
                  <span className="badge bg-navy-100 text-navy-600">{CATEGORY_LABELS[cat] || cat}</span>
                  <span className="text-xs text-navy-400">{perms.length}</span>
                </span>
                <span className="text-navy-400">{openCategories.has(cat) ? '▾' : '▸'}</span>
              </button>
              {openCategories.has(cat) && (
                <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-navy-100">
                  <thead className="bg-navy-50/50">
                    <tr>
                      <th className="table-th">Permission</th>
                      <th className="table-th">Status</th>
                      <th className="table-th">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-50">
                    {perms.map((p) => (
                      <tr key={p.key}>
                        <td className="table-td">
                          <p className="text-sm text-navy-800">{p.label}</p>
                          <p className="text-xs text-navy-400">{p.key}</p>
                        </td>
                        <td className="table-td">
                          <span className={`badge ${p.granted ? 'bg-green-100 text-green-800' : 'bg-navy-100 text-navy-500'}`}>
                            {p.granted ? 'Granted' : 'Denied'}
                          </span>
                        </td>
                        <td className="table-td text-xs text-navy-500">{p.source || 'Default: denied'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          ))}
          {filtered.length === 0 && <p className="text-sm text-navy-400">No permissions match &quot;{search}&quot;.</p>}
        </div>
      )}
    </Collapsible>
  );
}

// ---- Roles & Permissions tab ----

function RolesPermissionsTab({ userId, onPermissionsChanged, readOnly = false }) {
  const [loading, setLoading] = useState(true);
  const [allRoles, setAllRoles] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [userRoles, setUserRoles] = useState([]);
  const [primaryRoleId, setPrimaryRoleId] = useState(null);
  const [rolesError, setRolesError] = useState('');
  const [overrides, setOverrides] = useState([]);
  const [overridesError, setOverridesError] = useState('');
  const [allPermissions, setAllPermissions] = useState([]);
  const [effective, setEffective] = useState([]);
  const [effectiveError, setEffectiveError] = useState('');
  const [showAssignRole, setShowAssignRole] = useState(false);
  const [showAddOverride, setShowAddOverride] = useState(false);

  // Each of the 6 calls below is independently error-handled — a caller who
  // e.g. only holds people.edit_users (not people.manage_roles or
  // people.manage_permission_overrides) will 403 on some of these, and
  // previously that 403 anywhere in a single shared Promise.all silently
  // blanked out every section, including ones the caller *does* have access
  // to (like effective permissions). Promise.allSettled + per-section error
  // state means one failing section no longer takes the others down with it.
  const load = () => {
    setLoading(true);
    setRolesError('');
    setOverridesError('');
    setEffectiveError('');
    Promise.allSettled([
      api.get('/roles'),
      api.get('/departments'),
      api.get(`/users/${userId}/roles`),
      api.get(`/users/${userId}/overrides`),
      api.get('/permissions'),
      api.get(`/users/${userId}/permissions`),
    ]).then(([roles, depts, ur, ov, perms, eff]) => {
      if (roles.status === 'fulfilled') setAllRoles(roles.value.data.roles);
      if (depts.status === 'fulfilled') setDepartments(depts.value.data.departments);
      if (ur.status === 'fulfilled') {
        setUserRoles(ur.value.data.userRoles);
        setPrimaryRoleId(ur.value.data.primaryRoleId);
      } else {
        setRolesError(errMessage(ur.reason));
      }
      if (ov.status === 'fulfilled') setOverrides(ov.value.data.overrides);
      else setOverridesError(errMessage(ov.reason));
      if (perms.status === 'fulfilled') setAllPermissions(perms.value.data.permissions);
      if (eff.status === 'fulfilled') setEffective(eff.value.data.permissions);
      else setEffectiveError(errMessage(eff.reason));
    }).finally(() => setLoading(false));
  };
  useEffect(load, [userId]);

  const assignedRoleIds = useMemo(() => new Set(userRoles.map((ur) => ur.roleId)), [userRoles]);

  const assignRole = async (roleId, departmentId) => {
    await api.post(`/users/${userId}/roles`, { roleId, departmentId: departmentId || undefined });
    setShowAssignRole(false);
    load();
    onPermissionsChanged();
  };

  const removeRole = async (ur) => {
    if (!confirm(`Remove the "${ur.role?.name}" role from this user?`)) return;
    try {
      const params = ur.departmentId ? { departmentId: ur.departmentId } : {};
      await api.delete(`/users/${userId}/roles/${ur.roleId}`, { params });
      load();
      onPermissionsChanged();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  const addOverride = async (payload) => {
    await api.post(`/users/${userId}/overrides`, payload);
    setShowAddOverride(false);
    load();
    onPermissionsChanged();
  };

  const revokeOverride = async (overrideId) => {
    if (!confirm('Revoke this override?')) return;
    try {
      await api.delete(`/users/${userId}/overrides/${overrideId}`);
      load();
      onPermissionsChanged();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  if (loading) return <Spinner />;

  const activeOverrides = overrides.filter((o) => !o.expired);
  const expiredOverrides = overrides.filter((o) => o.expired);

  return (
    <div className="space-y-6">
      {/* Section 1 — Assigned roles */}
      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-navy-900">Assigned roles</h2>
          {!readOnly && <button className="btn-primary" onClick={() => setShowAssignRole(true)}>+ Assign role</button>}
        </div>
        {rolesError && <div className="mb-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{rolesError}</div>}
        <div className="space-y-2">
          {userRoles.map((ur) => (
            <div key={ur.id} className="flex items-center justify-between rounded-md border border-navy-100 px-4 py-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium text-navy-800">{ur.role?.name}</p>
                  {ur.roleId === primaryRoleId && (
                    <span className="badge bg-prism/10 text-prism">Primary</span>
                  )}
                </div>
                <p className="text-xs text-navy-400">
                  {ur.role?.scope === 'department'
                    ? `Department-scoped${ur.department?.name ? ` — ${ur.department.name}` : ''}`
                    : 'System-wide'}
                </p>
              </div>
              <button hidden={readOnly} onClick={() => removeRole(ur)} className="text-xs text-red-500 hover:underline">
                Remove
              </button>
            </div>
          ))}
          {userRoles.length === 0 && !rolesError && <p className="text-sm text-navy-400">No roles assigned.</p>}
        </div>
      </div>

      {/* Section 2 — Permission overrides */}
      <div className="card p-5">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="font-semibold text-navy-900">Individual permission overrides</h2>
          {!readOnly && <button className="btn-primary" onClick={() => setShowAddOverride(true)}>+ Add override</button>}
        </div>
        <p className="mb-3 text-sm text-navy-500">Overrides apply on top of this user's roles. Use for temporary access.</p>
        {overridesError && <div className="mb-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{overridesError}</div>}

        <div className="space-y-2">
          {activeOverrides.map((o) => (
            <div key={o.id} className="rounded-md border border-navy-100 px-4 py-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-navy-800">{o.label}</p>
                    <span className={`badge ${o.granted ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                      {o.granted ? 'Granted' : 'Denied'}
                    </span>
                  </div>
                  <p className="text-xs text-navy-400">{o.permissionKey}</p>
                </div>
                <button hidden={readOnly} onClick={() => revokeOverride(o.id)} className="text-xs text-red-500 hover:underline">Revoke</button>
              </div>
              {o.reason && <p className="mt-1 text-sm text-navy-600">{o.reason}</p>}
              <p className="mt-1 text-xs text-navy-400">
                Expires: {o.expiresAt ? formatDate(o.expiresAt) : 'Never'} · Granted by: {o.grantedByUser?.displayName || 'Unknown'}
              </p>
            </div>
          ))}
          {activeOverrides.length === 0 && !overridesError && <p className="text-sm text-navy-400">No active overrides.</p>}
        </div>

        {expiredOverrides.length > 0 && (
          <div className="mt-4">
            <Collapsible title={`Expired overrides (${expiredOverrides.length})`} defaultOpen={false}>
              <div className="space-y-2">
                {expiredOverrides.map((o) => (
                  <div key={o.id} className="rounded-md border border-navy-100 px-4 py-3 opacity-70">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-navy-800">{o.label}</p>
                      <span className={`badge ${o.granted ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                        {o.granted ? 'Granted' : 'Denied'}
                      </span>
                    </div>
                    {o.reason && <p className="mt-1 text-sm text-navy-600">{o.reason}</p>}
                    <p className="mt-1 text-xs text-navy-400">
                      Expired: {formatDate(o.expiresAt)} · Granted by: {o.grantedByUser?.displayName || 'Unknown'}
                    </p>
                  </div>
                ))}
              </div>
            </Collapsible>
          </div>
        )}
      </div>

      {/* Section 3 — Effective permissions (read-only) */}
      <EffectivePermissionsSection effective={effective} error={effectiveError} />

      {showAssignRole && (
        <AssignRoleModal
          roles={allRoles}
          departments={departments}
          assignedRoleIds={assignedRoleIds}
          onAssign={assignRole}
          onClose={() => setShowAssignRole(false)}
        />
      )}
      {showAddOverride && (
        <AddOverrideModal
          permissions={allPermissions}
          onSave={addOverride}
          onClose={() => setShowAddOverride(false)}
        />
      )}
    </div>
  );
}

// ---- Profile tab ----

function ProfileTab({ user, departments, onUpdate, canManageContractor }) {
  const { user: me } = useAuth();
  // A local account's username can be changed by someone who edits users
  // (an administrator's only by an Owner: the page is read-only otherwise).
  // Directory and single sign-on accounts keep their provider's name.
  const canRename = canManageContractor && user.isLocalAccount;
  const [form, setForm] = useState({
    username: user.username,
    firstName: user.firstName || '',
    lastName: user.lastName || '',
    email: user.email || '',
    phone: formatPhone(user.phone || ''),
    phoneExt: user.phoneExt || '',
    jobTitle: user.jobTitle || '',
    departmentId: user.departmentId || '',
    userType: user.userType || 'internal',
    hourlyRate: user.hourlyRate ?? '',
  });
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setPhone = (e) => setForm((f) => ({ ...f, phone: formatPhone(e.target.value) }));

  // Break-glass lives on its own endpoint rather than the profile form: the
  // server refuses to clear the last one while SSO is required, and that
  // needs to surface immediately rather than on a general save.
  const [breakGlass, setBreakGlass] = useState(!!user.isBreakGlass);
  const [breakGlassSaving, setBreakGlassSaving] = useState(false);
  const [breakGlassError, setBreakGlassError] = useState('');

  const saveBreakGlass = async (next) => {
    setBreakGlassError('');
    setBreakGlassSaving(true);
    const previous = breakGlass;
    setBreakGlass(next);
    try {
      await api.put(`/sso-admin/break-glass/${user.id}`, { isBreakGlass: next });
    } catch (err) {
      setBreakGlass(previous);
      setBreakGlassError(errMessage(err, 'Could not change break-glass access'));
    } finally {
      setBreakGlassSaving(false);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...(canRename && form.username.trim() !== user.username ? { username: form.username.trim() } : {}),
        firstName: form.firstName.trim() || null,
        lastName: form.lastName.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        phoneExt: form.phoneExt || null,
        jobTitle: form.jobTitle.trim() || null,
        departmentId: form.departmentId || null,
      };
      if (canManageContractor) {
        payload.userType = form.userType;
        payload.hourlyRate = form.userType === 'contractor' && form.hourlyRate !== '' ? Number(form.hourlyRate) : null;
      }
      await onUpdate(payload);
    } finally {
      setSaving(false);
    }
  };

  const resetPassword = async () => {
    const pw = prompt(`Set a new temporary password for ${user.displayName} (min 8 chars).\nThey will be required to change it on next login. Their API keys and Claude connections end now.`);
    if (!pw) return;
    await onUpdate({ password: pw });
    alert('Password reset. The user must change it on next login.');
  };

  const resetSecondStep = async () => {
    if (!window.confirm(`Clear ${user.displayName}'s second step? They are signed out, and set up a new one at their next sign-in.`)) return;
    try {
      await api.delete(`/users/${user.id}/second-step`);
      alert('Second step cleared.');
    } catch (err) {
      alert(errMessage(err));
    }
  };

  return (
    <div className="card space-y-4 p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {!canRename && (
          <div>
            <label className="label">Username</label>
            <p className="text-sm text-navy-700">{user.username}</p>
          </div>
        )}
        <div>
          <label className="label">Last login</label>
          <p className="text-sm text-navy-700">{formatDate(user.lastLogin)}</p>
        </div>
        <div>
          <label className="label">Account type</label>
          <p className="text-sm text-navy-700">{user.isLocalAccount ? 'Local' : 'Active Directory'}</p>
        </div>
        {user.isLocalAccount && (
          <div>
            <label className="label">Break-glass access</label>
            <label className="flex items-start gap-2 text-sm text-navy-700">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-navy-300 text-prism"
                checked={!!breakGlass}
                onChange={(e) => saveBreakGlass(e.target.checked)}
                disabled={breakGlassSaving}
              />
              <span>
                Can still sign in with a password while single sign-on is required.
                <span className="block text-xs text-navy-400">
                  Keep at least one, so a problem with your identity provider cannot lock everyone out.
                </span>
              </span>
            </label>
            {breakGlassError && <p className="mt-1 text-xs text-red-600">{breakGlassError}</p>}
          </div>
        )}
        <div>
          <label className="label">Primary role</label>
          <p className="text-sm text-navy-700">{user.primaryRole?.name || 'None assigned'}</p>
          <p className="text-xs text-navy-400">Manage in the Roles &amp; Permissions tab.</p>
        </div>
      </div>
      <form onSubmit={save} className="grid grid-cols-1 gap-4 border-t border-navy-100 pt-4 sm:grid-cols-2">
        {canRename && (
          <div className="sm:col-span-2 sm:w-1/2 sm:pr-2">
            <label className="label" htmlFor="profile-username">Username</label>
            <input id="profile-username" className="input" value={form.username} onChange={set('username')} required autoComplete="off" />
            <p className="mt-1 text-xs text-navy-400">Used to sign in. Letters, numbers, dots, dashes and underscores.</p>
          </div>
        )}
        <div>
          <label className="label">First name</label>
          <input className="input" value={form.firstName} onChange={set('firstName')} />
        </div>
        <div>
          <label className="label">Last name</label>
          <input className="input" value={form.lastName} onChange={set('lastName')} />
        </div>
        <div>
          <label className="label">Email</label>
          <input type="email" className="input" value={form.email} onChange={set('email')} />
        </div>
        <div>
          <label className="label" htmlFor="user-phone">Phone</label>
          <div className="flex gap-2">
            <input id="user-phone" className="input min-w-0 flex-1" value={form.phone} onChange={setPhone} placeholder="(555) 123-4567" inputMode="tel" />
            <input aria-label="Extension" className="input w-24" value={form.phoneExt} onChange={(e) => setForm((f) => ({ ...f, phoneExt: formatExtension(e.target.value) }))} placeholder="Ext." inputMode="numeric" />
          </div>
        </div>
        <div>
          <label className="label">Job title</label>
          <input className="input" value={form.jobTitle} onChange={set('jobTitle')} />
        </div>
        <div>
          <label className="label">Department</label>
          <select className="input" value={form.departmentId} onChange={set('departmentId')}>
            <option value="">None</option>
            <DepartmentOptions departments={departments} />
          </select>
        </div>
        {canManageContractor && (
          <div>
            <label className="label">User type</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, userType: 'internal' }))}
                className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${form.userType === 'internal' ? 'border-prism bg-prism/10 text-prism' : 'border-navy-200 text-navy-600'}`}
              >
                Internal
              </button>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, userType: 'contractor' }))}
                className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${form.userType === 'contractor' ? 'border-prism bg-prism/10 text-prism' : 'border-navy-200 text-navy-600'}`}
              >
                Contractor
              </button>
            </div>
          </div>
        )}
        {canManageContractor && form.userType === 'contractor' && (
          <div>
            <label className="label">Hourly rate ($)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input"
              value={form.hourlyRate}
              onChange={set('hourlyRate')}
              placeholder="0.00"
            />
          </div>
        )}
        <div className="sm:col-span-2 flex justify-end gap-3">
          {user.isLocalAccount && (
            <button type="button" className="btn-secondary" onClick={resetPassword}>Reset password</button>
          )}
          {user.id !== me.id && (
            <button type="button" className="btn-secondary" onClick={resetSecondStep}>Lost second step</button>
          )}
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}

// ---- Performance tab ----

function StarRating({ value }) {
  const full = Math.round(value);
  return (
    <span className="text-xl leading-none text-amber-500">
      {'★'.repeat(full)}
      <span className="text-navy-200">{'★'.repeat(5 - full)}</span>
    </span>
  );
}

function formatHours(hours) {
  if (hours === null || hours === undefined) return '—';
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

function PerfCard({ label, children }) {
  return (
    <div className="rounded-[10px] border border-navy-100 bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-navy-400">{label}</p>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function PerformanceTab({ userId }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/csat/stats', { params: { userId } })
      .then(({ data }) => setStats(data))
      .catch((err) => setError(errMessage(err)));
  }, [userId]);

  if (error) return <div className="rounded-md bg-red-50 p-4 text-red-700">{error}</div>;
  if (!stats) return <Spinner />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-navy-500">
        CSAT ratings and response/resolution times, computed from this technician&apos;s closed tickets and
        survey responses.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PerfCard label="Overall CSAT rating">
          {stats.showRating ? (
            <div className="flex items-baseline gap-2">
              <StarRating value={stats.avgRating || 0} />
              <span className="text-sm font-semibold text-navy-900">{stats.avgRating?.toFixed(1)}/5</span>
            </div>
          ) : (
            <p className="text-sm text-navy-400">
              Not enough responses yet ({stats.responseCount}/{stats.minTicketsToShowRating})
            </p>
          )}
          {stats.showRating && (
            <p className="mt-1 text-xs text-navy-400">{stats.responseCount} response{stats.responseCount === 1 ? '' : 's'}</p>
          )}
        </PerfCard>
        <PerfCard label="Avg first response time">
          <p className="text-xl font-bold text-navy-900">{formatHours(stats.avgFirstResponseHours)}</p>
        </PerfCard>
        <PerfCard label="Avg resolution time">
          <p className="text-xl font-bold text-navy-900">{formatHours(stats.avgResolutionHours)}</p>
        </PerfCard>
        <PerfCard label="Tickets closed">
          <p className="text-xl font-bold text-navy-900">{stats.ticketsClosedThisMonth}</p>
          <p className="text-xs text-navy-400">this month · {stats.ticketsClosedThisYear} this year</p>
        </PerfCard>
      </div>
    </div>
  );
}

// ---- Page ----

export default function UserDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const {
    refreshPermissions, refresh, isOwner, isTheOwner, user: me, hasAnyPermission,
  } = useAuth();
  const canEditUsers = usePermission('people.edit_users');
  const [user, setUser] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [tab, setTab] = useState('profile');

  const load = () => {
    Promise.all([api.get(`/users/${id}`), api.get('/departments')])
      .then(([u, d]) => { setUser(u.data.user); setDepartments(d.data.departments); })
      .catch((err) => {
        if (isForbidden(err)) setForbidden(true);
        else setError(errMessage(err));
      })
      .finally(() => setLoading(false));
  };
  useEffect(load, [id]);

  // "Make contact": copy this user into a contact (a one-time copy), or point
  // at the contact that already has their email.
  const [contactNote, setContactNote] = useState('');
  const makeContact = async () => {
    setContactNote('');
    try {
      const { data } = await api.post(`/users/${id}/contact`);
      setUser((u) => ({ ...u, contact: { id: data.contact.id } }));
      setContactNote('Contact created.');
    } catch (err) {
      if (err?.response?.data?.code === 'CONTACT_EXISTS') {
        setUser((u) => ({ ...u, contact: { id: err.response.data.contactId } }));
        setContactNote('A contact with this email already exists.');
      } else {
        setContactNote(errMessage(err));
      }
    }
  };

  const updateUser = async (changes) => {
    try {
      const { data } = await api.patch(`/users/${id}`, changes);
      setUser((u) => ({ ...u, ...data.user }));
      if (changes.username !== undefined && data.user.id === me?.id) refresh();
    } catch (err) {
      alert(errMessage(err));
    }
  };

  if (loading) return <Spinner />;
  if (forbidden) return <AccessRestricted />;
  if (error) return <div className="rounded-md bg-red-50 p-4 text-red-700">{error}</div>;
  if (!user) return null;

  const TABS = [
    { key: 'profile', label: 'Profile' },
    { key: 'access', label: 'Roles & Permissions' },
    { key: 'performance', label: 'Performance' },
  ];

  // An administrator's account (another one) is changed only by an Owner
  // (user decision 2026-10-11); the server refuses anyone else.
  const readOnly = !!user.administrator && !isOwner && user.id !== me?.id;

  // "All users" only for someone who may open the list (not a person on
  // their own profile without people permissions).
  const canOpenUsers = canOpen(findPage('/admin/users').access, { role: me?.role, isOwner, hasAnyPermission });
  const deleteUser = async () => {
    if (!confirm(`Delete ${user.displayName}? This can't be undone.`)) return;
    try {
      await api.delete(`/users/${user.id}`);
      navigate('/admin/users');
    } catch (err) {
      alert(errMessage(err));
    }
  };
  const title = (
    <>
      {user.displayName}
      {user.ownerLevel && (
        <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 align-middle text-xs font-medium text-amber-800">
          <OwnerBadge level={user.ownerLevel} size={13} />
          {user.ownerLevel === 'owner' ? 'Owner' : 'Secondary owner'}
        </span>
      )}
    </>
  );

  return (
    <SettingsPage title={title} description={user.username} width="wide"
      actions={(
        <>
          {contactNote && <span role="status" className="text-sm text-navy-500">{contactNote}</span>}
          {canEditUsers && (user.contact
            ? <Link to={`/contacts/${user.contact.id}`} className="btn-secondary">Open contact</Link>
            : <button type="button" onClick={makeContact} className="btn-secondary" title="Copy this person into Contacts, so tickets can be raised for them">Make contact</button>)}
          {canOpenUsers && <Link to="/admin/users" className="btn-secondary">All users</Link>}
          {/* Moved here from the Users list (owner, 2026-11-14); Reset password is on Profile. */}
          {canEditUsers && !readOnly && user.id !== me?.id && !user.ownerLevel && (
            <button type="button" onClick={deleteUser} className="btn-danger">Delete user</button>
          )}
        </>
      )}>
      {readOnly && (
        <div className="rounded-md border border-navy-200 bg-navy-50 p-3 text-sm text-navy-600">
          Only an Owner can change an administrator&apos;s account.
        </div>
      )}
      {/* The owner's controls, on another System Administrator's account. */}
      {isTheOwner && user.administrator && user.id !== me?.id && (
        <OwnershipPanel user={user} onChanged={load} />
      )}

      <div className="flex gap-2 border-b border-navy-100">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-prism text-prism' : 'border-transparent text-navy-500 hover:text-navy-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <fieldset disabled={readOnly}>
          <ProfileTab user={user} departments={departments} onUpdate={updateUser} canManageContractor={canEditUsers} />
        </fieldset>
      )}
      {tab === 'access' && (
        <>
          <RolesPermissionsTab userId={id} onPermissionsChanged={refreshPermissions} readOnly={readOnly} />
          <CompanyAccessPanel userId={id} readOnly={readOnly} />
        </>
      )}
      {tab === 'performance' && <PerformanceTab userId={id} />}
    </SettingsPage>
  );
}
