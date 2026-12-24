const {
  resetData, closeDb, sequelize, models, createUserAndLogin, ROLE,
} = require('./helpers');
const { makeWorld } = require('./fixtures');
const { providerCredentials } = require('../../src/services/calendarSync');
const migration = require('../../migrations/20260101000125-encrypt-calendar-secrets');

// The calendar apps' secrets: encrypted in the database, readable only by the
// code that signs in to Google or Microsoft.

const API = '/api/v1';
const GOOGLE = 'integrations.googleClientSecret';
const MICROSOFT = 'integrations.microsoftClientSecret';
const stored = async (key) => (await models.SystemSettings.findByPk(key))?.value;
const clean = () => sequelize.query("DELETE FROM SystemSettings WHERE `key` LIKE 'integrations.%'");

let w;
beforeEach(async () => {
  await resetData();
  await clean();
  await models.UserCalendarIntegration.destroy({ where: {} });
  w = await makeWorld();
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await clean();
  await closeDb();
});

const save = () => w.admin.agent.patch(`${API}/settings`).send({
  'integrations.googleClientId': 'g-id',
  [GOOGLE]: 'g-secret',
  'integrations.microsoftClientId': 'm-id',
  [MICROSOFT]: 'm-secret',
  'integrations.microsoftTenantId': 'm-tenant',
});

it('are stored encrypted, never sent back, and still work', async () => {
  const res = await save();
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.body)).not.toMatch(/[gm]-secret/);
  expect(res.body.settings[`${GOOGLE}Set`]).toBe(true);
  expect(await stored(GOOGLE)).toMatch(/^[0-9a-f]+:[0-9a-f]{32}:[0-9a-f]+$/);
  expect(await stored(MICROSOFT)).toMatch(/^[0-9a-f]+:[0-9a-f]{32}:[0-9a-f]+$/);
  expect(await providerCredentials('google')).toEqual({ clientId: 'g-id', clientSecret: 'g-secret' });
  expect(await providerCredentials('microsoft')).toEqual({ clientId: 'm-id', clientSecret: 'm-secret', tenantId: 'm-tenant' });
});

it('a save with the secret left blank keeps it', async () => {
  await save();
  const before = await stored(GOOGLE);
  await w.admin.agent.patch(`${API}/settings`).send({ 'integrations.googleClientId': 'g-id-2', [GOOGLE]: '' });
  expect(await stored(GOOGLE)).toBe(before);
});

it.each([['google', 'g-id', 'g-secret'], ['microsoft', 'm-id', 'm-secret']])(
  'connecting a %s calendar sends the real secret',
  async (provider, id, secret) => {
    await save();
    const { agent, user } = await createUserAndLogin({ username: `cal-${provider}`, roleName: ROLE.TECHNICIAN });
    const { body } = await agent.get(`${API}/calendar/integrations/${provider}/auth-url`);
    const state = new URL(body.url).searchParams.get('state');
    const fetched = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true, json: async () => ({ access_token: 'a', refresh_token: 'r', expires_in: 3600 }),
    });
    const res = await agent.get(`${API}/calendar/integrations/${provider}/callback`).query({ code: 'c', state });
    expect(res.headers.location).toContain(`calendarConnected=${provider}`);
    const sent = fetched.mock.calls[0][1].body;
    expect([sent.get('client_id'), sent.get('client_secret')]).toEqual([id, secret]);
    expect(await models.UserCalendarIntegration.count({ where: { userId: user.id } })).toBe(1);
  }
);

it('migration 125 encrypts saved secrets once, and down puts them back', async () => {
  const qi = sequelize.getQueryInterface();
  await models.SystemSettings.bulkCreate([{ key: GOOGLE, value: 'old:plain:secret' }, { key: MICROSOFT, value: '' }]);
  await migration.up(qi);
  const encrypted = await stored(GOOGLE);
  expect(encrypted).not.toContain('plain');
  expect(await stored(MICROSOFT)).toBe('');
  expect((await providerCredentials('google')).clientSecret).toBe('old:plain:secret');
  await migration.up(qi);
  expect(await stored(GOOGLE)).toBe(encrypted);
  await migration.down(qi);
  expect(await stored(GOOGLE)).toBe('old:plain:secret');
});
