// Resolves a user's effective permissions from their assigned roles plus any
// personal overrides, and caches the result in memory for the process
// lifetime (this app runs as a single backend instance — see the migration
// investigation notes; there is no Redis dependency here).
//
// Resolution priority (highest wins):
//   1. user_permission_overrides (unexpired) for that permission key
//   2. role_permissions — granted if ANY of the user's roles grants it
//   3. default: false
const { Op } = require('sequelize');
const {
  User, UserRole, RolePermission, Permission, UserPermissionOverride, Role, ProjectMember, Ticket, Project, Contact,
  UserCompanyAccess, RoleCompanyAccess,
} = require('../models');

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map(); // userId -> { permissions, departments, ownerLevel, expiresAt }

function getCached(userId) {
  const entry = cache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    cache.delete(userId);
    return null;
  }
  return entry.permissions;
}

// Call whenever a user's roles or overrides change (role assignment,
// role_permissions edit, override create/update/delete).
function invalidateUserPermissions(userId) {
  cache.delete(userId);
  companyCache.delete(userId); // eslint-disable-line no-use-before-define
}

// The owner mark can change outside this process (the server's owner
// recovery command): authentication passes each request's freshly loaded
// account here, and a set cached under a different mark is dropped.
function noteOwnerLevel(user) {
  const entry = cache.get(user.id);
  if (entry && entry.ownerLevel !== (user.ownerLevel ?? null)) invalidateUserPermissions(user.id);
}

// Call whenever a role's permission grants change — affects every user
// holding that role, and we don't track that reverse mapping in-cache.
function invalidateAllPermissions() {
  cache.clear();
  companyCache.clear(); // eslint-disable-line no-use-before-define
}

// Stands for "the person's own department" until it is looked up.
const HOME = 'home';

async function resolveUserPermissions(userId) {
  const cached = getCached(userId);
  if (cached) return cached;

  const [allPermissions, user, userRoles] = await Promise.all([
    Permission.findAll({ attributes: ['id', 'key'] }),
    User.findByPk(userId, { attributes: ['id', 'roleId', 'ownerLevel'] }),
    UserRole.findAll({ where: { userId }, attributes: ['roleId', 'departmentId'] }),
  ]);

  const roleIds = new Set(userRoles.map((ur) => ur.roleId));
  if (user && user.roleId && !roleIds.has(user.roleId)) {
    userRoles.push({ roleId: user.roleId, departmentId: null });
    roleIds.add(user.roleId);
  }

  const permissions = {};
  const departments = new Map(); // permission key -> Set of department ids and HOME
  const grantIn = (key, place) => departments.set(key, (departments.get(key) || new Set()).add(place));
  allPermissions.forEach((p) => { permissions[p.key] = false; });

  // An owner (or secondary owner) holds every permission, now and later,
  // whatever an override says (user decision 2026-10-11).
  if (user && user.ownerLevel) {
    allPermissions.forEach((p) => { permissions[p.key] = true; });
    cache.set(userId, { permissions, departments, ownerLevel: user?.ownerLevel ?? null, expiresAt: Date.now() + CACHE_TTL_MS });
    return permissions;
  }

  if (roleIds.size > 0) {
    const permByIdKey = new Map(allPermissions.map((p) => [p.id, p.key]));
    const [rolePermissions, roles] = await Promise.all([
      RolePermission.findAll({
        where: { roleId: { [Op.in]: [...roleIds] }, granted: true },
        attributes: ['roleId', 'permissionId'],
      }),
      Role.findAll({ where: { id: { [Op.in]: [...roleIds] } }, attributes: ['id', 'scope', 'departmentId'] }),
    ]);
    // Where each held role applies: the one department it is locked to, else
    // the one it was given for, else the person's own.
    const roleById = new Map(roles.map((r) => [r.id, r]));
    const placesOf = new Map();
    userRoles.forEach((ur) => {
      const role = roleById.get(ur.roleId);
      const place = role?.scope === 'department' ? role.departmentId ?? ur.departmentId ?? HOME : HOME;
      placesOf.set(ur.roleId, [...(placesOf.get(ur.roleId) || []), place]);
    });
    rolePermissions.forEach((rp) => {
      const key = permByIdKey.get(rp.permissionId);
      if (!key) return;
      permissions[key] = true;
      placesOf.get(rp.roleId).forEach((place) => grantIn(key, place));
    });
  }

  const overrides = await UserPermissionOverride.findAll({
    where: {
      userId,
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
    },
    attributes: ['permissionKey', 'granted'],
  });
  overrides.forEach((o) => {
    permissions[o.permissionKey] = !!o.granted;
    if (o.granted) grantIn(o.permissionKey, HOME);
    else departments.delete(o.permissionKey);
  });

  cache.set(userId, { permissions, departments, ownerLevel: user?.ownerLevel ?? null, expiresAt: Date.now() + CACHE_TTL_MS });
  return permissions;
}

// The departments a user may use a permission in. A department role counts in
// the department it was given for; any other role, and a personal grant, in
// the user's own. Never empty: with no department at all it is [-1], so a
// query built from it matches nothing, not everything.
async function departmentsFor(user, permissionKey) {
  await resolveUserPermissions(user.id);
  const places = cache.get(user.id)?.departments.get(permissionKey) || [];
  const ids = [...new Set([...places].map((p) => (p === HOME ? user.departmentId ?? null : p)))].filter((id) => id !== null);
  return ids.length ? ids : [-1];
}

// The departments whose contacts a user without people.view_all works with.
// Working on tickets needs no people permission, so without one it is their own.
async function contactDepartments(user) {
  if (await hasPermission(user.id, 'people.view_own_department')) return departmentsFor(user, 'people.view_own_department');
  return [user.departmentId || -1];
}

async function hasPermission(userId, permissionKey) {
  const permissions = await resolveUserPermissions(userId);
  return !!permissions[permissionKey];
}

// Whether the account has been given anything at all. Someone without a role
// (a first single sign-on, say) can sign in but opens nothing.
async function hasAnyAccess(user) {
  if (user.role === 'admin') return true;
  return Object.values(await resolveUserPermissions(user.id)).some(Boolean);
}

// Any of the given keys being granted satisfies the check (used for
// "requires X minimum" routes where X is the lowest of several tiers).
// Every active user holding one permission, worked out in a handful of
// queries instead of resolving each user in turn. Same rules as
// resolveUserPermissions: an owner holds every permission; otherwise an
// unexpired override wins over the roles (main role + held roles).
async function activeUserIdsWithPermission(permissionKey) {
  const users = await User.findAll({ where: { isActive: true }, attributes: ['id', 'roleId', 'ownerLevel'] });
  if (!users.length) return [];
  const ids = users.map((u) => u.id);
  const permission = await Permission.findOne({ where: { key: permissionKey }, attributes: ['id'] });
  const [grants, userRoles, overrides] = await Promise.all([
    permission ? RolePermission.findAll({ where: { permissionId: permission.id, granted: true }, attributes: ['roleId'] }) : [],
    UserRole.findAll({ where: { userId: { [Op.in]: ids } }, attributes: ['userId', 'roleId'] }),
    UserPermissionOverride.findAll({
      where: {
        userId: { [Op.in]: ids },
        permissionKey,
        [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
      },
      attributes: ['userId', 'granted'],
      order: [['id', 'ASC']],
    }),
  ]);
  const grantingRoles = new Set(grants.map((g) => g.roleId));
  const byRole = new Set(userRoles.filter((ur) => grantingRoles.has(ur.roleId)).map((ur) => ur.userId));
  const override = new Map(overrides.map((o) => [o.userId, !!o.granted])); // later rows win, as there
  return users.filter((u) => {
    if (u.ownerLevel) return !!permission;
    if (override.has(u.id)) return override.get(u.id);
    return byRole.has(u.id) || grantingRoles.has(u.roleId);
  }).map((u) => u.id);
}

async function hasAnyPermission(userId, permissionKeys) {
  const permissions = await resolveUserPermissions(userId);
  return permissionKeys.some((key) => !!permissions[key]);
}

async function getUserTicketScope(userId) {
  const permissions = await resolveUserPermissions(userId);
  if (permissions['tickets.view_all']) return 'all';
  if (permissions['tickets.view_department']) return 'department';
  return 'own';
}

async function getUserProjectScope(userId) {
  const permissions = await resolveUserPermissions(userId);
  if (permissions['projects.view_all']) return 'all';
  if (permissions['projects.view_department']) return 'department';
  return 'own';
}

// Scope for the Reports module specifically — reports.view_own/department/all
// are their own permission family (distinct from tickets.*/projects.*),
// since a report can span both domains at once.
async function getUserReportScope(userId) {
  const permissions = await resolveUserPermissions(userId);
  if (permissions['reports.view_all']) return 'all';
  if (permissions['reports.view_department']) return 'department';
  return 'own';
}

// Same resolution as resolveUserPermissions, but returns the *why* behind
// each key too — used to power the read-only "effective permissions" view
// on a user's detail page. Not cached (admin-only, low-traffic view).
async function explainUserPermissions(userId) {
  const [allPermissions, user, userRoles] = await Promise.all([
    Permission.findAll({ order: [['category', 'ASC'], ['id', 'ASC']] }),
    User.findByPk(userId, { attributes: ['id', 'roleId', 'ownerLevel'] }),
    UserRole.findAll({ where: { userId }, attributes: ['roleId'] }),
  ]);

  // An owner holds everything, whatever an override says (as resolveUserPermissions).
  if (user && user.ownerLevel) {
    return allPermissions.map((p) => ({
      key: p.key, category: p.category, label: p.label, description: p.description, granted: true, source: 'Owner',
    }));
  }
  const roleIds = new Set(userRoles.map((ur) => ur.roleId));
  if (user && user.roleId) roleIds.add(user.roleId);
  const roles = roleIds.size ? await Role.findAll({ where: { id: [...roleIds] } }) : [];
  const roleNameById = new Map(roles.map((r) => [r.id, r.name]));

  const permByIdKey = new Map(allPermissions.map((p) => [p.id, p.key]));
  const rolePermissions = roleIds.size
    ? await RolePermission.findAll({ where: { roleId: { [Op.in]: [...roleIds] }, granted: true } })
    : [];
  const grantingRoles = new Map(); // permissionKey -> [roleName, ...]
  rolePermissions.forEach((rp) => {
    const key = permByIdKey.get(rp.permissionId);
    const roleName = roleNameById.get(rp.roleId);
    if (!key || !roleName) return;
    if (!grantingRoles.has(key)) grantingRoles.set(key, []);
    grantingRoles.get(key).push(roleName);
  });

  const overrides = await UserPermissionOverride.findAll({
    where: {
      userId,
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
    },
  });
  const overrideByKey = new Map(overrides.map((o) => [o.permissionKey, o]));

  return allPermissions.map((p) => {
    const override = overrideByKey.get(p.key);
    if (override) {
      const until = override.expiresAt ? ` until ${new Date(override.expiresAt).toISOString()}` : ' permanently';
      return {
        key: p.key,
        category: p.category,
        label: p.label,
        description: p.description,
        granted: !!override.granted,
        source: `Override: ${override.granted ? 'granted' : 'denied'}${until}`,
      };
    }
    const roleNames = grantingRoles.get(p.key);
    if (roleNames && roleNames.length) {
      return {
        key: p.key,
        category: p.category,
        label: p.label,
        description: p.description,
        granted: true,
        source: `Role: ${roleNames.join(', ')}`,
      };
    }
    return {
      key: p.key, category: p.category, label: p.label, description: p.description, granted: false, source: null,
    };
  });
}

// ---- Company access (client companies, sub-project 2) ----
// A user reaches every company (allCompanies, the default) or a list: their
// own UserCompanyAccess rows plus the RoleCompanyAccess rows of every role
// they hold. System Administrators always reach everything.
const companyCache = new Map(); // userId -> { ids: null | number[], expiresAt }

// System Administrators (every owner is one) reach every company.
async function isUnfenceable(user) {
  if (user.role === 'admin') return true;
  const topRoles = await Role.findAll({
    where: { name: 'System Administrator', isSystemRole: true }, attributes: ['id'],
  });
  if (!topRoles.length) return false;
  const ids = topRoles.map((r) => r.id);
  if (ids.includes(user.roleId)) return true;
  return !!(await UserRole.findOne({ where: { userId: user.id, roleId: ids }, attributes: ['userId'] }));
}

async function getUserCompanyIds(user) {
  const cached = companyCache.get(user.id);
  if (cached && cached.expiresAt > Date.now()) return cached.ids;

  // Fail closed: a user object loaded without the column is re-read, and an
  // unknown user reaches nothing.
  let all = user.allCompanies;
  if (all === undefined) all = (await User.findByPk(user.id, { attributes: ['allCompanies'] }))?.allCompanies ?? false;

  let ids = null;
  if (!all && !(await isUnfenceable(user))) {
    const roleIds = new Set((await UserRole.findAll({ where: { userId: user.id }, attributes: ['roleId'] })).map((r) => r.roleId));
    if (user.roleId) roleIds.add(user.roleId);
    const [own, viaRoles] = await Promise.all([
      UserCompanyAccess.findAll({ where: { userId: user.id }, attributes: ['companyId'] }),
      roleIds.size ? RoleCompanyAccess.findAll({ where: { roleId: [...roleIds] }, attributes: ['companyId'] }) : [],
    ]);
    ids = [...new Set([...own, ...viaRoles].map((r) => r.companyId))];
  }
  companyCache.set(user.id, { ids, expiresAt: Date.now() + CACHE_TTL_MS });
  return ids;
}

async function canAccessCompany(user, companyId) {
  const ids = await getUserCompanyIds(user);
  return ids === null || ids.includes(Number(companyId));
}

async function companyScopeWhere(user, column = 'companyId') {
  const ids = await getUserCompanyIds(user);
  if (ids === null) return {};
  return { [column]: { [Op.in]: ids.length ? ids : [-1] } };
}

// Record-level access checks — the list endpoints (GET /tickets, GET
// /projects) already filter by scope via a `where` clause, but the
// single-record endpoints (GET /tickets/:id, GET /projects/:id and their
// sub-resources) previously only checked "does this user have ANY view
// permission" via requirePermission(), then fetched the record by raw id
// with no scope filter — meaning an 'own'-scoped user could read any
// ticket/project in the system just by knowing (or guessing) its id. These
// mirror the exact same scope semantics as the list `where` clauses above,
// applied to one already-fetched record instead of a query.
// A record with no department is in nobody's department.
async function inDepartments(user, permissionKey, ...departmentIds) {
  const mine = await departmentsFor(user, permissionKey);
  return departmentIds.some((id) => id != null && mine.includes(id));
}

async function canAccessTicket(user, ticket) {
  if (!(await canAccessCompany(user, ticket.companyId))) return false;
  const scope = await getUserTicketScope(user.id);
  if (scope === 'all') return true;
  if (scope === 'department') return ticket.assigneeId === user.id || inDepartments(user, 'tickets.view_department', ticket.departmentId);
  return ticket.assigneeId === user.id;
}

// A record id from a request body, or null unless it is a plain positive
// integer (a number, or a string of digits). parseInt is not enough: it reads
// "1e1" and 1.6 as 1, while MariaDB stores the raw value as 10 and 2, so a
// check on one record would link another.
function parseRecordId(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value)) return Number(value);
  return null;
}
const parseTicketId = parseRecordId;

// Loads a ticket the caller may see, or null. A missing ticket and one out of
// the caller's scope look identical, so a field that links to another ticket
// (relations, a project task's linkedTicketId) can't be used to read titles
// of tickets the caller can't open. Callers store the returned ticket's id,
// never the raw request value.
async function findAccessibleTicket(user, ticketId) {
  const id = parseTicketId(ticketId);
  if (!id) return null;
  const ticket = await Ticket.findByPk(id);
  if (!ticket || !(await canAccessTicket(user, ticket))) return null;
  return ticket;
}

// Same rule as findAccessibleTicket, for a ticket's projectId.
async function findAccessibleProject(user, projectId) {
  const id = parseRecordId(projectId);
  if (!id) return null;
  const project = await Project.findByPk(id);
  if (!project || !(await canAccessProject(user, project))) return null;
  return project;
}

// The one rule for "may this user see/act on this contact": people.view_all,
// or a contact in a department the user works with, or a contact with no department
// that the user created (the new-ticket form's quick-create makes those).
// Task 5 of the client-companies plan adds the company fence in front.
async function canAccessContact(user, contact) {
  if (!(await canAccessCompany(user, contact.companyId))) return false;
  if (await hasPermission(user.id, 'people.view_all')) return true;
  if (contact.departmentId != null) return (await contactDepartments(user)).includes(contact.departmentId);
  return contact.createdBy === user.id;
}

// Same rule as findAccessibleTicket, for a ticket's contactId — the ticket
// response carries the contact's email and phone.
async function findAccessibleContact(user, contactId) {
  const id = parseRecordId(contactId);
  if (!id) return null;
  const contact = await Contact.findByPk(id);
  if (!contact || !(await canAccessContact(user, contact))) return null;
  return contact;
}

async function canAccessProject(user, project) {
  if (!(await canAccessCompany(user, project.companyId))) return false;
  const scope = await getUserProjectScope(user.id);
  if (scope === 'all') return true;
  const isMember = !!(await ProjectMember.findOne({ where: { projectId: project.id, userId: user.id } }));
  if (scope === 'department') {
    return isMember || inDepartments(user, 'projects.view_department', project.ownerDepartmentId, project.forDepartmentId);
  }
  return isMember;
}


// The edit tier (Q26): writes to a record's own data check *.edit_* against
// that record, on top of being able to see it. The tiers mirror the view
// tiers.

async function canEditTicket(user, ticket) {
  if (!(await canAccessTicket(user, ticket))) return false;
  const p = await resolveUserPermissions(user.id);
  if (p['tickets.edit_all']) return true;
  if (p['tickets.edit_department'] && await inDepartments(user, 'tickets.edit_department', ticket.departmentId)) return true;
  return !!(p['tickets.edit_department'] || p['tickets.edit_own']) && ticket.assigneeId === user.id;
}

async function canEditProject(user, project) {
  if (!(await canAccessProject(user, project))) return false;
  const p = await resolveUserPermissions(user.id);
  if (p['projects.edit_all']) return true;
  if (p['projects.edit_department']
    && await inDepartments(user, 'projects.edit_department', project.ownerDepartmentId, project.forDepartmentId)) {
    return true;
  }
  // The lead and the members edit whatever their role (user decision
  // 2026-10-26): making someone a member is how edit access is granted.
  // A task helper's membership lets them view and log time, never edit.
  if (project.assignedToUserId === user.id) return true;
  return !!(await ProjectMember.findOne({ where: { projectId: project.id, userId: user.id, role: { [Op.ne]: 'helper' } } }));
}

// Authority over content someone else created on a ticket (editing or
// deleting another user's comment or attachment). This used to be an
// isStaff() test against the legacy User.role enum — but that enum is
// 'technician' for every non-admin account, so it authorized every logged-in
// user to moderate anyone's comments regardless of their real permissions.
// Moderation now requires genuine authority beyond your own items:
// tickets.edit_all anywhere, or tickets.edit_department within its
// departments. tickets.edit_own is deliberately not enough — it is the
// baseline permission for handling your own work.
// Since 2026-10-11 it also needs tickets.moderate, so a role can edit every
// ticket (the seeded System Technician) without moderating colleagues.
async function canModerateTicketContent(user, ticket) {
  const permissions = await resolveUserPermissions(user.id);
  if (!permissions['tickets.moderate']) return false;
  if (permissions['tickets.edit_all']) return true;
  if (permissions['tickets.edit_department']) {
    return inDepartments(user, 'tickets.edit_department', ticket.departmentId);
  }
  return false;
}

// Same reasoning for project content (files, task trees) created by others.
// Needs projects.moderate as well (see canModerateTicketContent).
async function canModerateProjectContent(user, project) {
  const permissions = await resolveUserPermissions(user.id);
  if (!permissions['projects.moderate']) return false;
  if (permissions['projects.edit_all']) return true;
  if (permissions['projects.edit_department']) {
    return inDepartments(user, 'projects.edit_department', project.ownerDepartmentId, project.forDepartmentId);
  }
  return false;
}

module.exports = {
  activeUserIdsWithPermission,
  noteOwnerLevel,
  getUserCompanyIds,
  canAccessCompany,
  companyScopeWhere,
  isUnfenceable,
  resolveUserPermissions,
  departmentsFor,
  contactDepartments,
  hasPermission,
  hasAnyAccess,
  hasAnyPermission,
  getUserTicketScope,
  getUserProjectScope,
  getUserReportScope,
  canAccessTicket,
  canEditTicket,
  canEditProject,
  findAccessibleTicket,
  parseTicketId,
  parseRecordId,
  findAccessibleProject,
  findAccessibleContact,
  canAccessContact,
  canAccessProject,
  canModerateTicketContent,
  canModerateProjectContent,
  invalidateUserPermissions,
  invalidateAllPermissions,
  explainUserPermissions,
};
