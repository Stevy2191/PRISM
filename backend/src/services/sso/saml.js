// SAML 2.0 adapter. Wraps @node-saml/node-saml, which performs the parts of
// SAML that are historically where implementations get breached: XML
// signature verification, canonicalization, and the timestamp/audience
// checks. Nothing here parses XML by hand.
const crypto = require('crypto');
const { SAML } = require('@node-saml/node-saml');
const { ApiError } = require('../../middleware/error');
const { decryptToken } = require('../../utils/tokenCrypto');

// Attribute names vary wildly between IdPs; these are the common spellings
// used by ADFS, Entra ID and Okta.
const EMAIL_ATTRS = [
  'email', 'mail', 'emailAddress',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
  'urn:oid:0.9.2342.19200300.100.1.3',
];
const FIRST_NAME_ATTRS = [
  'firstName', 'givenName', 'given_name',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname',
  'urn:oid:2.5.4.42',
];
const LAST_NAME_ATTRS = [
  'lastName', 'surname', 'sn', 'family_name',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname',
  'urn:oid:2.5.4.4',
];
const DISPLAY_NAME_ATTRS = [
  'displayName', 'name', 'cn',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name',
];

// The id of our request, worked out from its state, so nothing more has to be
// kept to know which request an answer belongs to.
const requestIdFor = (state) => `_${crypto.createHash('sha256').update(state).digest('hex')}`;

function buildSaml(provider, { callbackUrl, state }) {
  const config = provider.parsedConfig();
  if (!config.entryPoint || !config.idpCert) {
    throw new ApiError(500, `SSO provider "${provider.name}" is missing its sign-on URL or IdP certificate`, 'SSO_MISCONFIGURED');
  }

  const privateKey = provider.spPrivateKey ? decryptToken(provider.spPrivateKey) : null;

  return new SAML({
    entryPoint: config.entryPoint,
    // The SP entity id. Defaults to the callback URL, which is what most IdPs
    // expect when no explicit entity id is configured.
    issuer: config.issuer || callbackUrl,
    callbackUrl,
    idpCert: config.idpCert,
    privateKey: privateKey || undefined,
    signatureAlgorithm: config.signatureAlgorithm || 'sha256',
    digestAlgorithm: config.digestAlgorithm || 'sha256',
    identifierFormat: config.identifierFormat || null,
    // Assertions must be signed. node-saml accepts a signature on the
    // response, the assertion, or both; requiring the assertion specifically
    // closes the class of attack where only the envelope is signed.
    wantAssertionsSigned: config.wantAssertionsSigned !== false,
    wantAuthnResponseSigned: config.wantAuthnResponseSigned !== false,
    // completeAuthorization checks InResponseTo itself, in the signed
    // assertion. node-saml's own check needs a cache, and accepts an assertion
    // that names no request.
    validateInResponseTo: 'never',
    ...(state ? { generateUniqueId: () => requestIdFor(state) } : {}),
    acceptedClockSkewMs: Number.isFinite(Number(config.clockSkewMs)) ? Number(config.clockSkewMs) : 5000,
    audience: config.audience || config.issuer || callbackUrl,
    disableRequestedAuthnContext: config.disableRequestedAuthnContext !== false,
  });
}

// Returns the redirect URL for an SP-initiated login. The state value travels
// as RelayState, which the IdP echoes back to the ACS endpoint; its answer
// also names the request's id.
async function buildAuthorizationRequest(provider, callbackUrl, state) {
  const saml = buildSaml(provider, { callbackUrl, state });
  try {
    const url = await saml.getAuthorizeUrlAsync(state, undefined, {});
    return { url, state };
  } catch (err) {
    throw new ApiError(502, `Could not build a sign-on request for "${provider.name}": ${err.message}`, 'SSO_REQUEST_FAILED');
  }
}

// Whether the signed assertion answers the request made with this state. Read
// from the assertion, never from the envelope around it, which may be unsigned.
// Each state is redeemed once, so an assertion can't be used a second time.
function answersRequest(profile, state) {
  const confirmations = (profile.getAssertion?.()?.Assertion?.Subject?.[0]?.SubjectConfirmation || [])
    .map((c) => c.SubjectConfirmationData?.[0]?.$?.InResponseTo);
  return confirmations.length > 0 && confirmations.every((id) => id === requestIdFor(state));
}

// Verifies a POSTed SAMLResponse to the request made with `state`, and
// returns a normalized profile.
async function completeAuthorization(provider, callbackUrl, body, state) {
  const saml = buildSaml(provider, { callbackUrl });

  let result;
  try {
    result = await saml.validatePostResponseAsync(body);
  } catch (err) {
    throw new ApiError(401, `Sign-in with ${provider.name} failed: ${err.message}`, 'SSO_ASSERTION_INVALID');
  }

  const profile = result && result.profile;
  if (!profile) {
    throw new ApiError(401, `Sign-in with ${provider.name} returned no assertion`, 'SSO_ASSERTION_INVALID');
  }

  if (!answersRequest(profile, state)) {
    throw new ApiError(401, `Sign-in with ${provider.name} failed: the answer belongs to another sign-in. Start again.`, 'SSO_ASSERTION_INVALID');
  }

  return profileToNormalized(profile, provider.parsedConfig());
}

function pick(profile, names) {
  for (const name of names) {
    const value = profile[name];
    if (value === undefined || value === null || value === '') continue;
    return Array.isArray(value) ? value[0] : String(value);
  }
  return null;
}

function profileToNormalized(profile, config) {
  const groupsAttr = config.groupsAttribute || 'groups';
  const rawGroups = profile[groupsAttr]
    ?? profile['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']
    ?? profile.memberOf;
  const groups = Array.isArray(rawGroups)
    ? rawGroups.map((g) => String(g))
    : (typeof rawGroups === 'string' && rawGroups ? [rawGroups] : []);

  return {
    // nameID is the stable subject. node-saml exposes it separately from the
    // attribute statement.
    subject: profile.nameID || profile.nameId || null,
    email: pick(profile, EMAIL_ATTRS),
    displayName: pick(profile, DISPLAY_NAME_ATTRS),
    firstName: pick(profile, FIRST_NAME_ATTRS),
    lastName: pick(profile, LAST_NAME_ATTRS),
    preferredUsername: null,
    groups,
  };
}

// SP metadata, so an administrator can configure their IdP by upload rather
// than by transcribing URLs.
function serviceProviderMetadata(provider, callbackUrl) {
  const saml = buildSaml(provider, { callbackUrl });
  return saml.generateServiceProviderMetadata(null, null);
}

module.exports = {
  buildAuthorizationRequest,
  completeAuthorization,
  serviceProviderMetadata,
  profileToNormalized,
};
