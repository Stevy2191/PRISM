const crypto = require('crypto');
const request = require('supertest');
const {
  getApp, resetData, closeDb, ROLE, roleIdByName,
  SsoProvider, SsoIdentity, SsoGroupMapping, SsoAuthRequest, User, UserRole,
} = require('./helpers');
const { createSamlIdp } = require('./mockIdp');
const { callbackUrlFor } = require('../../src/controllers/ssoController');

const app = () => getApp();

let idp;
let provider;
let acsUrl;

beforeAll(() => {
  idp = createSamlIdp();
});

afterAll(closeDb);

beforeEach(async () => {
  await resetData();
  provider = await SsoProvider.create({
    name: 'SAML IdP',
    slug: 'samltest',
    protocol: 'saml',
    isEnabled: true,
    allowJit: true,
    config: JSON.stringify({
      entryPoint: 'https://idp.test/sso',
      issuer: 'prism-test-sp',
      idpCert: idp.publicKey,
      groupsAttribute: 'groups',
      // The fixture signs the assertion only, which is what most identity
      // providers do by default; the response envelope is left unsigned.
      wantAuthnResponseSigned: false,
    }),
  });
  acsUrl = callbackUrlFor(provider);
});

// Begins a login and returns the RelayState the IdP would echo back.
async function beginLogin(agent = request.agent(app())) {
  const started = await agent.get(`/api/v1/sso/${provider.slug}/start`);
  expect(started.status).toBe(302);
  const url = new URL(started.headers.location);
  const relayState = url.searchParams.get('RelayState');
  return { agent, relayState, started };
}

// The request's own id, as the identity provider reads it.
const requestId = (relayState) => `_${crypto.createHash('sha256').update(relayState).digest('hex')}`;

function assertionFor(relayState, overrides = {}) {
  return idp.buildResponse({
    subject: 'saml-user-1',
    email: 'saml.user@example.com',
    displayName: 'SAML User',
    groups: [],
    audience: 'prism-test-sp',
    destination: acsUrl,
    inResponseTo: requestId(relayState),
    ...overrides,
  });
}

// The provider's message arrives without cookies, as in a real browser.
const sendMessage = (SAMLResponse, RelayState) => request(app())
  .post(`/api/v1/sso/${provider.slug}/acs`).type('form').send({ SAMLResponse, RelayState });
const pathOf = (location) => { const url = new URL(location); return `${url.pathname}${url.search}`; };

// The message, then the browser going on to where it is sent.
async function postAssertion(agent, relayState, overrides) {
  const res = await sendMessage(assertionFor(relayState, overrides), relayState);
  return res.status === 303 ? agent.get(pathOf(res.headers.location)) : res;
}

describe('SAML login', () => {
  it('redirects to the identity provider with a SAMLRequest and RelayState', async () => {
    const { relayState, started } = await beginLogin();
    const url = new URL(started.headers.location);
    expect(url.origin + url.pathname).toBe('https://idp.test/sso');
    expect(url.searchParams.get('SAMLRequest')).toBeTruthy();
    expect(relayState).toBeTruthy();
  });

  it('accepts a signed assertion, provisions the user and signs them in', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await postAssertion(agent, relayState);
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/\/dashboard$/);

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('saml.user@example.com');

    const identity = await SsoIdentity.findOne({ where: { providerId: provider.id, subject: 'saml-user-1' } });
    expect(identity).not.toBeNull();
  });

  it('gives a provisioned user no permissions by default', async () => {
    const { agent, relayState } = await beginLogin();
    await postAssertion(agent, relayState);
    const perms = await agent.get('/api/v1/auth/me/permissions');
    expect(Object.values(perms.body.permissions).filter(Boolean)).toHaveLength(0);
  });

  // The whole security of SAML rests on the signature check.
  it('rejects an assertion signed by a different key', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await postAssertion(agent, relayState, { signWith: idp.otherPrivateKey });
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/ssoError=/);
    expect(await User.count({ where: { isLocalAccount: false } })).toBe(0);
  });

  it('rejects an assertion whose contents were altered after signing', async () => {
    const { agent, relayState } = await beginLogin();
    const tampered = Buffer.from(
      Buffer.from(assertionFor(relayState), 'base64')
        .toString('utf8')
        .replace('saml-user-1', 'administrator')
    ).toString('base64');

    const res = await agent
      .post(`/api/v1/sso/${provider.slug}/acs`)
      .type('form')
      .send({ SAMLResponse: tampered, RelayState: relayState });
    expect(res.headers.location).toMatch(/ssoError=/);
    expect(await User.count({ where: { isLocalAccount: false } })).toBe(0);
  });

  it('rejects an assertion for the wrong audience', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await postAssertion(agent, relayState, { audience: 'some-other-service-provider' });
    expect(res.headers.location).toMatch(/ssoError=/);
  });

  it('rejects an expired assertion', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await postAssertion(agent, relayState, { notOnOrAfter: new Date(Date.now() - 60_000) });
    expect(res.headers.location).toMatch(/ssoError=/);
  });

  it('rejects a replayed RelayState', async () => {
    const { agent, relayState } = await beginLogin();
    await postAssertion(agent, relayState);
    const replay = await postAssertion(agent, relayState);
    expect(replay.headers.location).toMatch(/ssoError=/);
  });

  it('rejects an assertion with no RelayState at all', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await agent
      .post(`/api/v1/sso/${provider.slug}/acs`)
      .type('form')
      .send({ SAMLResponse: assertionFor(relayState) });
    expect(res.headers.location).toMatch(/ssoError=/);
  });

  it('rejects an expired login request', async () => {
    const { agent, relayState } = await beginLogin();
    await SsoAuthRequest.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { state: relayState } });
    const res = await postAssertion(agent, relayState);
    expect(res.headers.location).toMatch(/ssoError=/);
  });

  it('refuses a subject with no account when JIT provisioning is disabled', async () => {
    await provider.update({ allowJit: false });
    const { agent, relayState } = await beginLogin();
    const res = await postAssertion(agent, relayState);
    expect(res.headers.location).toMatch(/ssoError=/);
    expect(await User.count({ where: { isLocalAccount: false } })).toBe(0);
  });
});

describe('one browser, one use', () => {
  it('does not sign in a browser that did not start it', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await sendMessage(assertionFor(relayState), relayState);
    expect(res.status).toBe(303);
    expect(res.headers['set-cookie']).toBeUndefined();

    const other = request.agent(app());
    const refused = await other.get(pathOf(res.headers.location));
    expect(refused.headers.location).toMatch(/ssoError=/);
    expect((await other.get('/api/v1/auth/me')).status).toBe(401);

    // Still there for the browser that did, once.
    expect((await agent.get(pathOf(res.headers.location))).headers.location).toMatch(/\/dashboard$/);
    expect((await agent.get(pathOf(res.headers.location))).headers.location).toMatch(/ssoError=/);
  });

  it('refuses a message again, on a new sign-in', async () => {
    const first = await beginLogin();
    const message = assertionFor(first.relayState);
    await sendMessage(message, first.relayState);
    const second = await beginLogin();
    const res = await sendMessage(message, second.relayState);
    expect(res.headers.location).toMatch(/ssoError=/);
  });

  it('reads which request it answers from the signed part, and needs it there', async () => {
    const first = await beginLogin();
    const second = await beginLogin();
    const edit = (message, change) => Buffer.from(change(Buffer.from(message, 'base64').toString())).toString('base64');
    const reused = edit(assertionFor(first.relayState), (xml) => xml.replace(requestId(first.relayState), requestId(second.relayState)));
    expect((await sendMessage(reused, second.relayState)).headers.location).toMatch(/ssoError=/);

    const third = await beginLogin();
    const unnamed = idp.buildResponse({
      subject: 'saml-user-1', audience: 'prism-test-sp', destination: acsUrl, inResponseTo: null,
    });
    const claimed = edit(unnamed, (xml) => xml.replace('<samlp:Response ', `<samlp:Response InResponseTo="${requestId(third.relayState)}" `));
    expect((await sendMessage(claimed, third.relayState)).headers.location).toMatch(/ssoError=/);
    expect(await User.count({ where: { isLocalAccount: false } })).toBe(0);
  });

  it('refuses someone deactivated in between', async () => {
    const { agent, relayState } = await beginLogin();
    const res = await sendMessage(assertionFor(relayState), relayState);
    await User.update({ isActive: false }, { where: { isLocalAccount: false } });
    expect((await agent.get(pathOf(res.headers.location))).headers.location).toMatch(/ssoError=/);
  });
});

describe('SAML group mapping', () => {
  it('grants and later revokes a mapped role as the assertion changes', async () => {
    const technicianId = await roleIdByName(ROLE.TECHNICIAN);
    await SsoGroupMapping.create({ providerId: provider.id, claimValue: 'prism-techs', roleId: technicianId });

    let { agent, relayState } = await beginLogin();
    await postAssertion(agent, relayState, { groups: ['prism-techs'] });
    let perms = await agent.get('/api/v1/auth/me/permissions');
    expect(perms.body.permissions['tickets.view_all']).toBe(true);

    ({ agent, relayState } = await beginLogin());
    await postAssertion(agent, relayState, { groups: [] });
    perms = await agent.get('/api/v1/auth/me/permissions');
    expect(perms.body.permissions['tickets.view_all']).toBeFalsy();

    const user = await User.findOne({ where: { isLocalAccount: false } });
    expect(await UserRole.count({ where: { userId: user.id, roleId: technicianId } })).toBe(0);
  });
});

describe('SAML service provider metadata', () => {
  it('serves metadata an administrator can hand to their IdP', async () => {
    const res = await request(app()).get(`/api/v1/sso/${provider.slug}/metadata`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/xml/);
    expect(res.text).toMatch(/EntityDescriptor/);
    expect(res.text).toContain(acsUrl);
  });

  it('is not served for an OIDC provider', async () => {
    const oidcProvider = await SsoProvider.create({
      name: 'OIDC', slug: 'oidconly', protocol: 'oidc', isEnabled: true,
      config: JSON.stringify({ issuerUrl: 'https://issuer.test', clientId: 'x' }),
    });
    const res = await request(app()).get(`/api/v1/sso/${oidcProvider.slug}/metadata`);
    expect(res.status).toBe(404);
  });
});
