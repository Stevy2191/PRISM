// Client-portal sign-in: email + password, the invite link (set your first
// password), forgot / reset password, sign-out and "who am I".
//
// Each company has its own portal (CS): all of this happens at one company's
// address (req.portalCompany, routes/portal), and only that company's
// contacts get anywhere. A contact of another company is answered exactly as
// an unknown email is.
const bcrypt = require('bcryptjs');
const { Contact, Company } = require('../../models');
const { ApiError, asyncHandler } = require('../../middleware/error');
const { writeAudit } = require('../../middleware/audit');
const { checkPassword } = require('../../utils/passwordCheck');
const { isLocked, recordFailedLogin, clearFailedLogins } = require('../../services/loginLockout');
const { validatePassword, describeProblems } = require('../../utils/passwordPolicy');
const { getAllSettings, getPortalMicrosoftApp } = require('../settingsController');
const {
  mayUsePortal, destroySession, accessEnded, loadPortalContact,
} = require('../../middleware/portalAuth');
const { findBySlug, portalOpen, impliedCompany } = require('../../services/portal/company');
const { TOKEN_INVALID } = require('../../services/portal/tokens');
const {
  issuePortalToken, consumePortalToken, findUsableToken, endPortalTokens,
} = require('../../services/portal/tokens');
const { sendPortalLink } = require('../../services/portal/portalMail');
const { signInMethod } = require('../../services/portal/signInMethod');
const { destroyPortalSessions } = require('../../services/portal/sessions');
const {
  buildSignInRequest, completeSignIn, resolveMicrosoftSignIn, publicBaseUrl,
} = require('../../services/microsoft365/signIn');
const { isCompanyAdmin, adminDepartmentIds } = require('../../services/portal/scope');
const { moneyConfig } = require('../../services/money/config');

const BCRYPT_COST = 12;

const displayName = (c) => c.displayName || [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || '';
const cleanEmail = (v) => (typeof v === 'string' ? v.trim() : '');

// Audit rows for portal actions: no staff user, the contact is the entity.
const portalAudit = (req, action, contactId, meta) => writeAudit({ user: null }, action, 'Contact', contactId, meta);

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

// The /me payload (also returned by login).
async function contactPayload(contact) {
  const [companyAdmin, deptIds, withHash, money] = await Promise.all([
    isCompanyAdmin(contact),
    adminDepartmentIds(contact),
    Contact.scope('withPassword').findByPk(contact.id, { attributes: ['id', 'passwordHash', 'msObjectId'] }),
    moneyConfig(),
  ]);
  return {
    id: contact.id,
    displayName: displayName(contact),
    email: contact.email,
    company: contact.company ? { id: contact.company.id, name: contact.company.name, slug: contact.company.portalSlug } : null,
    department: contact.department ? { id: contact.department.id, name: contact.department.name } : null,
    isCompanyAdmin: companyAdmin,
    adminDepartmentIds: deptIds,
    signInMethod: signInMethod(withHash),
    // Phase 3: invoices show in the portal only while Customer billing is on.
    invoices: money.customerBilling,
  };
}

// A contact linked to a Microsoft person signs in only with Microsoft.
const useMicrosoft = () => new ApiError(400, 'Your account signs in with Microsoft. Use "Sign in with Microsoft".', 'USE_MICROSOFT');

function assertStrongPassword(password, contact) {
  const policy = validatePassword(password, {
    email: contact.email, displayName: contact.displayName, firstName: contact.firstName, lastName: contact.lastName,
  });
  if (!policy.ok) throw new ApiError(400, describeProblems(policy.problems), 'WEAK_PASSWORD');
}

// GET /portal/c/:slug/config — public: what the sign-in page needs. A
// closed or unknown portal answers the same, without naming a company.
const config = asyncHandler(async (req, res) => {
  const [values, msApp, found] = await Promise.all([getAllSettings(), getPortalMicrosoftApp(), findBySlug(req.params.slug)]);
  const open = portalOpen(found);
  res.json({
    enabled: open,
    company: open ? { name: found.name, slug: found.portalSlug } : null,
    microsoft: open && !!found.msTenantId && !!(msApp.clientId && msApp.clientSecret),
    branding: {
      appName: values['branding.appName'],
      tagline: values['branding.tagline'],
      logoUrl: values['company.logoFilename'] ? '/api/v1/settings/logo' : null,
    },
  });
});

// POST /portal/c/:slug/auth/login { email, password }
const login = asyncHandler(async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) throw new ApiError(400, 'Email and password are required', 'MISSING_CREDENTIALS');

  // Only this company's contacts; the hash is checked either way, so another
  // company's contact costs and answers the same as an unknown email.
  const found = await Contact.scope('withPassword').findOne({ where: { email } });
  const contact = found && found.companyId === req.portalCompany.id ? found : null;
  const ok = await checkPassword(password, contact && contact.passwordHash);
  if (contact && contact.msObjectId) throw useMicrosoft();
  // Someone without a password yet has nothing to guess, so nothing to lock.
  const locked = !!contact && isLocked(contact);
  if (contact && contact.passwordHash && !ok && !locked) {
    await recordFailedLogin(req, contact, (meta) => portalAudit(req, 'portal.lockout', contact.id, meta));
  }
  if (!ok || locked) throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  // Only after the password verifies, so this can't be used to probe emails.
  if (!mayUsePortal(contact)) throw accessEnded();

  res.json({ contact: await signIn(req, contact, 'password') });
});

// POST /portal/auth/logout — ends the portal session only; a staff session in
// the same browser lives on its own cookie and is untouched.
const logout = asyncHandler(async (req, res) => {
  await destroySession(req);
  res.clearCookie('prism.portal.sid', { path: '/api/v1/portal' });
  res.json({ ok: true });
});

// GET /portal/me
const me = asyncHandler(async (req, res) => {
  res.json({ contact: await contactPayload(req.contact) });
});

// Starts a portal session for a contact who just proved who they are, at
// their company's portal. extra: more session fields (a Microsoft sign-in's
// tenant and check time).
async function signIn(req, contact, method, extra = {}) {
  await regenerateSession(req);
  req.session.contactId = contact.id;
  req.session.companyId = contact.companyId;
  Object.assign(req.session, extra);
  await Contact.update({ portalLastSignInAt: new Date(), ...clearFailedLogins }, { where: { id: contact.id } });
  await portalAudit(req, 'portal.sign_in', contact.id, { method });
  return contactPayload(await loadPortalContact(contact.id));
}

// Shared by invite/accept and reset: check the link, check the password,
// then spend the link and save. A refused password leaves the link usable.
// A link only works at its contact's own company's portal.
async function usableLink(req, kind) {
  const { contact } = await findUsableToken((req.body || {}).token, kind);
  if (contact.companyId !== req.portalCompany.id) throw TOKEN_INVALID();
  if (!mayUsePortal(contact)) throw accessEnded();
  return contact;
}

async function setPasswordFromLink(req, kind) {
  const { token, password } = req.body || {};
  const contact = await usableLink(req, kind);
  if (contact.msObjectId) throw useMicrosoft();
  assertStrongPassword(password, contact);
  await consumePortalToken(token, kind);
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  await Contact.scope('withPassword').update({ passwordHash, ...clearFailedLogins }, { where: { id: contact.id } });
  // Any other link still in a mailbox, such as an older invite, stops working.
  await endPortalTokens(contact.id);
  return contact;
}

// POST /portal/auth/invite/check { token } — who the invite is for, so the
// page can show it. Spends nothing.
const checkInvite = asyncHandler(async (req, res) => {
  const contact = await usableLink(req, 'invite');
  if (contact.msObjectId) throw useMicrosoft();
  const full = await loadPortalContact(contact.id);
  res.json({ email: contact.email, companyName: full.company ? full.company.name : '' });
});

// POST /portal/auth/invite/accept { token, password } — sets the password
// and signs the contact in.
const acceptInvite = asyncHandler(async (req, res) => {
  const contact = await setPasswordFromLink(req, 'invite');
  // A new invite to someone who had a password replaces it: like a reset,
  // every other session ends.
  await destroyPortalSessions(contact.id, req.sessionID);
  await portalAudit(req, 'portal.password_set', contact.id, { via: 'invite' });
  res.json({ contact: await signIn(req, contact, 'invite') });
});

// POST /portal/auth/reset { token, password } — ends every other portal
// session of the contact, then signs this one in.
const resetPassword = asyncHandler(async (req, res) => {
  const contact = await setPasswordFromLink(req, 'reset');
  await destroyPortalSessions(contact.id, req.sessionID);
  await portalAudit(req, 'portal.password_set', contact.id, { via: 'reset' });
  res.json({ contact: await signIn(req, contact, 'reset') });
});

// The work behind /forgot, after the response has gone: whether an email is
// known must show neither in the answer nor in how long it takes.
async function sendResetIfAllowed(email, company) {
  const contact = await Contact.findOne({ where: { email } });
  if (!mayUsePortal(contact) || contact.msObjectId || contact.companyId !== company.id) return;
  const { token } = await issuePortalToken(contact.id, 'reset');
  await sendPortalLink('reset', contact, company, token);
  await portalAudit(null, 'portal.reset_sent', contact.id, null);
}

// POST /portal/c/:slug/auth/forgot { email } — always 202.
const forgot = asyncHandler(async (req, res) => {
  const email = cleanEmail(req.body?.email);
  res.status(202).json({ ok: true });
  if (!email) return;
  sendResetIfAllowed(email, req.portalCompany).catch((err) => console.error('[portal] reset email failed:', err.message));
});

// GET /portal/home — the plain /portal address: your own company's portal
// while there are no customers (and it is open); otherwise none, and the
// page asks for the company's own link.
const home = asyncHandler(async (req, res) => {
  const [company, values] = await Promise.all([impliedCompany(), getAllSettings()]);
  res.json({
    slug: portalOpen(company) ? company.portalSlug : null,
    branding: {
      appName: values['branding.appName'],
      logoUrl: values['company.logoFilename'] ? '/api/v1/settings/logo' : null,
    },
  });
});

// The work behind /link, after the response has gone.
async function sendLinkIfAllowed(email) {
  const contact = await Contact.findOne({ where: { email } });
  if (!mayUsePortal(contact)) return;
  const company = await Company.findByPk(contact.companyId);
  if (!portalOpen(company)) return;
  await sendPortalLink('link', contact, company);
  await portalAudit(null, 'portal.link_sent', contact.id, null);
}

// POST /portal/link { email } — "email me my link". Always 202, whether or
// not the email is known.
const sendLink = asyncHandler(async (req, res) => {
  const email = cleanEmail(req.body?.email);
  res.status(202).json({ ok: true });
  if (!email) return;
  sendLinkIfAllowed(email).catch((err) => console.error('[portal] link email failed:', err.message));
});

// --- Sign in with Microsoft (7b) ---------------------------------------------

// How long the browser may spend at Microsoft between start and callback.
const MS_SIGN_IN_MAX_AGE_MS = 10 * 60 * 1000;
const refusedUrl = (slug, code) => (slug
  ? `${publicBaseUrl()}/portal/${encodeURIComponent(slug)}/sign-in?refused=${encodeURIComponent(code)}`
  : `${publicBaseUrl()}/portal?refused=${encodeURIComponent(code)}`);

// GET /portal/c/:slug/auth/microsoft/start — off to Microsoft. The state,
// nonce, PKCE verifier and this company stay in this browser's portal
// session (server-side) until the callback spends them.
const microsoftStart = asyncHandler(async (req, res) => {
  const company = req.portalCompany;
  if (!company.msTenantId) return res.redirect(302, refusedUrl(company.portalSlug, 'unavailable'));
  let built;
  try {
    built = await buildSignInRequest();
  } catch {
    return res.redirect(302, refusedUrl(company.portalSlug, 'unavailable'));
  }
  req.session.msSignIn = {
    ...built.pending, at: Date.now(), companyId: company.id, slug: company.portalSlug,
  };
  return res.redirect(302, built.url);
});

// GET /portal/auth/microsoft/callback?code&state — back from Microsoft. The
// pending request is spent whatever happens next, so a callback URL works
// once, and only in the browser that started it.
const microsoftCallback = asyncHandler(async (req, res) => {
  // A tenant admin back from "Approve PRISM" (the app registers this one
  // address for both): on to that company's page. Nothing is recorded here,
  // as anyone can craft this URL; a successful Graph call marks the approval.
  const consent = typeof req.query.state === 'string' && /^consent-(\d{1,10})$/.exec(req.query.state);
  if (consent && (req.query.admin_consent !== undefined || req.query.error)) {
    const outcome = req.query.admin_consent === 'True' ? 'approved' : 'not_approved';
    return res.redirect(302, `${publicBaseUrl()}/companies/${consent[1]}?m365=${outcome}`);
  }
  const pending = req.session.msSignIn;
  delete req.session.msSignIn;
  const refuse = async (code, meta = {}) => {
    await portalAudit(req, 'portal.sign_in_refused', meta.contactId || null, { method: 'microsoft', reason: code, tenantId: meta.tenantId || null });
    return res.redirect(302, refusedUrl(pending && pending.slug, code));
  };
  const fresh = pending && Date.now() - pending.at <= MS_SIGN_IN_MAX_AGE_MS;
  if (!fresh || typeof req.query.state !== 'string' || req.query.state !== pending.state || req.query.error) return refuse('failed');
  // The portal it started at, still open and still on the same tenant.
  const company = await Company.findByPk(pending.companyId);
  if (!portalOpen(company) || company.portalSlug !== pending.slug || !company.msTenantId) return refuse('unavailable');

  let person;
  try {
    person = await completeSignIn({ code: req.query.code, nonce: pending.nonce, codeVerifier: pending.codeVerifier });
  } catch (err) {
    console.warn('[portal] Microsoft sign-in failed:', err.message);
    return refuse('failed');
  }
  // Only this company's tenant signs in at this company's portal.
  if (person.tid !== company.msTenantId) return refuse('not_linked', { tenantId: person.tid });
  const result = await resolveMicrosoftSignIn(person);
  if (!result.refused && result.company.id !== company.id) return refuse('other_company', { tenantId: person.tid });
  if (result.refused) {
    if (result.error) console.warn('[portal] Microsoft group check failed:', result.error);
    return refuse(result.refused, { tenantId: person.tid, contactId: result.contact && result.contact.id });
  }
  if (result.created) await portalAudit(req, 'portal.contact_created', result.contact.id, { via: 'microsoft', companyId: result.company.id });
  await signIn(req, result.contact, 'microsoft', { msTenantId: person.tid, msCheckedAt: Date.now() });
  // Just linked: sessions from their old password end with it.
  if (result.linked) await destroyPortalSessions(result.contact.id, req.sessionID);
  return res.redirect(302, `${publicBaseUrl()}/portal/${encodeURIComponent(company.portalSlug)}`);
});

module.exports = {
  microsoftStart, microsoftCallback,
  config, login, logout, me, checkInvite, acceptInvite, resetPassword, forgot, home, sendLink, contactPayload, displayName,
};
