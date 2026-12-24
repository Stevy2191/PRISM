const request = require('supertest');
const {
  getApp, resetData, closeDb, createUser, createUserAndLogin, login, useTestAuthenticator, models, ROLE,
} = require('./helpers');
const totp = require('../../src/services/secondStep/totp');

const AUTH = '/api/v1/auth';
const PASSWORD = 'IntegrationPass!2026';

beforeEach(resetData);
afterAll(closeDb);

async function withPassword(username) {
  const agent = request.agent(getApp());
  const res = await agent.post(`${AUTH}/login`).send({ username, password: PASSWORD });
  return { agent, res };
}
const codeFor = (secret, offset = 0) => totp.codeAt(secret, totp.currentStep() + offset);

// First sign-in, all the way through.
async function setUp(username) {
  const { agent } = await withPassword(username);
  const { secret } = (await agent.post(`${AUTH}/login/authenticator`)).body;
  const done = await agent.post(`${AUTH}/login/authenticator/confirm`).send({ code: codeFor(secret, -1) });
  return { agent, secret, done };
}

it('a right password alone does not sign anyone in', async () => {
  await createUser({ username: 'sam' });
  const { agent, res } = await withPassword('sam');
  expect(res.body).toMatchObject({ secondStep: 'setup' });
  expect((await agent.get(`${AUTH}/me`)).status).toBe(401);
  expect((await agent.get('/api/v1/tickets')).status).toBe(401);
  expect((await agent.post(`${AUTH}/change-password`).send({ newPassword: 'Another-Pass!2026' })).status).toBe(401);
});

it('the first sign-in sets up an authenticator app and shows recovery codes', async () => {
  const { user } = await createUser({ username: 'sam' });
  const { agent, secret, done } = await setUp('sam');
  expect(done.status).toBe(200);
  expect(done.body.user.username).toBe('sam');
  expect(new Set(done.body.recoveryCodes).size).toBe(10);
  expect((await agent.get(`${AUTH}/me`)).status).toBe(200);

  const stored = await models.UserSecondStep.findByPk(user.id);
  expect(stored.totpSecret).not.toContain(secret);
  const codes = await models.UserRecoveryCode.findAll({ where: { userId: user.id } });
  expect(JSON.stringify(codes)).not.toContain(done.body.recoveryCodes[0]);

  const next = await withPassword('sam');
  expect(next.res.body).toMatchObject({ secondStep: 'code' });
  const signedIn = await next.agent.post(`${AUTH}/login/second-step`).send({ code: codeFor(secret) });
  expect(signedIn.status).toBe(200);
  expect((await next.agent.get(`${AUTH}/me`)).status).toBe(200);
});

it('a wrong code during setup saves nothing', async () => {
  await createUser({ username: 'sam' });
  const { agent } = await withPassword('sam');
  await agent.post(`${AUTH}/login/authenticator`);
  const res = await agent.post(`${AUTH}/login/authenticator/confirm`).send({ code: 'nope' });
  expect(res.body.code).toBe('WRONG_CODE');
  expect(await models.UserSecondStep.count()).toBe(0);
});

it('a password alone cannot replace a second step that exists', async () => {
  await createUser({ username: 'sam' });
  await setUp('sam');
  const { agent } = await withPassword('sam');
  expect((await agent.post(`${AUTH}/login/authenticator`)).status).toBe(409);
  expect((await agent.post(`${AUTH}/login/authenticator/confirm`).send({ code: '123456' })).status).toBe(409);
});

it('each code works once', async () => {
  await createUser({ username: 'sam' });
  const code = await useTestAuthenticator('sam');
  const first = await withPassword('sam');
  expect((await first.agent.post(`${AUTH}/login/second-step`).send({ code })).status).toBe(200);
  const second = await withPassword('sam');
  expect((await second.agent.post(`${AUTH}/login/second-step`).send({ code })).body.code).toBe('WRONG_CODE');
});

it('each recovery code works once, however it is typed', async () => {
  await createUser({ username: 'sam' });
  const { done } = await setUp('sam');
  const recoveryCode = done.body.recoveryCodes[0].toLowerCase().replace('-', ' ');
  const first = await withPassword('sam');
  expect((await first.agent.post(`${AUTH}/login/second-step`).send({ recoveryCode })).status).toBe(200);
  expect((await first.agent.get(`${AUTH}/second-step`)).body).toMatchObject({ recoveryCodesLeft: 9, byProvider: false });
  const second = await withPassword('sam');
  expect((await second.agent.post(`${AUTH}/login/second-step`).send({ recoveryCode })).body.code).toBe('WRONG_CODE');
});

it('five wrong codes lock the second step, even against a right one', async () => {
  const { user } = await createUser({ username: 'sam' });
  const code = await useTestAuthenticator('sam');
  const { agent } = await withPassword('sam');
  // All at once: none may slip past the count.
  const tries = await Promise.all(Array.from({ length: 8 }, () => agent.post(`${AUTH}/login/second-step`).send({ code: 'wrong' })));
  expect(tries.map((r) => r.status).sort()).toEqual([400, 400, 400, 400, 400, 429, 429, 429]);
  expect((await agent.post(`${AUTH}/login/second-step`).send({ code })).body.code).toBe('SECOND_STEP_LOCKED');
  expect(await models.AuditLog.count({ where: { action: 'auth.second_step_lockout', entityId: user.id } })).toBeGreaterThan(0);

  await models.UserSecondStep.update({ lockedUntil: new Date(Date.now() - 1000) }, { where: { userId: user.id } });
  expect((await agent.post(`${AUTH}/login/second-step`).send({ code })).status).toBe(200);
});

it('a sign-in left at the second step ends after ten minutes', async () => {
  await createUser({ username: 'sam' });
  const code = await useTestAuthenticator('sam');
  const { agent } = await withPassword('sam');
  const later = Date.now() + 11 * 60 * 1000;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
  try {
    expect((await agent.post(`${AUTH}/login/second-step`).send({ code })).body.code).toBe('SIGN_IN_ENDED');
  } finally {
    clock.mockRestore();
  }
});

it('a session from before the second step existed signs in again', async () => {
  const { agent } = await createUserAndLogin({ username: 'sam' });
  await models.sequelize.query("UPDATE Sessions SET data = JSON_REMOVE(data, '$.secondStep')");
  expect((await agent.get(`${AUTH}/me`)).status).toBe(401);
});

describe('your own second step', () => {
  it('changes need a code entered in the last few minutes', async () => {
    const { agent } = await createUserAndLogin({ username: 'sam' });
    const later = Date.now() + 6 * 60 * 1000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
    try {
      expect((await agent.post(`${AUTH}/second-step/recovery-codes`)).body.code).toBe('CONFIRM_SECOND_STEP');
      expect((await agent.post(`${AUTH}/second-step/authenticator`)).body.code).toBe('CONFIRM_SECOND_STEP');
      const code = await useTestAuthenticator('sam');
      expect((await agent.post(`${AUTH}/second-step/confirm`).send({ code })).status).toBe(200);
      const res = await agent.post(`${AUTH}/second-step/recovery-codes`);
      expect(res.body.recoveryCodes).toHaveLength(10);
    } finally {
      clock.mockRestore();
    }
  });

  it('replacing the authenticator app ends the old one and other sessions', async () => {
    const { agent } = await createUserAndLogin({ username: 'sam' });
    const other = await login('sam', PASSWORD);
    const { secret } = (await agent.post(`${AUTH}/second-step/authenticator`)).body;
    expect((await agent.post(`${AUTH}/second-step/authenticator/confirm`).send({ code: codeFor(secret) })).status).toBe(200);
    expect((await other.get(`${AUTH}/me`)).status).toBe(401);
    expect((await agent.get(`${AUTH}/me`)).status).toBe(200);
  });

  it('keeps the second step through a password change', async () => {
    const { agent } = await createUserAndLogin({ username: 'sam' });
    expect((await agent.post(`${AUTH}/change-password`).send({ currentPassword: PASSWORD, newPassword: 'Another-Pass!2026' })).status).toBe(200);
    expect((await agent.get(`${AUTH}/me`)).status).toBe(200);
  });
});

describe('resetting a lost second step', () => {
  it('signs the person out and has them set up a new one', async () => {
    const admin = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN, legacyRole: 'admin', ownerLevel: 'owner' });
    const sam = await createUserAndLogin({ username: 'sam' });
    expect((await admin.agent.delete(`/api/v1/users/${sam.user.id}/second-step`)).status).toBe(200);
    expect((await sam.agent.get(`${AUTH}/me`)).status).toBe(401);
    expect((await withPassword('sam')).res.body).toMatchObject({ secondStep: 'setup' });
    expect(await models.AuditLog.count({ where: { action: 'user.second_step_reset', entityId: sam.user.id } })).toBe(1);
  });

  it('needs the edit-users permission, and an owner for an administrator', async () => {
    const owner = await createUserAndLogin({ username: 'boss', roleName: ROLE.ADMIN, legacyRole: 'admin', ownerLevel: 'owner' });
    const admin = await createUserAndLogin({ username: 'admin2', roleName: ROLE.ADMIN, legacyRole: 'admin' });
    const reader = await createUserAndLogin({ username: 'sam' });
    expect((await reader.agent.delete(`/api/v1/users/${admin.user.id}/second-step`)).status).toBe(403);
    expect((await admin.agent.delete(`/api/v1/users/${owner.user.id}/second-step`)).status).toBe(403);
    expect((await owner.agent.delete(`/api/v1/users/${owner.user.id}/second-step`)).status).toBe(400);
  });
});
