import { useEffect, useState } from 'react';
import api, { errMessage } from '../../api/api';
import DepartmentOptions from '../companies/DepartmentOptions';

// The roles this person may hand out, and the departments.
export function useRolesAndDepartments(onError) {
  const [lists, setLists] = useState({ roles: [], departments: [] });
  useEffect(() => {
    Promise.all([api.get('/roles', { params: { grantable: 1 } }), api.get('/departments')])
      // "Requester" is retired: contacts replace it.
      .then(([r, d]) => setLists({ roles: r.data.roles.filter((x) => x.grantable && x.name !== 'Requester'), departments: d.data.departments }))
      .catch((err) => onError(errMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return lists;
}

// What is missing before an account can be made, or ''.
export function choiceProblem(name, choice, roles) {
  const role = roles.find((r) => String(r.id) === String(choice?.roleId));
  if (!role) return `Choose a role for ${name}`;
  if (role.scope === 'department' && !choice.departmentId) return `Choose a department for ${name}: the ${role.name} role applies within one`;
  return '';
}

export function RoleSelect({ value, onChange, roles, ...rest }) {
  return (
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">Choose a role</option>
      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
  );
}

export function DepartmentSelect({ value, onChange, departments, ...rest }) {
  return (
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">None</option>
      <DepartmentOptions departments={departments} />
    </select>
  );
}
