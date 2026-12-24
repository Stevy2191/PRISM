jest.mock('../../src/config/ldap', () => ({
  ...jest.requireActual('../../src/config/ldap'), isConfigured: jest.fn(), isAccountActive: jest.fn(),
}));
const request = require('supertest');
const ldap = require('../../src/config/ldap');
const {
  getApp, resetData, closeDb, createUser, createUserAndLogin, login, useTestAuthenticator, models,
} = require('./helpers');
const { FakePasskey } = require('./fakePasskey');

const AUTH = '/api/v1/auth';
const PASSWORD = 'IntegrationPass!2026';
const originalUrl = process.env.PUBLIC_APP_URL;

beforeEach(async () => {
  await resetData();
  process.env.PUBLIC_APP_URL = 'https://desk.example.com';
  ldap.isConfigured.mockResolvedValue(false);
});
afterAll(async () => {
  if (originalUrl === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = originalUrl;
  await closeDb();
});

const browser = () => request.agent(getApp());
async function withPassword(username) {
  const agent = browser();
  await agent.post(`${AUTH}/login`).send({ username, password: PASSWORD });
  return agent;
}
// Signed in as a new person who has one passkey and an authenticator app.
async function personWithPasskey(username = 'sam') {
  const { user, agent } = await createUserAndLogin({ username });
  const passkey = new FakePasskey();
  const options = (await agent.post(`${AUTH}/second-step/passkeys/options`)).body;
  const added = await agent.post(`${AUTH}/second-step/passkeys`).send({ response: passkey.create(options), name: 'Laptop' });
  expect(added.status).toBe(201);
  return { user, agent, passkey };
}
async function signInWith(passkey, agent = browser(), extra = {}) {
  const options = (await agent.post(`${AUTH}/login/passkey/options`).send(extra)).body;
  return agent.post(`${AUTH}/login/passkey`).send({ ...extra, response: passkey.get(options) });
}

it('signs in with only a passkey, no password or code', async () => {
  const { user, passkey } = await personWithPasskey();
  const agent = browser();
  const res = await signInWith(passkey, agent);
  expect(res.status).toBe(200);
  expect(res.body.user.id).toBe(user.id);
  expect((await agent.get(`${AUTH}/me`)).status).toBe(200);
  const log = await models.AuditLog.findOne({ where: { action: 'auth.login' }, order: [['id', 'DESC']] });
  expect(log.meta).toMatchObject({ method: 'passkey', secondStep: 'passkey' });
});

it('sets one up at the first sign-in instead of an authenticator app', async () => {
  await createUser({ username: 'sam' });
  const agent = await withPassword('sam');
  const passkey = new FakePasskey();
  const options = (await agent.post(`${AUTH}/login/new-passkey/options`)).body;
  const res = await agent.post(`${AUTH}/login/new-passkey`).send({ response: passkey.create(options), name: 'Phone' });
  expect(res.status).toBe(200);
  expect(res.body.recoveryCodes).toHaveLength(10);
  // A recovery code works for someone who never had an authenticator app.
  const again = await withPassword('sam');
  expect((await again.post(`${AUTH}/login/second-step`).send({ recoveryCode: res.body.recoveryCodes[0] })).status).toBe(200);
});

it('works as the second step, but only the same person\'s', async () => {
  const sam = await personWithPasskey('sam');
  const lee = await personWithPasskey('lee');
  const agent = await withPassword('sam');
  expect((await signInWith(lee.passkey, agent, { secondStep: true })).body.code).toBe('PASSKEY_FAILED');
  expect((await signInWith(sam.passkey, agent, { secondStep: true })).status).toBe(200);
});

it('refuses a replay, another site, a missing face or PIN check, and a stranger\'s passkey', async () => {
  const { passkey } = await personWithPasskey();
  const agent = browser();
  const options = (await agent.post(`${AUTH}/login/passkey/options`)).body;
  const response = passkey.get(options);
  expect((await agent.post(`${AUTH}/login/passkey`).send({ response })).status).toBe(200);
  expect((await agent.post(`${AUTH}/login/passkey`).send({ response })).body.code).toBe('PASSKEY_EXPIRED');

  passkey.origin = 'https://desk.example.com.evil.test';
  expect((await signInWith(passkey)).body.code).toBe('PASSKEY_FAILED');
  passkey.origin = 'https://desk.example.com';
  passkey.verified = false;
  expect((await signInWith(passkey)).body.code).toBe('PASSKEY_FAILED');
  expect((await signInWith(new FakePasskey())).body.code).toBe('PASSKEY_FAILED');
  expect((await browser().post(`${AUTH}/login/passkey`).send({})).status).toBe(400);
});

it('a passkey challenge for one purpose does not work for another', async () => {
  const { agent, passkey } = await personWithPasskey();
  const options = (await agent.post(`${AUTH}/second-step/confirm/passkey`)).body;
  expect((await agent.post(`${AUTH}/login/passkey`).send({ response: passkey.get(options) })).body.code).toBe('PASSKEY_EXPIRED');
});

it('refuses a deactivated account', async () => {
  const { user, passkey } = await personWithPasskey();
  await user.update({ isActive: false });
  expect((await signInWith(passkey)).status).toBe(401);
});

it('refuses when single sign-on is required', async () => {
  const { passkey } = await personWithPasskey();
  await models.SystemSettings.upsert({ key: 'sso.enforced', value: 'true' });
  try {
    expect((await signInWith(passkey)).body.code).toBe('SSO_REQUIRED');
  } finally {
    await models.SystemSettings.upsert({ key: 'sso.enforced', value: 'false' });
  }
});

it('asks the directory whether a directory account may still sign in', async () => {
  const { user, passkey } = await personWithPasskey();
  await user.update({ isLocalAccount: false });
  ldap.isConfigured.mockResolvedValue(true);
  ldap.isAccountActive.mockResolvedValue(false);
  expect((await signInWith(passkey)).status).toBe(401);
  ldap.isAccountActive.mockRejectedValue(new Error('unreachable'));
  expect((await signInWith(passkey)).status).toBe(502);
  ldap.isAccountActive.mockResolvedValue(true);
  expect((await signInWith(passkey)).status).toBe(200);
});

it('keeps at least one second step, even when both are removed at once', async () => {
  const { user, agent } = await personWithPasskey();
  const { id } = (await agent.get(`${AUTH}/second-step`)).body.passkeys[0];
  const results = await Promise.all([
    agent.delete(`${AUTH}/second-step/authenticator`), agent.delete(`${AUTH}/second-step/passkeys/${id}`),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  const row = await models.UserSecondStep.findByPk(user.id);
  expect((row.totpSecret ? 1 : 0) + await models.UserPasskey.count({ where: { userId: user.id } })).toBe(1);
});

it('nobody removes someone else\'s passkey', async () => {
  const sam = await personWithPasskey('sam');
  const lee = await personWithPasskey('lee');
  const { id } = (await sam.agent.get(`${AUTH}/second-step`)).body.passkeys[0];
  expect((await lee.agent.delete(`${AUTH}/second-step/passkeys/${id}`)).status).toBe(404);
});

it('changes need a second step entered in the last few minutes, which a passkey can do', async () => {
  const { agent, passkey } = await personWithPasskey();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60 * 1000);
  try {
    expect((await agent.post(`${AUTH}/second-step/passkeys/options`)).body.code).toBe('CONFIRM_SECOND_STEP');
    const options = (await agent.post(`${AUTH}/second-step/confirm/passkey`)).body;
    expect((await agent.post(`${AUTH}/second-step/confirm`).send({ passkey: passkey.get(options) })).status).toBe(200);
    expect((await agent.post(`${AUTH}/second-step/passkeys/options`)).status).toBe(200);
  } finally {
    clock.mockRestore();
  }
});

it.each(['', 'http://desk.example.com', 'https://192.168.1.5', 'https://[::1]'])('are off when PRISM\'s address is "%s"', async (url) => {
  process.env.PUBLIC_APP_URL = url;
  expect((await browser().get(`${AUTH}/login/options`)).body).toEqual({ passkeyOrigin: null });
  expect((await browser().post(`${AUTH}/login/passkey/options`)).body.code).toBe('PASSKEYS_UNAVAILABLE');
});

it('clearing a lost second step removes passkeys too', async () => {
  const { user, passkey } = await personWithPasskey();
  await require('../../src/services/secondStep').reset(user.id); // eslint-disable-line global-require
  expect((await signInWith(passkey)).body.code).toBe('PASSKEY_FAILED');
  await useTestAuthenticator('sam');
  await login('sam', PASSWORD);
});
