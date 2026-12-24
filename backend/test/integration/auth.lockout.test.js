// Too many wrong passwords in a row lock the account, wherever they come from,
// and an administrator's password reset ends the account's sessions.
jest.mock('../../src/config/ldap', () => ({
  ...jest.requireActual('../../src/config/ldap'),
  isConfigured: jest.fn(async () => false),
  authenticate: jest.fn(),
}));
const request = require('supertest');
const bcrypt = require('bcryptjs');
const ldap = require('../../src/config/ldap');
const { resetRateLimits } = require('../../src/middleware/rateLimit');
const { MAX_FAILED_LOGINS } = require('../../src/services/loginLockout');
const {
  getApp, createUser, createUserAndLogin, login, resetData, closeDb, models, ROLE,
} = require('./helpers');

const PASSWORD = 'IntegrationPass!2026';
const signIn = (username, password = PASSWORD) => {
  resetRateLimits(); // as if every try came from another address
  return request(getApp()).post('/api/v1/auth/login').send({ username, password });
};
const failTimes = async (times, username) => {
  for (let i = 0; i < times; i += 1) await signIn(username, 'WrongPassword!2026'); // eslint-disable-line no-await-in-loop
};

beforeEach(async () => {
  await resetData();
  ldap.isConfigured.mockResolvedValue(false);
  ldap.authenticate.mockReset();
});
afterAll(closeDb);

describe('account lockout', () => {
  it('locks after 10 wrong passwords, answers like a wrong password, and is audited once', async () => {
    const { user } = await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    await failTimes(MAX_FAILED_LOGINS, 'alice');

    const locked = await signIn('alice');
    const unknown = await signIn('nobody');
    expect(locked.status).toBe(401);
    expect(locked.body).toEqual(unknown.body);
    expect(await models.AuditLog.count({ where: { action: 'auth.lockout', entityId: user.id } })).toBe(1);
  });

  it('counts the username and the email address together', async () => {
    const { user } = await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    await user.update({ email: 'alice.k@example.com' });
    await failTimes(MAX_FAILED_LOGINS - 1, 'alice');
    await failTimes(1, 'alice.k@example.com');
    expect((await signIn('alice')).status).toBe(401);
  });

  it('counts guesses sent at the same time', async () => {
    const { user } = await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    resetRateLimits();
    await Promise.all(Array.from({ length: MAX_FAILED_LOGINS }, () => signIn('alice', 'WrongPassword!2026')));
    await user.reload();
    const minutes = (user.lockedUntil - new Date()) / 60000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    expect(await models.AuditLog.count({ where: { action: 'auth.lockout', entityId: user.id } })).toBe(1);
  });

  it('starts over after a right password', async () => {
    await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    await failTimes(MAX_FAILED_LOGINS - 1, 'alice');
    expect((await signIn('alice')).status).toBe(200);
    await failTimes(MAX_FAILED_LOGINS - 1, 'alice');
    expect((await signIn('alice')).status).toBe(200);
  });

  it('opens again after the wait, with a fresh count', async () => {
    const { user } = await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    await failTimes(MAX_FAILED_LOGINS, 'alice');
    await user.reload();
    await user.update({ lockedUntil: new Date(Date.now() - 1000) });
    await failTimes(1, 'alice');
    expect((await signIn('alice')).status).toBe(200);
  });

  it('leaves other accounts alone, and never shows the lock in the API', async () => {
    await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    await createUser({ username: 'bob', roleName: ROLE.TECHNICIAN });
    await failTimes(MAX_FAILED_LOGINS, 'alice');
    const bob = await login('bob', PASSWORD);
    const res = await bob.get('/api/v1/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user).not.toHaveProperty('failedLogins');
    expect(res.body.user).not.toHaveProperty('lockedUntil');
  });

  it('stops trying a locked directory account against the directory', async () => {
    const { user } = await createUser({ username: 'dana', roleName: ROLE.TECHNICIAN });
    await user.update({ isLocalAccount: false, passwordHash: null });
    ldap.isConfigured.mockResolvedValue(true);
    ldap.authenticate.mockRejectedValue(Object.assign(new Error('no'), { code: 'INVALID_CREDENTIALS' }));
    await failTimes(MAX_FAILED_LOGINS + 2, 'dana');
    expect(ldap.authenticate).toHaveBeenCalledTimes(MAX_FAILED_LOGINS);
  });

  it('does not count a directory that is down', async () => {
    const { user } = await createUser({ username: 'dana', roleName: ROLE.TECHNICIAN });
    await user.update({ isLocalAccount: false, passwordHash: null });
    ldap.isConfigured.mockResolvedValue(true);
    ldap.authenticate.mockRejectedValue(Object.assign(new Error('down'), { code: 'LDAP_ERROR' }));
    await failTimes(MAX_FAILED_LOGINS, 'dana');
    await user.reload();
    expect(user.failedLogins).toBe(0);
  });
});

// Counts the password checks rather than timing them.
describe('the work does not show which accounts exist', () => {
  let compare;
  beforeEach(() => { compare = jest.spyOn(bcrypt, 'compare'); });
  afterEach(() => compare.mockRestore());

  it('an unknown name costs one full password check, like a real one', async () => {
    await createUser({ username: 'alice', roleName: ROLE.TECHNICIAN });
    for (const directory of [false, true]) {
      ldap.isConfigured.mockResolvedValue(directory);
      ldap.authenticate.mockRejectedValue(Object.assign(new Error('no'), { code: 'INVALID_CREDENTIALS' }));
      for (const name of ['alice', 'nobody']) {
        compare.mockClear();
        const res = await signIn(name, 'WrongPassword!2026'); // eslint-disable-line no-await-in-loop
        expect([res.status, res.body.code]).toEqual([401, 'INVALID_CREDENTIALS']);
        expect(compare).toHaveBeenCalledTimes(1);
      }
    }
  });
});

describe('an administrator resets a password', () => {
  const NEW = 'BrandNewPhrase!2026';

  it('signs that person out everywhere and unlocks the account', async () => {
    const { user, agent: theirs } = await createUserAndLogin({ username: 'alice', roleName: ROLE.TECHNICIAN });
    const { agent: admin } = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN });
    await failTimes(MAX_FAILED_LOGINS, 'alice');

    expect((await admin.patch(`/api/v1/users/${user.id}`).send({ password: NEW })).status).toBe(200);

    expect((await theirs.get('/api/v1/auth/me')).status).toBe(401);
    expect((await admin.get('/api/v1/auth/me')).status).toBe(200);
    expect((await signIn('alice', NEW)).status).toBe(200);
  });

  it('keeps the browser where you reset your own', async () => {
    const { user, agent: here } = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN });
    const elsewhere = await login('boss', PASSWORD);
    expect((await here.patch(`/api/v1/users/${user.id}`).send({ password: NEW })).status).toBe(200);
    expect((await here.get('/api/v1/auth/me')).status).toBe(200);
    expect((await elsewhere.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('leaves sessions alone when something else changes', async () => {
    const { user, agent: theirs } = await createUserAndLogin({ username: 'alice', roleName: ROLE.TECHNICIAN });
    const { agent: admin } = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN });
    expect((await admin.patch(`/api/v1/users/${user.id}`).send({ jobTitle: 'Lead' })).status).toBe(200);
    expect((await theirs.get('/api/v1/auth/me')).status).toBe(200);
  });
});
