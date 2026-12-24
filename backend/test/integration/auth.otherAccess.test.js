const {
  createUserAndLogin, resetData, closeDb, models, ROLE,
} = require('./helpers');
const { newApiKey, resolveApiKey } = require('../../src/services/apiKeys');

const PASSWORD = 'IntegrationPass!2026';
const NEW = 'BrandNewPhrase!2026';
let alice;
let boss;
let key;
let connection;
let codeWaiting;

const makeKey = async (userId) => {
  const k = newApiKey();
  await models.ApiKey.create({ name: 'Script', userId, lookupHash: k.lookupHash, prefix: k.prefix });
  return k.plaintext;
};
const works = async () => [!!(await resolveApiKey(key)), !(await connection.reload()).revokedAt, !(await codeWaiting.reload()).usedAt];

beforeEach(async () => {
  await resetData();
  alice = await createUserAndLogin({ username: 'alice', roleName: ROLE.TECHNICIAN });
  boss = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN });
  key = await makeKey(alice.user.id);
  const client = await models.OAuthClient.create({ clientId: 'c1', kind: 'dcr', name: 'Claude', redirectUris: ['https://claude.ai/cb'] });
  const later = new Date(Date.now() + 3600e3);
  const shared = { clientId: client.id, userId: alice.user.id, scope: 'prism', resource: 'https://h/mcp' };
  connection = await models.OAuthConnection.create({
    ...shared, accessHash: 'a'.repeat(64), accessExpiresAt: later, refreshHash: 'b'.repeat(64), refreshExpiresAt: later,
  });
  codeWaiting = await models.OAuthRequest.create({
    ...shared, id: 'r1', redirectUri: 'https://claude.ai/cb', codeChallenge: 'x'.repeat(43), codeHash: 'c'.repeat(64), expiresAt: later,
  });
});
afterAll(closeDb);

it('an administrator\'s reset ends that person\'s API keys and Claude connections, and nobody else\'s', async () => {
  const mine = await makeKey(boss.user.id);
  expect(await works()).toEqual([true, true, true]);
  expect((await boss.agent.patch(`/api/v1/users/${alice.user.id}`).send({ password: NEW })).status).toBe(200);
  expect(await works()).toEqual([false, false, false]);
  expect(await resolveApiKey(mine)).not.toBeNull();
  const audits = (await models.AuditLog.findAll()).map((a) => a.action);
  expect(audits).toEqual(expect.arrayContaining(['apikey.delete', 'oauth.revoke']));
});

it('another change by an administrator leaves them alone', async () => {
  expect((await boss.agent.patch(`/api/v1/users/${alice.user.id}`).send({ jobTitle: 'Lead' })).status).toBe(200);
  expect(await works()).toEqual([true, true, true]);
});

it('someone changing their own password chooses', async () => {
  const counts = await alice.agent.get('/api/v1/auth/me/other-access');
  expect(counts.body).toEqual({ apiKeys: 1, claudeConnections: 1 });

  const change = (currentPassword, newPassword, extra) => alice.agent.post('/api/v1/auth/change-password').send({ currentPassword, newPassword, ...extra });
  expect((await change(PASSWORD, NEW)).status).toBe(200);
  expect(await works()).toEqual([true, true, true]);
  expect((await change('wrong', 'YetAnother!2026', { endOtherAccess: true })).status).toBe(400);
  expect(await works()).toEqual([true, true, true]);
  expect((await change(NEW, 'YetAnother!2026', { endOtherAccess: true })).status).toBe(200);
  expect(await works()).toEqual([false, false, false]);
});
