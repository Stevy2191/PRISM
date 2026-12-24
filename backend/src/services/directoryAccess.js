// Who can sign in with Active Directory: the people and groups an Owner put
// on the list (Settings › Directory), checked at every directory sign-in.
//
//  - a person on the list has their account, role and department at once
//  - a member of a group on the list waits for an administrator's approval
//    the first time (Settings › Users)
//  - nobody else gets in
//
// Until the list is first used, directory accounts PRISM already has keep
// working and no new ones are made. After that an empty list means nobody.
const {
  User, Role, UserRole, Department, UserCompanyAccess, SsoIdentity, SystemSettings, DirectoryAllowed, DirectoryRequest, Notification, sequelize,
} = require('../models');
const { ApiError } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const ldap = require('../config/ldap');
const { activeUserIdsWithPermission, getUserCompanyIds } = require('./permissionService');
const { assertCanHandOutRole, assertCanSetLegacyRole } = require('./roleGrant');
const { isTopRole } = require('./ownership');
const { settleAccountRoles } = require('./accountRoles');
const { destroyOtherSessionsForUser } = require('./sessions');
const { endOtherAccess } = require('./otherAccess');
const { rethrowIfUsernameTaken } = require('../utils/username');
const { resolveSmtpConfig, isSmtpConfigured, sendMail } = require('./emailSender');
const { render } = require('./email/templates');
const { surveyBaseUrl } = require('./csatService');

const IN_USE = 'ldap.listInUse';
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const primaryRole = [{ model: Role, as: 'primaryRole' }];
const unreachable = () => new ApiError(502, 'Unable to reach the directory server', 'LDAP_ERROR');

const noAccess = () => new ApiError(
  403,
  'Your password is right, but this account isn\'t set up for PRISM. Ask your IT team if you need it.',
  'DIRECTORY_NO_ACCESS'
);

// { inUse, entries }
async function readList(transaction) {
  const [entries, setting] = await Promise.all([
    DirectoryAllowed.findAll({ order: [['name', 'ASC'], ['id', 'ASC']], transaction }),
    SystemSettings.findOne({ where: { key: IN_USE }, transaction }),
  ]);
  return { entries, inUse: setting?.value === 'true' };
}

async function inAllowedGroup(entries, account) {
  const groups = entries.filter((e) => e.kind === 'group').map((e) => e.guid);
  if (!groups.length) return false;
  try {
    return await ldap.isMemberOfAny(account.dn, groups);
  } catch (err) {
    console.error('[directory] could not check group membership:', err.message);
    throw unreachable();
  }
}

const personEntry = (entries, account) => (account?.guid ? entries.find((e) => e.kind === 'person' && e.guid === account.guid) : null);

// Whether an account PRISM already has may still come in.
async function mayComeIn(user, { entries, inUse }) {
  if (!inUse) return true;
  let account;
  try {
    account = await ldap.findAccount(user.username);
  } catch (err) {
    console.error('[directory] could not look up an account:', err.message);
    throw unreachable();
  }
  if (!account) return false;
  const person = personEntry(entries, account);
  if (person) return person.userId === user.id;
  return inAllowedGroup(entries, account);
}

// For a passkey sign-in, which never gives PRISM a directory password.
async function assertMayComeIn(user) {
  if (!(await mayComeIn(user, await readList()))) throw noAccess();
}

// ---- Signing in ----

const emailOf = (profile) => (EMAIL.test(profile.email || '') ? profile.email : null);

async function refreshProfile(user, profile) {
  const changes = {
    displayName: profile.displayName || user.displayName,
    email: emailOf(profile) || user.email,
  };
  // Someone on the list who was renamed in the directory.
  if (profile.username.toLowerCase() !== user.username.toLowerCase()
    && !(await User.findOne({ where: { username: profile.username }, attributes: ['id'] }))) changes.username = profile.username;
  await user.update(changes);
  return user;
}

async function tellAdministrators(request) {
  const [makers, givers] = await Promise.all([activeUserIdsWithPermission('people.create_users'), activeUserIdsWithPermission('people.manage_roles')]);
  await Notification.bulkCreate(makers.filter((id) => givers.includes(id)).map((userId) => ({
    userId, type: 'account_waiting', message: `${request.displayName} is waiting for a PRISM account`,
  })));
}

async function waiting(request) {
  const mailed = !!request.email && isSmtpConfigured(await resolveSmtpConfig());
  return new ApiError(
    403,
    `Your administrators know you're here. ${mailed ? 'You\'ll get an email when you can sign in.' : 'Ask them when you can sign in.'}`,
    'DIRECTORY_WAITING'
  );
}

// A group member's first sign-in. Always throws: they wait, or were declined.
async function ask(req, profile) {
  const [request, isNew] = await DirectoryRequest.findOrCreate({
    where: { guid: profile.guid },
    defaults: { username: profile.username, displayName: profile.displayName, email: emailOf(profile) },
  });
  if (request.declinedAt) throw noAccess();
  if (isNew) {
    await writeAudit(req, 'directory.ask', 'DirectoryRequest', request.id, { username: request.username });
    await tellAdministrators(request).catch((err) => console.error('[directory] could not notify administrators:', err.message));
  } else {
    await request.update({ username: profile.username, displayName: profile.displayName, email: emailOf(profile) });
  }
  throw await waiting(request);
}

// The account of someone whose directory password was right, or throws.
// profile: what config/ldap's authenticate answers.
async function admit(req, profile) {
  const { entries, inUse } = await readList();
  const known = await User.findOne({ where: { username: profile.username }, include: primaryRole });
  // Local accounts are never overwritten by the directory.
  if (known?.isLocalAccount) {
    throw new ApiError(409, 'A local account already exists with this username', 'LOCAL_ACCOUNT_CONFLICT');
  }
  if (!inUse) {
    if (!known) throw noAccess();
    return refreshProfile(known, profile);
  }
  const person = personEntry(entries, profile);
  if (person) return refreshProfile(await User.findByPk(person.userId, { include: primaryRole }), profile);
  if (!profile.guid || !(await inAllowedGroup(entries, profile))) throw noAccess();
  return known ? refreshProfile(known, profile) : ask(req, profile);
}

// ---- New accounts ----

// The role and department chosen for someone, checked against what `actor`
// may hand out.
async function checkChoice(actor, { roleId, departmentId }) {
  const role = roleId ? await Role.findByPk(roleId) : null;
  if (!role) throw new ApiError(400, 'Choose a role', 'VALIDATION_ERROR');
  await assertCanHandOutRole(actor, role);
  const legacyRole = isTopRole(role) ? 'admin' : 'technician';
  if (legacyRole === 'admin') await assertCanSetLegacyRole(actor, legacyRole);
  const department = departmentId ? await Department.findByPk(departmentId) : null;
  if (departmentId && !department) throw new ApiError(400, 'Department does not exist', 'VALIDATION_ERROR');
  if (role.scope === 'department' && !department) {
    throw new ApiError(400, `Choose a department: the ${role.name} role applies within one`, 'VALIDATION_ERROR');
  }
  return { role, legacyRole, departmentId: department?.id ?? null };
}

async function makeAccount(actor, person, choice, transaction) {
  // Nobody makes an account that reaches more companies than they do.
  const companyIds = await getUserCompanyIds(actor);
  const user = await User.create({
    username: person.username,
    displayName: person.displayName,
    email: emailOf(person),
    role: choice.legacyRole,
    departmentId: choice.departmentId,
    isLocalAccount: false,
    allCompanies: companyIds === null,
  }, { transaction }).catch(rethrowIfUsernameTaken);
  if (companyIds?.length) {
    await UserCompanyAccess.bulkCreate(companyIds.map((companyId) => ({ userId: user.id, companyId })), { transaction });
  }
  await UserRole.create({
    userId: user.id,
    roleId: choice.role.id,
    departmentId: choice.role.scope === 'department' ? choice.departmentId : null,
    assignedAt: new Date(),
    assignedBy: actor.id,
  }, { transaction });
  await user.update({ roleId: choice.role.id }, { transaction });
  await settleAccountRoles(user, { transaction });
  return user;
}

const auditNew = (req, user) => writeAudit(req, 'user.create_directory', 'User', user.id, { username: user.username, roleId: user.roleId });

// ---- The list ----

// Directory accounts that aren't on the list themselves. Single sign-on
// accounts come in another way.
async function unlisted(entries) {
  const listed = new Set(entries.map((e) => e.userId));
  const [users, sso] = await Promise.all([
    User.findAll({ where: { isLocalAccount: false, isActive: true }, order: [['displayName', 'ASC']] }),
    SsoIdentity.findAll({ attributes: ['userId'] }),
  ]);
  const provider = new Set(sso.map((s) => s.userId));
  return users.filter((u) => !listed.has(u.id) && !provider.has(u.id));
}

// Ends the access of everyone the changed list leaves out. When the directory
// can't say whether someone is still in a group, theirs ends too.
async function endAccessOfOthers(req) {
  const list = await readList();
  for (const user of await unlisted(list.entries)) {
    // eslint-disable-next-line no-await-in-loop
    if (await mayComeIn(user, list).catch(() => false)) continue; // eslint-disable-line no-continue
    // eslint-disable-next-line no-await-in-loop
    await destroyOtherSessionsForUser(user.id);
    // eslint-disable-next-line no-await-in-loop
    await endOtherAccess(req, user.id);
  }
}

// Refuses a change that would lock out the person making it.
async function assertStaysIn(actor, list) {
  if (!(await unlisted(list.entries)).some((u) => u.id === actor.id)) return;
  if (!(await mayComeIn(actor, list))) {
    throw new ApiError(400, 'This would lock you out. Keep yourself, or a group you are in, on the list.', 'WOULD_LOCK_YOU_OUT');
  }
}

async function view() {
  const { entries, inUse } = await readList();
  const users = await User.findAll({ where: { id: entries.map((e) => e.userId).filter(Boolean) }, include: primaryRole });
  const byId = new Map(users.map((u) => [u.id, u]));
  return {
    inUse,
    entries: entries.map((e) => {
      const user = byId.get(e.userId);
      return {
        id: e.id, kind: e.kind, name: user?.displayName || e.name, username: user?.username ?? null, role: user?.primaryRole?.name ?? null,
      };
    }),
    // Who would need to be on the list once it is used.
    existing: inUse ? [] : (await unlisted(entries)).map((u) => u.displayName),
  };
}

// How many people each group on the list has, by entry id.
async function groupSizes() {
  const { entries } = await readList();
  const groups = entries.filter((e) => e.kind === 'group');
  if (!groups.length) return {};
  const sizes = await ldap.countMembers(groups.map((g) => g.guid));
  return Object.fromEntries(groups.map((g) => [g.id, sizes[g.guid] ?? null]));
}

async function search(text) {
  const found = await ldap.searchPeopleAndGroups(text);
  const names = found.filter((f) => f.kind === 'person').map((f) => f.username);
  const [{ entries }, users] = await Promise.all([
    readList(), names.length ? User.findAll({ where: { username: names }, attributes: ['username', 'isLocalAccount'] }) : [],
  ]);
  const listed = new Set(entries.map((e) => e.guid));
  const accounts = new Map(users.map((u) => [u.username.toLowerCase(), u.isLocalAccount ? 'local' : 'directory']));
  return found.map(({ dn, ...f }) => ({ // eslint-disable-line no-unused-vars
    ...f, listed: listed.has(f.guid), account: f.kind === 'person' ? accounts.get(f.username.toLowerCase()) ?? null : null,
  }));
}

// items: [{ guid, roleId?, departmentId? }]; the role and department are for
// people who have no account yet.
async function add(req, items) {
  const valid = Array.isArray(items) && items.length > 0 && items.length <= 50
    && items.every((i) => i && typeof i.guid === 'string' && /^[0-9a-f]{32}$/.test(i.guid));
  if (!valid || new Set(items.map((i) => i.guid)).size !== items.length) {
    throw new ApiError(400, 'Choose who to add', 'VALIDATION_ERROR');
  }
  // Names and kinds come from the directory, not from the request.
  const found = new Map((await ldap.findByGuids(items.map((i) => i.guid)).catch(() => { throw unreachable(); })).map((f) => [f.guid, f]));
  const plans = [];
  for (const item of items) {
    const target = found.get(item.guid);
    if (!target) throw new ApiError(400, 'Someone you chose is no longer in Active Directory. Search again.', 'VALIDATION_ERROR');
    const plan = { target };
    if (target.kind === 'person') {
      // eslint-disable-next-line no-await-in-loop
      plan.user = await User.findOne({ where: { username: target.username } });
      if (plan.user?.isLocalAccount) {
        throw new ApiError(409, `${target.name} already has a local account with the username ${target.username}`, 'LOCAL_ACCOUNT_CONFLICT');
      }
      if (!plan.user) plan.choice = await checkChoice(req.user, item); // eslint-disable-line no-await-in-loop
    }
    plans.push(plan);
  }

  const made = [];
  await sequelize.transaction(async (transaction) => {
    for (const { target, user, choice } of plans) {
      let account = user || null;
      if (choice) {
        account = await makeAccount(req.user, { ...target, displayName: target.name }, choice, transaction); // eslint-disable-line no-await-in-loop
        made.push(account);
      }
      // eslint-disable-next-line no-await-in-loop
      await DirectoryAllowed.create({
        kind: target.kind, guid: target.guid, name: target.name, userId: account?.id ?? null,
      }, { transaction }).catch((err) => {
        if (err.name !== 'SequelizeUniqueConstraintError') throw err;
        throw new ApiError(409, `${target.name} is already on the list`, 'ALREADY_LISTED');
      });
      await DirectoryRequest.destroy({ where: { guid: target.guid }, transaction }); // eslint-disable-line no-await-in-loop
    }
    await SystemSettings.upsert({ key: IN_USE, value: 'true', updatedById: req.user.id }, { transaction });
    await assertStaysIn(req.user, await readList(transaction));
  });
  for (const user of made) await auditNew(req, user); // eslint-disable-line no-await-in-loop
  await writeAudit(req, 'directory.allow', 'DirectoryAllowed', null, { added: plans.map((p) => `${p.target.kind}: ${p.target.name}`) });
  await endAccessOfOthers(req);
}

async function remove(req, id) {
  const entry = await DirectoryAllowed.findByPk(id);
  if (!entry) throw new ApiError(404, 'Not on the list', 'NOT_FOUND');
  await sequelize.transaction(async (transaction) => {
    await entry.destroy({ transaction });
    await assertStaysIn(req.user, await readList(transaction));
  });
  await writeAudit(req, 'directory.disallow', 'DirectoryAllowed', id, { removed: `${entry.kind}: ${entry.name}` });
  await endAccessOfOthers(req);
}

// ---- Waiting for approval ----

const listWaiting = () => DirectoryRequest.findAll({
  where: { declinedAt: null }, attributes: ['id', 'username', 'displayName', 'email', 'createdAt'], order: [['createdAt', 'ASC'], ['id', 'ASC']],
});

async function lockWaiting(id, transaction) {
  const request = await DirectoryRequest.findOne({ where: { id, declinedAt: null }, lock: transaction.LOCK.UPDATE, transaction });
  if (!request) throw new ApiError(404, 'Someone already answered this', 'NOT_FOUND');
  return request;
}

async function sendReady(user) {
  if (!user.email || !isSmtpConfigured(await resolveSmtpConfig())) return false;
  const out = await render('staff_account_ready', { user: { name: user.displayName }, prism: { url: `${surveyBaseUrl()}/login` } });
  await sendMail({
    to: [user.email], subject: out.subject, html: out.html, text: out.text, attachments: out.attachments,
  });
  return true;
}

// → { user, emailed }
async function approve(req, id, body) {
  const choice = await checkChoice(req.user, body);
  const user = await sequelize.transaction(async (transaction) => {
    const request = await lockWaiting(id, transaction);
    const account = await makeAccount(req.user, request, choice, transaction);
    await request.destroy({ transaction });
    return account;
  });
  await auditNew(req, user);
  const emailed = await sendReady(user).catch((err) => {
    console.error('[directory] the approval email was not sent:', err.message);
    return false;
  });
  return { user, emailed };
}

async function decline(req, id) {
  const request = await sequelize.transaction(async (transaction) => {
    const row = await lockWaiting(id, transaction);
    return row.update({ declinedAt: new Date() }, { transaction });
  });
  await writeAudit(req, 'directory.decline', 'DirectoryRequest', id, { username: request.username });
}

module.exports = {
  admit, assertMayComeIn, view, groupSizes, search, add, remove, listWaiting, approve, decline,
};
