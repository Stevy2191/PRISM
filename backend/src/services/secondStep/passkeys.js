// Passkeys (WebAuthn). One is both steps of a sign-in: having the device, and
// the face, fingerprint or PIN that unlocks it, which PRISM always asks for.
const crypto = require('crypto');
const net = require('net');
const {
  generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const { UserPasskey } = require('../../models');
const { ApiError } = require('../../middleware/error');

const CHALLENGE_MINUTES = 5;

// A passkey belongs to one address: PUBLIC_APP_URL, never what the request
// says. Browsers only allow them over HTTPS (or on localhost), and not on a
// bare IP address. Null when PRISM's address can't have them.
function site() {
  try {
    const url = new URL(process.env.PUBLIC_APP_URL);
    const local = url.hostname === 'localhost';
    if ((url.protocol !== 'https:' && !local) || net.isIP(url.hostname.replace(/[[\]]/g, ''))) return null;
    return { rpID: url.hostname, origin: url.origin };
  } catch {
    return null;
  }
}

function requireSite() {
  const found = site();
  if (!found) throw new ApiError(400, 'Passkeys need PRISM to have an https:// address', 'PASSKEYS_UNAVAILABLE');
  return found;
}

const hash = (credentialId) => crypto.createHash('sha256').update(credentialId).digest('hex');

// Each challenge is kept in the session, for one use and one purpose.
function remember(req, purpose, options) {
  req.session.passkeyChallenge = { purpose, value: options.challenge, at: Date.now() };
  return options;
}
function takeChallenge(req, purpose) {
  const challenge = req.session.passkeyChallenge;
  delete req.session.passkeyChallenge;
  if (!challenge || challenge.purpose !== purpose || Date.now() - challenge.at > CHALLENGE_MINUTES * 60 * 1000) {
    throw new ApiError(400, 'That took too long. Try again.', 'PASSKEY_EXPIRED');
  }
  return challenge.value;
}

const failed = () => new ApiError(400, 'That passkey didn\'t work', 'PASSKEY_FAILED');
const descriptors = (passkeys) => passkeys.map((p) => ({ id: p.credentialId, transports: p.transports || undefined }));

async function registrationOptions(req, user, rpName) {
  const { rpID } = requireSite();
  const existing = await UserPasskey.findAll({ where: { userId: user.id } });
  return remember(req, 'register', await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.username,
    userDisplayName: user.displayName,
    // The same for all of a person's passkeys, and says nothing about them.
    userID: new Uint8Array(crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`prism.passkey-user:${user.id}`).digest()),
    excludeCredentials: descriptors(existing),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  }));
}

// Checks a new passkey. Returns the row to save.
async function verifyRegistration(req, user, response, name) {
  const { rpID, origin } = requireSite();
  const expectedChallenge = takeChallenge(req, 'register');
  const label = String(name || '').trim().slice(0, 100) || 'Passkey';
  let result;
  try {
    result = await verifyRegistrationResponse({
      response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
  } catch {
    throw failed();
  }
  if (!result.verified) throw failed();
  const { credential } = result.registrationInfo;
  const credentialHash = hash(credential.id);
  if (await UserPasskey.findOne({ where: { credentialHash } })) throw failed();
  return {
    userId: user.id,
    name: label,
    credentialHash,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports || null,
  };
}

// `user`: only their passkeys (a second step). Without one, the browser
// offers whichever it holds for PRISM.
async function authenticationOptions(req, purpose, user = null) {
  const { rpID } = requireSite();
  const own = user ? await UserPasskey.findAll({ where: { userId: user.id } }) : [];
  if (user && !own.length) throw new ApiError(400, 'This account has no passkey', 'NO_PASSKEY');
  return remember(req, purpose, await generateAuthenticationOptions({
    rpID, allowCredentials: descriptors(own), userVerification: 'required',
  }));
}

// Returns the id of the person whose passkey answered. `userId`: refuse
// anyone else's.
async function verifyAuthentication(req, purpose, response, userId = null) {
  const { rpID, origin } = requireSite();
  const expectedChallenge = takeChallenge(req, purpose);
  const passkey = typeof response?.id === 'string'
    ? await UserPasskey.findOne({ where: { credentialHash: hash(response.id) } })
    : null;
  if (!passkey || (userId && passkey.userId !== userId)) throw failed();
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
        counter: Number(passkey.counter),
      },
    });
  } catch {
    throw failed();
  }
  if (!result.verified) throw failed();
  await passkey.update({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() });
  return passkey.userId;
}

module.exports = { site, registrationOptions, verifyRegistration, authenticationOptions, verifyAuthentication };
