const request = require('supertest');
const bcrypt = require('bcryptjs');
const {
  getApp, createUserAndLogin, resetData, closeDb, ROLE, models,
} = require('./helpers');

// API keys are 32 random bytes, so they are checked by a SHA-256 lookup, not
// bcrypt: bcrypt guards guessable passwords and cost ~0.37 s of the event
// loop per request, which stalled every other user while a script ran.
// Keys made before that keep working and move to the fast hash the first
// time they are used.

const API = '/api/v1';
const app = () => getApp();
const asKey = (key) => request(app()).get(`${API}/auth/me`).set('X-API-Key', key);

let alice;
beforeEach(async () => {
  await resetData();
  alice = await createUserAndLogin({ username: 'alice', legacyRole: 'admin', roleName: ROLE.ADMIN });
});
afterEach(() => jest.restoreAllMocks());
afterAll(closeDb);

async function newKey(agent = alice.agent, body = {}) {
  const res = await agent.post(`${API}/apikeys`).send({ name: 'Script', days: 30, scopes: { tickets: 'read' }, ...body });
  expect(res.status).toBe(201);
  return res.body;
}

it('a new key signs in as its owner, without bcrypt, and is stored only as a hash', async () => {
  const compare = jest.spyOn(bcrypt, 'compare');
  const { key, apiKey } = await newKey();
  expect(key).toMatch(/^prism_[0-9a-f]{64}$/);
  const res = await asKey(key);
  expect(res.status).toBe(200);
  expect(res.body.user.username).toBe('alice');
  expect(compare).not.toHaveBeenCalled();

  const row = await models.ApiKey.findByPk(apiKey.id);
  expect(row.lookupHash).toMatch(/^[0-9a-f]{64}$/);
  expect(row.lookupHash).not.toContain(key.slice(6));
  expect(row.keyHash).toBeNull();
});

it('neither hash is ever sent back', async () => {
  const created = await newKey();
  expect(created.apiKey.keyHash).toBeUndefined();
  expect(created.apiKey.lookupHash).toBeUndefined();
  const { apiKeys } = (await alice.agent.get(`${API}/apikeys`)).body;
  expect(apiKeys).toHaveLength(1);
  expect(apiKeys[0].keyHash).toBeUndefined();
  expect(apiKeys[0].lookupHash).toBeUndefined();
});

it('a wrong key is refused, even one that shares the stored prefix', async () => {
  const { key } = await newKey();
  expect((await asKey('prism_nope')).status).toBe(401);
  expect((await asKey('')).status).toBe(401);
  const samePrefix = `${key.slice(0, 14)}${'0'.repeat(key.length - 14)}`;
  expect(samePrefix).not.toBe(key);
  const res = await asKey(samePrefix);
  expect(res.status).toBe(401);
  expect(res.body.code).toBe('INVALID_API_KEY');
});

it('expired and revoked keys, and keys of a deactivated user, are refused', async () => {
  const expired = await newKey();
  await models.ApiKey.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: expired.apiKey.id } });
  expect((await asKey(expired.key)).status).toBe(401);

  const revoked = await newKey();
  expect((await alice.agent.delete(`${API}/apikeys/${revoked.apiKey.id}`)).status).toBeLessThan(300);
  expect((await asKey(revoked.key)).status).toBe(401);

  const live = await newKey();
  expect((await asKey(live.key)).status).toBe(200);
  await models.User.update({ isActive: false }, { where: { id: alice.user.id } });
  expect((await asKey(live.key)).status).toBe(401);
});

it('a key made before the change still works, and moves to the fast hash on first use', async () => {
  const plaintext = `prism_${'ab12'.repeat(16)}`;
  const legacy = await models.ApiKey.create({
    name: 'Legacy', userId: alice.user.id, prefix: plaintext.slice(6, 14), keyHash: await bcrypt.hash(plaintext, 4),
  });
  expect(legacy.lookupHash).toBeFalsy();

  expect((await asKey(plaintext)).status).toBe(200);
  const upgraded = await models.ApiKey.findByPk(legacy.id);
  expect(upgraded.lookupHash).toMatch(/^[0-9a-f]{64}$/);
  expect(upgraded.keyHash).toBeNull();

  const compare = jest.spyOn(bcrypt, 'compare');
  expect((await asKey(plaintext)).status).toBe(200);
  expect(compare).not.toHaveBeenCalled();
});

it('a wrong guess at a legacy key is still refused and upgrades nothing', async () => {
  const plaintext = `prism_${'cd34'.repeat(16)}`;
  const legacy = await models.ApiKey.create({
    name: 'Legacy', userId: alice.user.id, prefix: plaintext.slice(6, 14), keyHash: await bcrypt.hash(plaintext, 4),
  });
  const guess = `${plaintext.slice(0, 14)}${'0'.repeat(plaintext.length - 14)}`;
  expect((await asKey(guess)).status).toBe(401);
  const row = await models.ApiKey.findByPk(legacy.id);
  expect(row.lookupHash).toBeFalsy();
  expect(row.keyHash).toBeTruthy();
});

it('lastUsed is recorded, but not rewritten on every request', async () => {
  const { key, apiKey } = await newKey();
  expect((await asKey(key)).status).toBe(200);
  const first = (await models.ApiKey.findByPk(apiKey.id)).lastUsed;
  expect(first).toBeTruthy();
  expect((await asKey(key)).status).toBe(200);
  expect((await models.ApiKey.findByPk(apiKey.id)).lastUsed.getTime()).toBe(first.getTime());

  // Once it's more than a minute old, the next use updates it.
  await models.ApiKey.update({ lastUsed: new Date(Date.now() - 5 * 60_000) }, { where: { id: apiKey.id } });
  expect((await asKey(key)).status).toBe(200);
  expect(Date.now() - (await models.ApiKey.findByPk(apiKey.id)).lastUsed.getTime()).toBeLessThan(60_000);
});

it('checking a key no longer holds up other people\'s requests', async () => {
  const { key } = await newKey();
  const started = Date.now();
  const results = await Promise.all(Array.from({ length: 8 }, () => asKey(key)));
  expect(results.every((r) => r.status === 200)).toBe(true);
  // bcrypt at cost 12 took ~0.37 s per key check, ~3 s for these eight.
  expect(Date.now() - started).toBeLessThan(1500);
});

describe('limits', () => {
  afterEach(() => models.SystemSettings.destroy({ where: { key: 'apikeys.maxDays' } }));
  const call = (key, method, path) => request(app())[method](`${API}${path}`).set('X-API-Key', key).send({});

  it('a key reaches only its areas, and reading is not changing', async () => {
    const { key } = await newKey(alice.agent, { scopes: { tickets: 'read', assets: 'change' } });
    expect((await call(key, 'get', '/tickets')).status).toBe(200);
    expect((await call(key, 'get', '/Tickets/')).status).toBe(200);
    expect((await call(key, 'get', '/ticket-statuses')).status).toBe(200);
    expect((await call(key, 'post', '/tickets')).body.code).toBe('API_KEY_SCOPE');
    expect((await call(key, 'post', '/ticket-statuses')).body.code).toBe('API_KEY_SCOPE');
    expect((await call(key, 'get', '/contacts')).body.code).toBe('API_KEY_SCOPE');
    expect((await call(key, 'get', '/search?q=a')).body.code).toBe('API_KEY_SCOPE');
    expect((await call(key, 'post', '/assets')).body.code).toBe('VALIDATION_ERROR'); // let through
  });

  it('no key reaches users, settings, sign-in, secrets or other API keys', async () => {
    const all = Object.fromEntries(['tickets', 'contacts', 'companies', 'assets', 'projects', 'knowledge', 'time', 'reports'].map((a) => [a, 'change']));
    const { key } = await newKey(alice.agent, { scopes: all });
    const refused = [
      ['get', '/users'], ['get', '/settings'], ['get', '/apikeys'], ['get', '/roles'], ['get', '/audit-log'], ['get', '/auth/second-step'],
      ['post', '/auth/change-password'], ['get', '/companies/1/agent-keys'], ['post', '/devices/1/people/confirm'], ['get', '/Companies/1/M365'], ['post', '/contacts/1/portal-invite'],
      ['get', '/licenses/1/reveal-key'], ['post', '/tickets/1/forms/1/secrets/a/reveal'], ['get', '/money/invoices'],
    ];
    for (const [method, path] of refused) {
      expect([path, (await call(key, method, path)).body.code]).toEqual([path, 'API_KEY_SCOPE']); // eslint-disable-line no-await-in-loop
    }
    expect((await call(key, 'get', '/search?q=a')).status).toBe(200);
  });

  it('works only from its addresses', async () => {
    const elsewhere = await newKey(alice.agent, { allowedIps: '10.0.4.12, 10.0.5.0/24' });
    expect((await call(elsewhere.key, 'get', '/tickets')).body.code).toBe('API_KEY_ADDRESS');
    const here = await newKey(alice.agent, { allowedIps: '127.0.0.0/8 ::1' });
    expect((await call(here.key, 'get', '/tickets')).status).toBe(200);
  });

  it('must end, say what it can do, and list real addresses', async () => {
    const bad = [{ days: undefined }, { days: 9999 }, { scopes: {} }, { scopes: { users: 'read' } }, { scopes: { tickets: 'admin' } },
      { scopes: { constructor: 'read' } }, { allowedIps: '10.0.0.0/33' }, { allowedIps: 'example.com' }];
    for (const body of bad) {
      const res = await alice.agent.post(`${API}/apikeys`).send({ name: 'Bad', days: 30, scopes: { tickets: 'read' }, ...body }); // eslint-disable-line no-await-in-loop
      expect([body, res.status]).toEqual([body, 400]);
    }
  });

  it('new keys follow the longest time allowed', async () => {
    expect((await alice.agent.put(`${API}/apikeys/policy`).send({ maxDays: 45 })).status).toBe(400);
    expect((await alice.agent.put(`${API}/apikeys/policy`).send({ maxDays: 30 })).status).toBe(200);
    expect((await alice.agent.get(`${API}/apikeys`)).body.maxDays).toBe(30);
    expect((await alice.agent.post(`${API}/apikeys`).send({ name: 'Long', days: 90, scopes: { tickets: 'read' } })).status).toBe(400);
  });

  it('only administrators make, see or revoke them, and only signed in', async () => {
    const { apiKey } = await newKey();
    const tech = await createUserAndLogin({ username: 'tech', roleName: ROLE.TECHNICIAN });
    expect((await tech.agent.get(`${API}/apikeys`)).status).toBe(403);
    expect((await tech.agent.post(`${API}/apikeys`).send({ name: 'Mine', days: 30, scopes: { tickets: 'read' } })).status).toBe(403);
    expect((await tech.agent.delete(`${API}/apikeys/${apiKey.id}`)).status).toBe(403);
  });

  it('a key from before limits keeps working, but can\'t make another', async () => {
    const { key, apiKey } = await newKey();
    await models.ApiKey.update({ scopes: null }, { where: { id: apiKey.id } });
    expect((await call(key, 'get', '/users')).status).toBe(200);
    expect((await call(key, 'post', '/apikeys')).body.code).toBe('SESSION_REQUIRED');
  });
});
