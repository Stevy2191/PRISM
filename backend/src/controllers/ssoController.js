// Single sign-on endpoints. These are the only unauthenticated routes that
// can create a session, so each one is deliberate about what it trusts.
const crypto = require('crypto');
const { SsoProvider, User } = require('../models');
const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const { secureCookieBlocked, SESSION_COOKIE_BLOCKED_MESSAGE } = require('../middleware/sessionCookie');
const ssoService = require('../services/sso/ssoService');
const { signIn } = require('../services/sessions');
const oidc = require('../services/sso/oidc');
const saml = require('../services/sso/saml');

const DEFAULT_RETURN_TO = '/dashboard';

// Callback URLs have to be absolute and must match what the IdP has
// registered, so they are derived from PUBLIC_APP_URL rather than from
// request headers — Host and X-Forwarded-Host are attacker-controllable, and
// using them here would let someone redirect an authorization code to a host
// of their choosing.
function publicBaseUrl() {
  const configured = process.env.PUBLIC_APP_URL || '';
  if (configured) return configured.replace(/\/$/, '');
  return `http://localhost:${process.env.APP_PORT || 8080}`;
}

function callbackUrlFor(provider) {
  const path = provider.protocol === 'saml' ? 'acs' : 'callback';
  return `${publicBaseUrl()}/api/v1/sso/${provider.slug}/${path}`;
}

// Sends the browser back to the app with an error the login page can show,
// rather than rendering an error document from the API origin.
function failRedirect(res, message) {
  const url = `${publicBaseUrl()}/login?ssoError=${encodeURIComponent(message)}`;
  return res.redirect(302, url);
}

// GET /sso/providers — public. Drives the buttons on the login page, so it
// exposes only what is needed to render one.
const listPublicProviders = asyncHandler(async (req, res) => {
  const providers = await SsoProvider.findAll({
    where: { isEnabled: true },
    attributes: ['id', 'slug', 'name', 'buttonLabel', 'protocol'],
    order: [['name', 'ASC']],
  });
  res.json({
    providers: providers.map((p) => ({
      slug: p.slug,
      name: p.name,
      label: p.buttonLabel || `Sign in with ${p.name}`,
      protocol: p.protocol,
    })),
  });
});

// The sign-ins this browser has started, in its session: a sign-in only ends in
// the browser where it began, so nobody can be handed someone else's. A few,
// for people with more than one tab open.
const MAX_STARTED = 5;
function rememberStart(req, state) {
  req.session.ssoStarted = [...(req.session.ssoStarted || []), state].slice(-MAX_STARTED);
}
function assertStartedHere(req, state) {
  const started = req.session.ssoStarted || [];
  if (typeof state !== 'string' || !started.includes(state)) {
    throw new ApiError(400, 'This sign-in was not started in this browser, or has ended. Start again.', 'SSO_OTHER_BROWSER');
  }
  req.session.ssoStarted = started.filter((s) => s !== state);
}

// The provider sends people back to PUBLIC_APP_URL, so a sign-in started at
// another address of PRISM (its IP address, plain HTTP) has to move there
// first, or its session cookie won't be there at the end. Once only: a proxy
// that hides the real address must not turn this into a loop.
function movedToPublicAddress(req) {
  if (!process.env.PUBLIC_APP_URL || req.query.moved) return null;
  let host;
  try { host = new URL(publicBaseUrl()).hostname; } catch { return null; }
  if (req.hostname === host && !secureCookieBlocked(req)) return null;
  const query = new URLSearchParams({ moved: '1' });
  const returnTo = ssoService.safeReturnTo(req.query.returnTo);
  if (returnTo) query.set('returnTo', returnTo);
  return `${publicBaseUrl()}/api/v1/sso/${encodeURIComponent(req.params.slug)}/start?${query}`;
}

// GET /sso/:slug/start — begins an SP-initiated login.
const start = asyncHandler(async (req, res) => {
  const provider = await ssoService.getEnabledProviderBySlug(req.params.slug);
  const elsewhere = movedToPublicAddress(req);
  if (elsewhere) return res.redirect(302, elsewhere);
  if (secureCookieBlocked(req)) return failRedirect(res, SESSION_COOKIE_BLOCKED_MESSAGE);
  const callbackUrl = callbackUrlFor(provider);
  const returnTo = ssoService.safeReturnTo(req.query.returnTo);

  if (provider.protocol === 'oidc') {
    const { url, state, nonce, codeVerifier } = await oidc.buildAuthorizationRequest(provider, callbackUrl);
    await ssoService.createAuthRequest({ provider, state, nonce, codeVerifier, returnTo });
    rememberStart(req, state);
    return res.redirect(302, url);
  }

  // SAML: our state travels as RelayState and comes back on the ACS POST.
  const state = crypto.randomBytes(24).toString('base64url');
  await ssoService.createAuthRequest({ provider, state, returnTo });
  rememberStart(req, state);
  const { url } = await saml.buildAuthorizationRequest(provider, callbackUrl, state);
  return res.redirect(302, url);
});

// Shared tail of both callbacks: establish the session for a resolved user.
async function establishSession(req, user, provider, method) {
  // The provider handles the second step.
  await signIn(req, user, 'provider');
  await user.update({ lastLogin: new Date() });
  await writeAudit(req, 'auth.login', 'User', user.id, { method, provider: provider.slug });
}

// GET /sso/:slug/callback — OIDC redirect back from the IdP.
const oidcCallback = asyncHandler(async (req, res) => {
  const provider = await ssoService.getEnabledProviderBySlug(req.params.slug);

  // The IdP reports user-facing failures (consent denied, MFA abandoned) as
  // an error parameter rather than an HTTP error.
  if (req.query.error) {
    return failRedirect(res, String(req.query.error_description || req.query.error).slice(0, 200));
  }

  let request;
  let user;
  try {
    assertStartedHere(req, req.query.state);
    request = await ssoService.consumeAuthRequest(req.query.state, provider.id);
    const currentUrl = new URL(`${callbackUrlFor(provider)}${req.originalUrl.slice(req.originalUrl.indexOf('?'))}`);
    const profile = await oidc.completeAuthorization(provider, {
      currentUrl,
      state: request.state,
      nonce: request.nonce,
      codeVerifier: request.codeVerifier,
    });
    user = await ssoService.resolveIdentity(provider, profile);
  } catch (err) {
    if (err instanceof ApiError) return failRedirect(res, err.message);
    throw err;
  }

  if (secureCookieBlocked(req)) return failRedirect(res, SESSION_COOKIE_BLOCKED_MESSAGE);
  await establishSession(req, user, provider, 'oidc');
  return res.redirect(302, `${publicBaseUrl()}${request.returnTo || DEFAULT_RETURN_TO}`);
});

// POST /sso/:slug/acs — SAML assertion consumer service.
//
// This arrives as a cross-site form POST, so the session cookie is absent
// (sameSite=lax) and there is no CSRF token to check. It checks the message
// and signs nobody in: the browser is sent on to /finish, a plain GET that does
// carry the cookie.
const samlAcs = asyncHandler(async (req, res) => {
  const provider = await ssoService.getEnabledProviderBySlug(req.params.slug);

  try {
    const request = await ssoService.consumeAuthRequest(req.body?.RelayState, provider.id);
    const profile = await saml.completeAuthorization(provider, callbackUrlFor(provider), req.body, request.state);
    const user = await ssoService.resolveIdentity(provider, profile);
    await request.update({ userId: user.id });
    return res.redirect(303, `${publicBaseUrl()}/api/v1/sso/${provider.slug}/finish?state=${encodeURIComponent(request.state)}`);
  } catch (err) {
    if (err instanceof ApiError) return failRedirect(res, err.message);
    throw err;
  }
});

// GET /sso/:slug/finish — the end of a SAML sign-in, in the browser that
// started it.
const samlFinish = asyncHandler(async (req, res) => {
  const provider = await ssoService.getEnabledProviderBySlug(req.params.slug);

  let request;
  let user;
  try {
    assertStartedHere(req, req.query.state);
    request = await ssoService.takeSignedIn(req.query.state, provider.id);
    user = await User.findByPk(request.userId);
    if (!user || !user.isActive) throw new ApiError(401, 'This account has been deactivated', 'ACCOUNT_DEACTIVATED');
  } catch (err) {
    if (err instanceof ApiError) return failRedirect(res, err.message);
    throw err;
  }

  if (secureCookieBlocked(req)) return failRedirect(res, SESSION_COOKIE_BLOCKED_MESSAGE);
  await establishSession(req, user, provider, 'saml');
  return res.redirect(302, `${publicBaseUrl()}${request.returnTo || DEFAULT_RETURN_TO}`);
});

// GET /sso/:slug/metadata — SP metadata XML for configuring the IdP.
const samlMetadata = asyncHandler(async (req, res) => {
  const provider = await ssoService.getEnabledProviderBySlug(req.params.slug);
  if (provider.protocol !== 'saml') {
    throw new ApiError(404, 'This provider does not use SAML', 'NOT_FOUND');
  }
  const xml = saml.serviceProviderMetadata(provider, callbackUrlFor(provider));
  res.type('application/xml').send(xml);
});

module.exports = {
  listPublicProviders,
  start,
  oidcCallback,
  samlAcs,
  samlFinish,
  samlMetadata,
  callbackUrlFor,
  publicBaseUrl,
};
