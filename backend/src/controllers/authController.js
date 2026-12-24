const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { User, TeamMember, Role, sequelize } = require('../models');
const { authenticate: ldapAuthenticate, isAccountActive, isConfigured: isLdapConfigured } = require('../config/ldap');
const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const { secureCookieBlocked, SESSION_COOKIE_BLOCKED_MESSAGE } = require('../middleware/sessionCookie');
const { resolveUserPermissions, hasPermission, contactDepartments } = require('../services/permissionService');
const { checkPassword } = require('../utils/passwordCheck');
const { validatePassword, describeProblems } = require('../utils/passwordPolicy');
const { getAllSettings } = require('./settingsController');

const { isOwner } = require('../services/ownership');
const { destroyOtherSessionsForUser, signIn, startPending } = require('../services/sessions');
const { countOtherAccess, endOtherAccess } = require('../services/otherAccess');
const secondStep = require('../services/secondStep');
const passkeys = require('../services/secondStep/passkeys');
const { isLocked, recordFailedLogin, clearFailedLogins } = require('../services/loginLockout');

const primaryRoleInclude = [{ model: Role, as: 'primaryRole' }];

// Whether the user may log time for other people: time.manage_others, or
// leading a team (services/time decides per person; this only shows the field).
async function serializeUserWithFlags(user) {
  const canLogTimeForOthers = (await hasPermission(user.id, 'time.manage_others'))
    || !!(await TeamMember.findOne({ where: { userId: user.id, isLead: true } }));
  // isOwner: the screens show the Owner-only settings and controls (the server decides).
  return { ...user.toJSON(), canLogTimeForOthers, isOwner: await isOwner(user) };
}


// When an administrator requires SSO, password and directory logins are
// refused — except for accounts explicitly designated break-glass. Without
// that exemption a misconfigured or unreachable identity provider would lock
// an organisation out of its own helpdesk with no way back in.
async function assertPasswordLoginAllowed(user) {
  const settings = await getAllSettings();
  if (settings['sso.enforced'] !== 'true') return;
  if (user && user.isBreakGlass && user.isLocalAccount) return;
  throw new ApiError(
    403,
    'This organisation requires single sign-on. Use one of the sign-on options on the login page.',
    'SSO_REQUIRED'
  );
}

// POST /auth/login
// Body: { username, password }
// Auth method is auto-detected: local accounts take priority; if no local
// account matches and LDAP is configured, AD authentication is attempted.
const login = asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    throw new ApiError(400, 'Username and password are required', 'MISSING_CREDENTIALS');
  }

  const { user, method } = await loginUnified(req, username, password);
  // Checked after the password, so it tells nothing to someone guessing.
  if (secureCookieBlocked(req)) throw new ApiError(500, SESSION_COOKIE_BLOCKED_MESSAGE, 'SESSION_COOKIE_BLOCKED');

  await user.update(clearFailedLogins);
  await startPending(req, user, method);
  const methods = await secondStep.methods(user.id);
  res.json({ secondStep: methods.authenticator || methods.passkey ? 'code' : 'setup', methods });
});

// The account whose password was just given, waiting for its second step.
const PENDING_MINUTES = 10;
async function pendingUser(req) {
  const pending = req.session?.pending;
  const fresh = pending && Date.now() - pending.at < PENDING_MINUTES * 60 * 1000;
  const user = fresh ? await User.findByPk(pending.userId, { include: primaryRoleInclude }) : null;
  if (!user || !user.isActive) throw new ApiError(401, 'This sign-in has ended. Start again.', 'SIGN_IN_ENDED');
  return user;
}

async function finishSignIn(req, user, how) {
  const method = req.session.pending?.method || 'passkey';
  await signIn(req, user, how);
  await user.update({ lastLogin: new Date() });
  await writeAudit(req, 'auth.login', 'User', user.id, { method, secondStep: how });
  return { user: await serializeUserWithFlags(user), mustChangePassword: user.mustChangePassword };
}

// POST /auth/login/second-step
// Body: { code } or { recoveryCode }
const loginSecondStep = asyncHandler(async (req, res) => {
  const user = await pendingUser(req);
  if (!(await secondStep.hasSecondStep(user.id))) {
    throw new ApiError(409, 'Set up your second step first', 'SECOND_STEP_SETUP');
  }
  const how = await secondStep.verify(req, user.id, req.body);
  res.json(await finishSignIn(req, user, how));
});

// First sign-in: setting up the second step. Refused once one exists, or a
// password alone would be enough to replace it.
async function pendingUserWithoutSecondStep(req) {
  const user = await pendingUser(req);
  if (await secondStep.hasSecondStep(user.id)) {
    throw new ApiError(409, 'This account already has a second step', 'SECOND_STEP_EXISTS');
  }
  return user;
}

const appName = async () => (await getAllSettings())['branding.appName'];

// POST /auth/login/authenticator
const loginStartAuthenticator = asyncHandler(async (req, res) => {
  const user = await pendingUserWithoutSecondStep(req);
  res.json(secondStep.startAuthenticator(req, user, await appName()));
});

// POST /auth/login/authenticator/confirm
// Body: { code }
const loginConfirmAuthenticator = asyncHandler(async (req, res) => {
  const user = await pendingUserWithoutSecondStep(req);
  const recoveryCodes = await secondStep.confirmAuthenticator(req, user, req.body?.code);
  res.json({ ...(await finishSignIn(req, user, 'authenticator')), recoveryCodes });
});

// GET /auth/login/options — PUBLIC. The address passkeys work at, or null.
const loginOptions = asyncHandler(async (req, res) => {
  res.json({ passkeyOrigin: passkeys.site()?.origin || null });
});

// POST /auth/login/passkey/options
// After a password: that person's passkeys. Before one: any.
const loginPasskeyOptions = asyncHandler(async (req, res) => {
  const user = req.body?.secondStep ? await pendingUser(req) : null;
  res.json(await passkeys.authenticationOptions(req, 'sign-in', user));
});

// A passkey skips the password, so what the password would have checked is
// checked here: single sign-on only, and whether the directory still knows them.
async function assertPasskeyLoginAllowed(user) {
  if (!user || !user.isActive) throw new ApiError(401, 'This account has been deactivated', 'ACCOUNT_DEACTIVATED');
  await assertPasswordLoginAllowed(user);
  if (user.isLocalAccount) return;
  let active = false;
  try {
    active = (await isLdapConfigured()) && (await isAccountActive(user.username));
  } catch {
    throw new ApiError(502, 'Unable to reach the directory server', 'LDAP_ERROR');
  }
  if (!active) throw new ApiError(401, 'This account can\'t sign in here. Ask your administrator.', 'ACCOUNT_DEACTIVATED');
}

// POST /auth/login/passkey
// Body: { response, secondStep? }
const loginPasskey = asyncHandler(async (req, res) => {
  const pending = req.body?.secondStep ? await pendingUser(req) : null;
  const userId = await passkeys.verifyAuthentication(req, 'sign-in', req.body?.response, pending?.id);
  const user = pending || await User.findByPk(userId, { include: primaryRoleInclude });
  if (!pending) {
    await assertPasskeyLoginAllowed(user);
    if (secureCookieBlocked(req)) throw new ApiError(500, SESSION_COOKIE_BLOCKED_MESSAGE, 'SESSION_COOKIE_BLOCKED');
    delete req.session.pending;
  }
  res.json(await finishSignIn(req, user, 'passkey'));
});

// First sign-in with a passkey instead of an authenticator app.
const loginNewPasskeyOptions = asyncHandler(async (req, res) => {
  const user = await pendingUserWithoutSecondStep(req);
  res.json(await passkeys.registrationOptions(req, user, await appName()));
});
const loginNewPasskey = asyncHandler(async (req, res) => {
  const user = await pendingUserWithoutSecondStep(req);
  const recoveryCodes = await secondStep.addPasskey(req, user, req.body);
  res.json({ ...(await finishSignIn(req, user, 'passkey')), recoveryCodes });
});

// The signed-in person's own second step. Changing it needs a code entered in
// the last few minutes, so an unattended browser can't be used to replace it.
const CONFIRM_MINUTES = 5;

const mySecondStep = asyncHandler(async (req, res) => {
  res.json({ ...(await secondStep.status(req.user.id)), byProvider: req.session.secondStep === 'provider' });
});

// POST /auth/second-step/confirm
// Body: { code }, { recoveryCode } or { passkey }
const confirmSecondStep = asyncHandler(async (req, res) => {
  if (req.body?.passkey) await passkeys.verifyAuthentication(req, 'confirm', req.body.passkey, req.user.id);
  else await secondStep.verify(req, req.user.id, req.body);
  req.session.confirmedAt = Date.now();
  res.json({ ok: true });
});

const confirmPasskeyOptions = asyncHandler(async (req, res) => {
  res.json(await passkeys.authenticationOptions(req, 'confirm', req.user));
});

// Middleware for the routes that change it.
function requireConfirmed(req, res, next) {
  if (req.session.secondStep === 'provider') {
    return next(new ApiError(400, 'Your sign-on provider handles your second step', 'SECOND_STEP_BY_PROVIDER'));
  }
  if (!(Date.now() - req.session.confirmedAt < CONFIRM_MINUTES * 60 * 1000)) {
    return next(new ApiError(403, 'Enter a code to continue', 'CONFIRM_SECOND_STEP'));
  }
  return next();
}

const startAuthenticator = asyncHandler(async (req, res) => {
  res.json(secondStep.startAuthenticator(req, req.user, await appName()));
});

const confirmAuthenticator = asyncHandler(async (req, res) => {
  const recoveryCodes = await secondStep.confirmAuthenticator(req, req.user, req.body?.code);
  await destroyOtherSessionsForUser(req.user.id, req.sessionID);
  res.json({ recoveryCodes });
});

const removeAuthenticator = asyncHandler(async (req, res) => {
  await secondStep.removeAuthenticator(req, req.user);
  await destroyOtherSessionsForUser(req.user.id, req.sessionID);
  res.json({ ok: true });
});

const newPasskeyOptions = asyncHandler(async (req, res) => {
  res.json(await passkeys.registrationOptions(req, req.user, await appName()));
});

// Body: { response, name }
const addPasskey = asyncHandler(async (req, res) => {
  res.status(201).json({ recoveryCodes: await secondStep.addPasskey(req, req.user, req.body) });
});

const removePasskey = asyncHandler(async (req, res) => {
  await secondStep.removePasskey(req, req.user, req.params.id);
  await destroyOtherSessionsForUser(req.user.id, req.sessionID);
  res.json({ ok: true });
});

const renewRecoveryCodes = asyncHandler(async (req, res) => {
  res.json({ recoveryCodes: await secondStep.renewRecoveryCodes(req, req.user) });
});

// Try local first (by username or email), then fall back to AD if configured.
// Always returns the same generic error so we don't reveal which methods exist.
async function loginUnified(req, identifier, password) {
  // 1. Local account — by username, else by email. A username match comes
  // first: an email that equals someone's username (saved before addresses
  // were checked) must not shadow their account. An email reaches an account
  // only when no other local account shares it (older data may): which one
  // was meant is unknown, so those sign in by username.
  let localUser = await User.findOne({ where: { isLocalAccount: true, username: identifier }, include: primaryRoleInclude });
  if (!localUser) {
    const byEmail = await User.findAll({ where: { isLocalAccount: true, email: identifier }, include: primaryRoleInclude, limit: 2 });
    if (byEmail.length === 1) [localUser] = byEmail;
  }

  if (localUser) {
    const ok = await checkPassword(password, localUser.passwordHash);
    const locked = isLocked(localUser);
    if (!ok && !locked) await recordFailedLogin(req, localUser);
    if (!ok || locked) {
      throw new ApiError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
    }
    if (!localUser.isActive) {
      throw new ApiError(401, 'This account has been deactivated', 'ACCOUNT_DEACTIVATED');
    }
    // Checked only after the password verifies, so the error cannot be used
    // to enumerate which accounts hold the break-glass exemption.
    await assertPasswordLoginAllowed(localUser);
    return { user: localUser, method: 'local' };
  }

  // 2. No local account — try AD if it is configured. The same password work
  // runs beside it, so an answer takes as long as for a local account.
  const [result] = await Promise.allSettled([directoryLogin(req, identifier, password), checkPassword(password, null)]);
  if (result.status === 'rejected') throw result.reason;
  return result.value;
}

async function directoryLogin(req, identifier, password) {
  if (!(await isLdapConfigured())) {
    throw new ApiError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
  }

  // A locked account isn't tried against the directory, so guesses here can't
  // lock the person out of Windows too. Someone who has never signed in to
  // PRISM has no row to count on: the per-address limit and the directory's
  // own lockout cover them.
  const known = await User.findOne({ where: { username: identifier, isLocalAccount: false } });
  if (known && isLocked(known)) {
    throw new ApiError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
  }
  let user;
  try {
    user = await loginAd(identifier, password);
  } catch (err) {
    if (known && err.code === 'INVALID_CREDENTIALS') await recordFailedLogin(req, known);
    throw err;
  }
  if (!user.isActive) {
    throw new ApiError(401, 'This account has been deactivated', 'ACCOUNT_DEACTIVATED');
  }
  // A directory account can never be break-glass (it depends on the same
  // infrastructure SSO does), so enforcement always applies here.
  await assertPasswordLoginAllowed(user);
  return { user, method: 'ldap' };
}

// Active Directory login via LDAP. Creates/updates the (non-local) user record.
async function loginAd(username, password) {
  let profile;
  try {
    profile = await ldapAuthenticate(username, password);
  } catch (err) {
    if (err.code === 'INVALID_CREDENTIALS') {
      throw new ApiError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
    }
    throw new ApiError(502, 'Unable to reach the directory server', 'LDAP_ERROR');
  }

  return sequelize.transaction(async (t) => {
    const existing = await User.findOne({
      where: { username: profile.username },
      include: primaryRoleInclude,
      transaction: t,
    });

    if (existing) {
      // Local accounts are never overwritten by directory sync.
      if (existing.isLocalAccount) {
        throw new ApiError(
          409,
          'A local account already exists with this username',
          'LOCAL_ACCOUNT_CONFLICT'
        );
      }
      existing.displayName = profile.displayName || existing.displayName;
      existing.email = profile.email || existing.email;
      await existing.save({ transaction: t });
      return existing;
    }

    // Every PRISM user is staff — customers/end-users are Contacts, who
    // don't have (or need) a directory login. New AD users default to the
    // baseline technician role.
    return User.create(
      {
        username: profile.username,
        displayName: profile.displayName,
        email: profile.email,
        role: 'technician',
        isLocalAccount: false,
        passwordHash: null,
        mustChangePassword: false,
      },
      { transaction: t }
    );
  });
}

// POST /auth/logout
const logout = asyncHandler(async (req, res) => {
  const userId = req.session?.userId;
  await new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
  res.clearCookie('prism.sid', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
  });
  res.json({ ok: true, userId });
});

// GET /auth/me
const me = asyncHandler(async (req, res) => {
  res.json({ user: await serializeUserWithFlags(req.user), mustChangePassword: req.user.mustChangePassword });
});

// GET /auth/me/other-access — how many API keys and Claude connections the
// person has, for the choice when they change their password.
const otherAccess = asyncHandler(async (req, res) => {
  res.json(await countOtherAccess(req.user.id));
});

// POST /auth/change-password
// Body: { currentPassword?, newPassword, endOtherAccess? }
// endOtherAccess: also end their API keys and Claude connections.
// Local accounts only. When mustChangePassword is set (forced first-login change),
// the current password is not required since the session is already authenticated.
const changePassword = asyncHandler(async (req, res) => {
  const user = req.user;
  if (!user.isLocalAccount) {
    throw new ApiError(
      400,
      'Password changes apply to local accounts only; AD passwords are managed in Active Directory',
      'NOT_LOCAL_ACCOUNT'
    );
  }

  const { currentPassword, newPassword } = req.body || {};
  const policy = validatePassword(newPassword, {
    username: user.username,
    displayName: user.displayName,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
  });
  if (!policy.ok) {
    throw new ApiError(400, describeProblems(policy.problems), 'WEAK_PASSWORD');
  }

  // A new password identical to the current one defeats the point of
  // changing it — particularly on the forced first-login change.
  if (user.passwordHash && (await bcrypt.compare(newPassword, user.passwordHash))) {
    throw new ApiError(400, 'New password must be different from your current password', 'WEAK_PASSWORD');
  }

  // Verify the current password unless this is a forced first-login change.
  if (!user.mustChangePassword) {
    const ok = currentPassword && (await bcrypt.compare(currentPassword, user.passwordHash || ''));
    if (!ok) {
      throw new ApiError(400, 'Current password is incorrect', 'INVALID_CREDENTIALS');
    }
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.mustChangePassword = false;
  await user.save();
  await writeAudit(req, 'auth.change_password', 'User', user.id, null);

  // Re-issue this session and drop every other one belonging to the account,
  // so a stolen pre-change session cannot outlive the password it was
  // obtained with.
  await destroyOtherSessionsForUser(user.id, req.sessionID);
  if (req.body.endOtherAccess === true) await endOtherAccess(req, user.id);
  await signIn(req, user, req.session.secondStep, req.session.confirmedAt);

  res.json({ ok: true, user: await serializeUserWithFlags(user) });
});

// GET /auth/me/permissions — the logged-in user's fully resolved permission
// map, e.g. { "tickets.view_all": true, "projects.create": false, ... }.
// Consumed by the frontend to show/hide UI (buttons, menu items, tabs).
const myPermissions = asyncHandler(async (req, res) => {
  const permissions = await resolveUserPermissions(req.user.id);
  // Whose contacts they work with when they can't see everyone's.
  res.json({ permissions, contactDepartmentIds: await contactDepartments(req.user) });
});

module.exports = {
  login, loginSecondStep, loginStartAuthenticator, loginConfirmAuthenticator, logout, me, otherAccess, changePassword, myPermissions,
  loginOptions, loginPasskeyOptions, loginPasskey, loginNewPasskeyOptions, loginNewPasskey,
  confirmPasskeyOptions, removeAuthenticator, newPasskeyOptions, addPasskey, removePasskey,
  mySecondStep, confirmSecondStep, requireConfirmed, startAuthenticator, confirmAuthenticator, renewRecoveryCodes,
};
