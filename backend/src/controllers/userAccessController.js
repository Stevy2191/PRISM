// Per-user role assignment, permission overrides, and effective-permission
// explain view — powers the "Roles & Permissions" tab on the user detail page.
const { User, Role, UserRole, Department, Permission, UserPermissionOverride } = require('../models');
const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit, writeSystemAudit } = require('../middleware/audit');
const { invalidateUserPermissions, explainUserPermissions } = require('../services/permissionService');
const { assertCanHandOutRole, assertCanGrantPermissions } = require('../services/roleGrant');
const bcrypt = require('bcryptjs');
const {
  assertCanManageAccount, assertKeepsSystemAdmin, assertTheOwner, handOverOwnership, SYSTEM_ADMIN,
} = require('../services/ownership');
const { settleAccountRoles, needsFallback } = require('../services/accountRoles');

const userAttrs = ['id', 'displayName', 'username'];

async function loadUser(id) {
  const user = await User.findByPk(id, { include: [{ model: Department, as: 'department' }] });
  if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
  return user;
}

// ---- Roles ----

// GET /users/:id/roles
const listRoles = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  const userRoles = await UserRole.findAll({
    where: { userId: user.id },
    include: [
      { model: Role, as: 'role' },
      { model: User, as: 'assignedByUser', attributes: userAttrs },
      { model: Department, as: 'department', attributes: ['id', 'name'] },
    ],
    order: [['assignedAt', 'ASC']],
  });
  res.json({ userRoles, primaryRoleId: user.roleId });
});

// POST /users/:id/roles — Body: { roleId, departmentId? }. departmentId is
// required when the role is scope='department' (which department this
// specific assignment is for — the role itself may be a reusable template
// with no department of its own).
const assignRole = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  if (user.id !== req.user.id) await assertCanManageAccount(req.user, user);
  const roleId = parseInt(req.body?.roleId, 10);
  if (!roleId) throw new ApiError(400, 'roleId is required', 'VALIDATION_ERROR');

  const role = await Role.findByPk(roleId);
  if (!role) throw new ApiError(400, 'Role does not exist', 'VALIDATION_ERROR');
  let departmentId = null;
  if (role.scope === 'department') {
    departmentId = parseInt(req.body?.departmentId, 10) || null;
    if (!departmentId) throw new ApiError(400, 'Select which department this role applies to', 'VALIDATION_ERROR');
    const dept = await Department.findByPk(departmentId);
    if (!dept) throw new ApiError(400, 'Department does not exist', 'VALIDATION_ERROR');
  }
  await assertCanHandOutRole(req.user, role, user.id, departmentId);

  // MariaDB treats every NULL as distinct for unique-index purposes, so the
  // (userId, roleId, departmentId) unique index alone wouldn't stop a
  // duplicate system-scoped assignment (departmentId always null there) —
  // check explicitly rather than relying on findOrCreate's index-driven atomicity.
  const existing = await UserRole.findOne({ where: { userId: user.id, roleId, departmentId } });
  if (existing) {
    throw new ApiError(409, `User already has this role${departmentId ? ' for this department' : ''}`, 'ALREADY_ASSIGNED');
  }
  const userRole = await UserRole.create({
    userId: user.id, roleId, departmentId, assignedAt: new Date(), assignedBy: req.user.id,
  });

  // A user with no main role yet gets one; a top role sets the legacy marker.
  await settleAccountRoles(user, { assignedBy: req.user.id });

  await writeAudit(req, 'user.assign_role', 'User', user.id, { roleId, roleName: role.name, departmentId });
  await writeSystemAudit(req, 'role_assigned', user.id, { roleId, roleName: role.name, departmentId });

  const fresh = await UserRole.findByPk(userRole.id, {
    include: [
      { model: Role, as: 'role' },
      { model: User, as: 'assignedByUser', attributes: userAttrs },
      { model: Department, as: 'department', attributes: ['id', 'name'] },
    ],
  });
  res.status(201).json({ userRole: fresh, primaryRoleId: user.roleId || roleId });
});

// DELETE /users/:id/roles/:roleId
const removeRole = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  // Removing a primary role falls back to the department default, which can
  // be a bigger role — so, like assigning, it's never done to yourself.
  if (user.id === req.user.id) throw new ApiError(403, 'You cannot change your own roles', 'FORBIDDEN');
  await assertCanManageAccount(req.user, user);
  const roleId = parseInt(req.params.roleId, 10);
  // Optional disambiguator: a department-scoped role can be assigned to the
  // same user for more than one department (e.g. Department Manager for
  // both IT and EMS) — without this, the first matching row wins.
  const where = { userId: user.id, roleId };
  if (req.query.departmentId !== undefined) where.departmentId = parseInt(req.query.departmentId, 10) || null;

  const userRole = await UserRole.findOne({ where, include: [{ model: Role, as: 'role' }] });
  if (!userRole) throw new ApiError(404, 'Role assignment not found', 'NOT_FOUND');
  const roleName = userRole.role?.name;
  // An owner (or secondary owner) keeps System Administrator.
  if (roleName === SYSTEM_ADMIN && userRole.role?.isSystemRole) await assertKeepsSystemAdmin(user);
  // Removing the last role hands out the department default: the remover
  // must be able to hand that out too (Owner review M1). While other roles
  // remain, the best of them becomes the main role instead.
  let fallbackRoleId = user.department?.defaultRoleId || null;
  if (fallbackRoleId && !(await needsFallback(user, [userRole.id]))) fallbackRoleId = null;
  if (fallbackRoleId) {
    const fallback = await Role.findByPk(fallbackRoleId);
    if (fallback) await assertCanHandOutRole(req.user, fallback, user.id);
    else fallbackRoleId = null;
  }
  await userRole.destroy();
  await settleAccountRoles(user, { fallbackRoleId, assignedBy: req.user.id });

  await writeAudit(req, 'user.remove_role', 'User', user.id, { roleId });
  await writeSystemAudit(req, 'role_removed', user.id, { roleId, roleName });
  res.json({ ok: true, primaryRoleId: user.roleId });
});

// ---- Permission overrides ----

// GET /users/:id/overrides
const listOverrides = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  const overrides = await UserPermissionOverride.findAll({
    where: { userId: user.id },
    include: [{ model: User, as: 'grantedByUser', attributes: userAttrs }],
    order: [['createdAt', 'DESC']],
  });

  const permissionByKey = new Map((await Permission.findAll()).map((p) => [p.key, p]));
  const withMeta = overrides.map((o) => {
    const json = o.toJSON();
    const permission = permissionByKey.get(o.permissionKey);
    json.label = permission?.label || o.permissionKey;
    json.category = permission?.category || null;
    json.expired = !!(o.expiresAt && new Date(o.expiresAt) <= new Date());
    return json;
  });
  res.json({ overrides: withMeta });
});

// POST /users/:id/overrides — Body: { permissionKey, granted, reason?, expiresAt? }
// Nobody overrides their own permissions: granting yourself one, or revoking
// a deny that limits you, is self-escalation (S11).
function assertNotOwnPermissions(req, user) {
  if (user.id === req.user.id) throw new ApiError(403, 'You cannot change your own permissions', 'FORBIDDEN');
}

const createOverride = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  assertNotOwnPermissions(req, user);
  await assertCanManageAccount(req.user, user);
  const { permissionKey, granted, reason, expiresAt } = req.body || {};

  const permission = await Permission.findOne({ where: { key: permissionKey } });
  if (!permission) throw new ApiError(400, 'permissionKey does not exist', 'VALIDATION_ERROR');
  if (typeof granted !== 'boolean') throw new ApiError(400, 'granted must be true or false', 'VALIDATION_ERROR');
  if (granted) await assertCanGrantPermissions(req.user, [permission.key]);

  let resolvedExpiresAt = null;
  if (expiresAt) {
    const d = new Date(expiresAt);
    if (Number.isNaN(d.getTime())) throw new ApiError(400, 'Invalid expiresAt', 'VALIDATION_ERROR');
    resolvedExpiresAt = d;
  }

  const override = await UserPermissionOverride.create({
    userId: user.id,
    permissionKey,
    granted,
    reason: reason || null,
    expiresAt: resolvedExpiresAt,
    grantedBy: req.user.id,
  });

  invalidateUserPermissions(user.id);
  await writeAudit(req, 'user.create_override', 'User', user.id, { permissionKey, granted, expiresAt: resolvedExpiresAt });
  await writeSystemAudit(req, 'override_granted', user.id, {
    permissionKey, granted, reason: reason || null, expiresAt: resolvedExpiresAt,
  });

  const fresh = await UserPermissionOverride.findByPk(override.id, {
    include: [{ model: User, as: 'grantedByUser', attributes: userAttrs }],
  });
  res.status(201).json({ override: fresh });
});

// DELETE /users/:id/overrides/:overrideId
const revokeOverride = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  assertNotOwnPermissions(req, user);
  await assertCanManageAccount(req.user, user);
  const override = await UserPermissionOverride.findOne({ where: { id: req.params.overrideId, userId: user.id } });
  if (!override) throw new ApiError(404, 'Override not found', 'NOT_FOUND');

  await override.destroy();
  invalidateUserPermissions(user.id);
  await writeAudit(req, 'user.revoke_override', 'User', user.id, { permissionKey: override.permissionKey });
  await writeSystemAudit(req, 'override_revoked', user.id, {
    permissionKey: override.permissionKey, granted: override.granted, reason: override.reason,
  });
  res.json({ ok: true });
});

// ---- Effective permissions (read-only) ----

// GET /users/:id/permissions
const getEffectivePermissions = asyncHandler(async (req, res) => {
  const user = await loadUser(req.params.id);
  const permissions = await explainUserPermissions(user.id);
  res.json({ permissions });
});

// ---- Ownership (user decisions 2026-10-11) ----

// PUT /users/:id/owner — { secondary: true|false }. The owner marks or
// unmarks a System Administrator as a secondary owner.
const setOwnerMark = asyncHandler(async (req, res) => {
  await assertTheOwner(req.user, 'Marking owners');
  const user = await loadUser(req.params.id);
  const { secondary } = req.body || {};
  if (typeof secondary !== 'boolean') throw new ApiError(400, 'secondary must be true or false', 'VALIDATION_ERROR');
  if (user.ownerLevel === 'owner') {
    throw new ApiError(400, 'You are the owner: hand ownership to someone else instead', 'VALIDATION_ERROR');
  }
  if (secondary) {
    const admin = await Role.findOne({ where: { name: SYSTEM_ADMIN, isSystemRole: true }, attributes: ['id'] });
    const holds = admin && (user.roleId === admin.id || await UserRole.findOne({ where: { userId: user.id, roleId: admin.id } }));
    if (!holds || !user.isActive) {
      throw new ApiError(400, 'Only a System Administrator can be marked as an owner', 'VALIDATION_ERROR');
    }
  }
  const ownerLevel = secondary ? 'secondary' : null;
  if (user.ownerLevel !== ownerLevel) {
    await user.update({ ownerLevel });
    invalidateUserPermissions(user.id);
    await writeAudit(req, secondary ? 'owner.mark_secondary' : 'owner.unmark_secondary', 'User', user.id, { username: user.username });
    await writeSystemAudit(req, secondary ? 'owner_marked' : 'owner_unmarked', user.id, { level: 'secondary' });
  }
  res.json({ user: await User.findByPk(user.id, { attributes: { exclude: ['passwordHash'] } }) });
});

// POST /users/:id/owner/transfer — { password }. The owner hands ownership
// to a local, active System Administrator, confirming with their password.
// They stay a System Administrator.
const transferOwnership = asyncHandler(async (req, res) => {
  await assertTheOwner(req.user, 'Handing over ownership');
  const target = await loadUser(req.params.id);
  const me = await User.findByPk(req.user.id);
  const { password } = req.body || {};
  if (typeof password !== 'string' || !me.passwordHash || !(await bcrypt.compare(password, me.passwordHash))) {
    throw new ApiError(403, 'Your password is incorrect', 'WRONG_PASSWORD');
  }
  const from = me.username;
  await handOverOwnership(me, target);
  await writeAudit(req, 'owner.transfer', 'User', target.id, { from, to: target.username, via: 'app' });
  await writeSystemAudit(req, 'owner_transferred', target.id, { from, to: target.username });
  res.json({ user: await User.findByPk(target.id, { attributes: { exclude: ['passwordHash'] } }) });
});

module.exports = {
  listRoles, assignRole, removeRole, listOverrides, createOverride, revokeOverride, getEffectivePermissions,
  setOwnerMark, transferOwnership,
};
