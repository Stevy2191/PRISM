// Who may hand out a role. A role is a bundle of permissions and, through
// RoleCompanyAccess, of company reach — so giving one is privilege-granting,
// and every path that does it (role assignment, a user's legacy role, the
// role a new account starts with, a department's default role) applies the
// same rules (S11; plan 2a review R8):
//   - nobody changes their own roles;
//   - only a System Administrator (who can't be company-fenced) can grant
//     System Administrator;
//   - a fenced granter can't grant a role that reaches companies they can't.
// Editing what a role or user may do follows the same idea (plan 3c security
// review): nobody but a System Administrator changes the permissions of a
// role they hold, or grants a permission they don't hold themselves.
const { Role, RoleCompanyAccess, UserRole } = require('../models');
const { ApiError } = require('../middleware/error');
const {
  isUnfenceable, getUserCompanyIds, resolveUserPermissions, departmentsFor,
} = require('./permissionService');
const { assertOwner, assertCanManageAccount } = require('./ownership');

// Scope tiers: holding a broader one covers granting a narrower one.
const BROADER = {};
for (const [narrow, ...broader] of [
  ['tickets.view_own', 'tickets.view_department', 'tickets.view_all'],
  ['tickets.view_department', 'tickets.view_all'],
  ['tickets.edit_own', 'tickets.edit_department', 'tickets.edit_all'],
  ['tickets.edit_department', 'tickets.edit_all'],
  ['projects.view_own', 'projects.view_department', 'projects.view_all'],
  ['projects.view_department', 'projects.view_all'],
  ['projects.edit_own', 'projects.edit_department', 'projects.edit_all'],
  ['projects.edit_department', 'projects.edit_all'],
  ['reports.view_own', 'reports.view_department', 'reports.view_all'],
  ['reports.view_department', 'reports.view_all'],
  ['people.view_own_department', 'people.view_all'],
]) BROADER[narrow] = broader;

// keys: permissions being granted (to a role, a new role or a user).
async function assertCanGrantPermissions(actor, keys) {
  if (!keys.length || (await isUnfenceable(actor))) return;
  const held = await resolveUserPermissions(actor.id);
  const holds = (key) => !!held[key] || (BROADER[key] || []).some((b) => !!held[b]);
  if (!keys.every(holds)) throw new ApiError(403, 'You can only grant permissions you hold', 'FORBIDDEN');
}

async function assertNotOwnRolePermissions(actor, role) {
  if (await isUnfenceable(actor)) return;
  const holds = actor.roleId === role.id
    || !!(await UserRole.findOne({ where: { userId: actor.id, roleId: role.id }, attributes: ['userId'] }));
  if (holds) throw new ApiError(403, 'You cannot change the permissions of a role you hold', 'FORBIDDEN');
}

const SYSTEM_ADMIN = 'System Administrator';

// Only an Owner makes System Administrators (user decision 2026-10-11).
async function assertCanGrantSystemAdmin(actor) {
  await assertOwner(actor, 'Granting the System Administrator role');
}

function assertNotSelf(actor, targetUserId) {
  if (targetUserId !== undefined && targetUserId === actor.id) {
    throw new ApiError(403, 'You cannot change your own roles', 'FORBIDDEN');
  }
}

// `role` is a loaded Role. `targetUserId` is omitted when no user is the
// target yet (a department's default role).
async function assertCanGrantRole(actor, role, targetUserId) {
  assertNotSelf(actor, targetUserId);
  if (role.name === SYSTEM_ADMIN) await assertCanGrantSystemAdmin(actor);
  const reachable = await getUserCompanyIds(actor);
  if (reachable === null) return;
  const rows = await RoleCompanyAccess.findAll({ where: { roleId: role.id }, attributes: ['companyId'] });
  if (rows.some((r) => !reachable.includes(r.companyId))) {
    throw new ApiError(403, 'You can only grant companies you can reach', 'FORBIDDEN');
  }
}

// The legacy User.role enum: 'admin' maps to System Administrator.
async function assertCanSetLegacyRole(actor, legacyRole, targetUserId) {
  assertNotSelf(actor, targetUserId);
  if (legacyRole === 'admin') await assertCanGrantSystemAdmin(actor);
  const seed = await Role.findOne({ where: { name: legacyRole === 'admin' ? SYSTEM_ADMIN : 'System Technician', isSystemRole: true } });
  if (seed) await assertCanGrantRole(actor, seed, undefined);
}

// Handing a role to someone (assigning it, choosing it for a new account,
// making it a department's default): everything assertCanGrantRole checks,
// and — unless the actor is the owner (System Administrator, user decision
// 2026-10-11) — the role carries nothing more than the actor holds. For a role
// that applies within one department, the actor's own department access must
// reach that one.
async function assertCanHandOutRole(actor, role, targetUserId, departmentId) {
  await assertCanGrantRole(actor, role, targetUserId);
  if (await isUnfenceable(actor)) return;
  const { RolePermission, Permission } = require('../models'); // eslint-disable-line global-require
  const rows = await RolePermission.findAll({
    where: { roleId: role.id, granted: true }, include: [{ model: Permission, as: 'permission', attributes: ['key'] }],
  });
  const keys = rows.map((r) => r.permission?.key).filter(Boolean);
  await assertCanGrantPermissions(actor, keys);
  const place = role.scope === 'department' ? role.departmentId ?? departmentId : null;
  if (place && !(await coversDepartments(actor, keys, () => [Number(place)]))) {
    throw new ApiError(403, 'You can only give this role for a department you have the same access in', 'FORBIDDEN');
  }
}

const isDepartmentKey = (key) => key.endsWith('_department');

// Whether the actor holds each department permission in `keys` (or its
// organization-wide version) in every department `placesOf(key)` names.
async function coversDepartments(actor, keys, placesOf) {
  const held = await resolveUserPermissions(actor.id);
  for (const key of keys.filter(isDepartmentKey)) {
    if ((BROADER[key] || []).some((b) => held[b])) continue; // eslint-disable-line no-continue
    /* eslint-disable no-await-in-loop */
    const mine = held[key] ? await departmentsFor(actor, key) : [];
    const theirs = (await placesOf(key)).filter((id) => id !== -1);
    /* eslint-enable no-await-in-loop */
    if (!held[key] || !theirs.every((id) => mine.includes(id))) return false;
  }
  return true;
}

// Whether everything `target` can do, `actor` can do too, "department" access
// included: it has to reach the same departments.
async function hasAccessOf(actor, target) {
  if (await isUnfenceable(actor)) return true;
  const [mine, theirs, myCompanies, theirCompanies] = await Promise.all([
    resolveUserPermissions(actor.id), resolveUserPermissions(target.id), getUserCompanyIds(actor), getUserCompanyIds(target),
  ]);
  const keys = Object.keys(theirs).filter((key) => theirs[key]);
  if (!(await coversDepartments(actor, keys, (key) => departmentsFor(target, key)))) return false;
  // Someone's own work is covered by the same permission, a wider one, or a
  // department one that reaches the department they are in.
  for (const key of keys.filter((k) => !isDepartmentKey(k) && !mine[k])) {
    let covered = false;
    for (const b of (BROADER[key] || []).filter((k) => mine[k])) {
      // eslint-disable-next-line no-await-in-loop
      covered ||= !isDepartmentKey(b) || (await departmentsFor(actor, b)).includes(target.departmentId);
    }
    if (!covered) return false;
  }
  return myCompanies === null || (theirCompanies !== null && theirCompanies.every((id) => myCompanies.includes(id)));
}

// Changing how someone signs in (their password, username, email address or
// second step) lets the changer sign in as them. So an administrator's needs
// an Owner, and anyone else's needs all the access they have. `what` starts
// the refusal: "Resetting this password".
async function assertCanChangeSignIn(actor, target, what) {
  if (actor.id === target.id) return;
  await assertCanManageAccount(actor, target);
  if (!(await hasAccessOf(actor, target))) {
    throw new ApiError(403, `${what} needs an administrator, because this person has access you don't`, 'MORE_ACCESS');
  }
}

module.exports = {
  assertCanChangeSignIn,
  assertCanGrantRole,
  assertCanHandOutRole, assertCanSetLegacyRole, assertCanGrantSystemAdmin, assertCanGrantPermissions, assertNotOwnRolePermissions,
};
