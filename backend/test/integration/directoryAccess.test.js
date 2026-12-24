// Who can sign in with Active Directory: people and groups on the list, and
// administrators approving group members. Against an LDAP server
// (fakeDirectory), so the searches themselves are tested too.
jest.mock('../../src/services/emailSender', () => ({
  ...jest.requireActual('../../src/services/emailSender'), sendMail: jest.fn(async () => {}), isSmtpConfigured: jest.fn(() => true),
}));
const request = require('supertest');
const { sendMail, isSmtpConfigured } = require('../../src/services/emailSender');
const { encryptToken } = require('../../src/utils/tokenCrypto');
const { newApiKey, resolveApiKey } = require('../../src/services/apiKeys');
const directoryAccess = require('../../src/services/directoryAccess');
const ldap = require('../../src/config/ldap');
const {
  getApp, createUser, createUserAndLogin, login, resetData, closeDb, roleIdByName, models, sequelize, ROLE,
} = require('./helpers');
const { FakeDirectory, BASE } = require('./fakeDirectory');

const PASSWORD = 'Directory!2026';
const LIST = '/api/v1/settings/directory-access';
const WAITING = '/api/v1/users/waiting';
const { User, DirectoryAllowed, DirectoryRequest, SystemSettings } = models;

let dir;
let port;
let owner;
let staff; // the group on most lists
let technician;
const connect = async (values) => {
  for (const [key, value] of Object.entries(values)) await SystemSettings.upsert({ key, value }); // eslint-disable-line no-await-in-loop
};

beforeEach(async () => {
  await resetData();
  dir = new FakeDirectory();
  port = await dir.start();
  await connect({
    'ldap.host': '127.0.0.1', 'ldap.port': String(port), 'ldap.useSSL': 'false', 'ldap.baseDN': BASE, 'ldap.bindDN': 'CN=svc', 'ldap.bindPassword': encryptToken('right'),
  });
  sendMail.mockClear();
  isSmtpConfigured.mockReturnValue(true);
  owner = await createUserAndLogin({ username: 'owner', roleName: ROLE.ADMIN, legacyRole: 'admin', ownerLevel: 'owner' });
  technician = await roleIdByName(ROLE.TECHNICIAN);
  staff = dir.group('PRISM Staff');
});
afterEach(() => dir.stop());
afterAll(async () => {
  await sequelize.query("DELETE FROM SystemSettings WHERE `key` LIKE 'ldap.%'");
  await closeDb();
});

const signIn = (username, password = PASSWORD) => request(getApp()).post('/api/v1/auth/login').send({ username, password });
const result = async (username, password) => { const r = await signIn(username, password); return r.status === 200 ? 'in' : r.body.code; };
const add = (...items) => owner.agent.post(LIST).send({ items });
const allow = async (...entries) => {
  const res = await add(...entries.map((e) => ({ guid: e.guid, roleId: technician })));
  expect(res.body).toMatchObject({ inUse: true });
  return res.body.entries;
};
// An account from before the list existed.
const existingAccount = async (username) => {
  const { user } = await createUser({ username, roleName: ROLE.TECHNICIAN });
  return user.update({ isLocalAccount: false, passwordHash: null });
};

describe('before anyone is on the list', () => {
  it('existing accounts keep working and nobody new gets one', async () => {
    dir.person('dana'); dir.person('eve');
    await existingAccount('dana');
    expect(await result('dana')).toBe('in');
    expect(await result('eve')).toBe('DIRECTORY_NO_ACCESS');
    expect(await result('eve', 'wrong')).toBe('INVALID_CREDENTIALS');
    expect(await User.count({ where: { username: 'eve' } })).toBe(0);
    expect((await owner.agent.get(LIST)).body).toMatchObject({ configured: true, inUse: false, entries: [], existing: ['dana'] });
  });
});

describe('people on the list', () => {
  it('sign in at once with the role and department chosen, and nobody else does', async () => {
    const jordan = dir.person('jlee', { name: 'Jordan Lee' }); dir.person('eve');
    const it = await models.Department.create({ name: 'IT', companyId: (await models.Company.findOne({ where: { isInternal: true } })).id });
    const res = await add({ guid: jordan.guid, roleId: technician, departmentId: it.id });
    expect(res.body.entries).toEqual([expect.objectContaining({ kind: 'person', name: 'Jordan Lee', username: 'jlee', role: ROLE.TECHNICIAN })]);
    expect(await User.findOne({ where: { username: 'jlee' } })).toMatchObject({
      displayName: 'Jordan Lee', email: 'jlee@corp.example', roleId: technician, departmentId: it.id, isLocalAccount: false, role: 'technician',
    });
    expect(await result('jlee')).toBe('in');
    expect(await result('eve')).toBe('DIRECTORY_NO_ACCESS');
  });

  it('keep their account when renamed, and a new person with the old username does not get it', async () => {
    const jordan = dir.person('jlee', { name: 'Jordan Lee' });
    await allow(jordan);
    const { id } = await User.findOne({ where: { username: 'jlee' } });
    jordan.attributes.sAMAccountName = 'jsmith';
    dir.person('jlee', { name: 'Jamie Lee' });
    expect(await result('jlee')).toBe('DIRECTORY_NO_ACCESS');
    expect(await result('jsmith')).toBe('in');
    expect((await User.findByPk(id)).username).toBe('jsmith');
  });

  it('keep the role of an account they already have', async () => {
    const dana = dir.person('dana');
    const user = await existingAccount('dana');
    await add({ guid: dana.guid });
    expect((await DirectoryAllowed.findOne()).userId).toBe(user.id);
    expect(await result('dana')).toBe('in');
  });

  it('refuses a local account\'s username, a missing role, a repeat and someone unknown, and adds nothing', async () => {
    const twin = dir.person('owner'); const sam = dir.person('sam');
    expect((await add({ guid: sam.guid, roleId: technician }, { guid: twin.guid, roleId: technician })).body.code).toBe('LOCAL_ACCOUNT_CONFLICT');
    expect((await add({ guid: sam.guid })).body.message).toBe('Choose a role');
    expect((await add({ guid: 'a'.repeat(32), roleId: technician })).status).toBe(400);
    expect((await add({ guid: '*' })).status).toBe(400);
    expect(await User.count()).toBe(1);
    expect((await owner.agent.get(LIST)).body).toMatchObject({ inUse: false, entries: [] });
    await allow(sam);
    expect((await add({ guid: sam.guid })).body.code).toBe('ALREADY_LISTED');
  });

  it('a removed person is signed out and stays out, also when the list is empty again', async () => {
    const jordan = dir.person('jlee');
    const [entry] = await allow(jordan);
    const user = await User.findOne({ where: { username: 'jlee' } });
    const agent = await login('jlee', PASSWORD);
    const k = newApiKey();
    await models.ApiKey.create({ name: 'x', userId: user.id, lookupHash: k.lookupHash, prefix: k.prefix });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);

    const res = await owner.agent.delete(`${LIST}/${entry.id}`);
    expect(res.body).toMatchObject({ inUse: true, entries: [] });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect(await resolveApiKey(k.plaintext)).toBeNull();
    expect(await result('jlee')).toBe('DIRECTORY_NO_ACCESS');
  });
});

describe('group members', () => {
  it('wait for approval once, also through a group in the group', async () => {
    const inner = dir.group('Équipe (Network)', { memberOf: [staff] });
    dir.person('casey', { name: 'Casey Morgan', memberOf: [inner] });
    await allow(staff);
    const first = await signIn('casey');
    expect(first.status).toBe(403);
    expect(first.body).toMatchObject({ code: 'DIRECTORY_WAITING', message: expect.stringContaining('get an email') });
    expect(await result('casey')).toBe('DIRECTORY_WAITING');
    expect(await User.count({ where: { username: 'casey' } })).toBe(0);
    expect(await models.Notification.findAll()).toEqual([expect.objectContaining({ userId: owner.user.id, type: 'account_waiting', message: 'Casey Morgan is waiting for a PRISM account' })]);

    const { waiting } = (await owner.agent.get(WAITING)).body;
    expect(waiting).toEqual([expect.objectContaining({ username: 'casey', displayName: 'Casey Morgan', email: 'casey@corp.example' })]);
    const approved = await owner.agent.post(`${WAITING}/${waiting[0].id}/approve`).send({ roleId: technician });
    expect(approved.status).toBe(201);
    expect(approved.body.emailed).toBe(true);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: ['casey@corp.example'], subject: 'You can now sign in to PRISM' }));
    expect(await result('casey')).toBe('in');
    expect((await owner.agent.post(`${WAITING}/${waiting[0].id}/approve`).send({ roleId: technician })).status).toBe(404);
  });

  it('do not get promised an email that will not come', async () => {
    isSmtpConfigured.mockReturnValue(false);
    dir.person('casey', { memberOf: [staff] });
    await allow(staff);
    expect((await signIn('casey')).body.message).not.toMatch(/email/);
    const { waiting } = (await owner.agent.get(WAITING)).body;
    expect((await owner.agent.post(`${WAITING}/${waiting[0].id}/approve`).send({ roleId: technician })).body.emailed).toBe(false);
  });

  it('stay out when declined, until an Owner adds them', async () => {
    const devon = dir.person('devon', { memberOf: [staff] });
    await allow(staff);
    await signIn('devon');
    const { id } = await DirectoryRequest.findOne();
    expect((await owner.agent.post(`${WAITING}/${id}/decline`)).status).toBe(200);
    expect(await result('devon')).toBe('DIRECTORY_NO_ACCESS');
    expect((await owner.agent.get(WAITING)).body.waiting).toEqual([]);
    expect((await owner.agent.post(`${WAITING}/${id}/approve`).send({ roleId: technician })).status).toBe(404);
    await allow(devon);
    expect(await result('devon')).toBe('in');
  });

  it('lose access when they leave the group, at the next sign-in and with a passkey', async () => {
    const dana = dir.person('dana', { memberOf: [staff] });
    const user = await existingAccount('dana');
    await allow(staff);
    expect(await result('dana')).toBe('in');
    await directoryAccess.assertMayComeIn(user);
    dana.memberOf = [];
    expect(await result('dana')).toBe('DIRECTORY_NO_ACCESS');
    await expect(directoryAccess.assertMayComeIn(user)).rejects.toMatchObject({ code: 'DIRECTORY_NO_ACCESS' });
  });

  it('the group is followed when it is renamed or moved', async () => {
    const dana = dir.person('dana', { memberOf: [staff] });
    await existingAccount('dana');
    await allow(staff);
    staff.dn = `CN=Renamed,OU=Elsewhere,${BASE}`;
    dana.memberOf = [staff.dn];
    expect(await result('dana')).toBe('in');
  });

  it('are signed out when the group is removed, except people listed themselves', async () => {
    const dana = dir.person('dana', { memberOf: [staff] }); dir.person('eli', { memberOf: [staff] });
    await existingAccount('dana'); await existingAccount('eli');
    const entries = await allow(staff, dana);
    const [danas, elis] = [await login('dana', PASSWORD), await login('eli', PASSWORD)];
    await owner.agent.delete(`${LIST}/${entries.find((e) => e.kind === 'group').id}`);
    expect((await danas.get('/api/v1/auth/me')).status).toBe(200);
    expect((await elis.get('/api/v1/auth/me')).status).toBe(401);
  });
});

it('turning the list on signs out existing accounts it leaves out, but not single sign-on ones', async () => {
  dir.person('dana'); const sam = dir.person('sam');
  await existingAccount('dana');
  const agent = await login('dana', PASSWORD);
  const provider = await models.SsoProvider.create({ slug: 'idp', name: 'IdP', protocol: 'oidc' });
  const viaSso = await existingAccount('maria');
  await models.SsoIdentity.create({ providerId: provider.id, subject: 's', userId: viaSso.id });
  const k = newApiKey();
  await models.ApiKey.create({ name: 'x', userId: viaSso.id, lookupHash: k.lookupHash, prefix: k.prefix });
  expect((await owner.agent.get(LIST)).body.existing).toEqual(['dana']); // the directory's name, since the sign-in
  await allow(sam);
  expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  expect(await resolveApiKey(k.plaintext)).not.toBeNull();
});

it('an Owner on a directory account can\'t lock themselves out', async () => {
  const boss = dir.person('boss'); const sam = dir.person('sam');
  const { user } = await createUser({ username: 'boss', roleName: ROLE.ADMIN, legacyRole: 'admin', ownerLevel: 'secondary' });
  await user.update({ isLocalAccount: false, passwordHash: null });
  const agent = await login('boss', PASSWORD);
  const post = (...items) => agent.post(LIST).send({ items });
  expect((await post({ guid: sam.guid, roleId: technician })).body.code).toBe('WOULD_LOCK_YOU_OUT');
  expect(await User.count({ where: { username: 'sam' } })).toBe(0);
  const { entries } = (await post({ guid: boss.guid }, { guid: sam.guid, roleId: technician })).body;
  expect((await agent.delete(`${LIST}/${entries.find((e) => e.username === 'boss').id}`)).body.code).toBe('WOULD_LOCK_YOU_OUT');
  expect((await agent.delete(`${LIST}/${entries.find((e) => e.username === 'sam').id}`)).status).toBe(200);
});

it('searches people and groups, leaving out disabled accounts', async () => {
  dir.person('srivera', { name: 'Sam (Network) Rivera' });
  dir.person('old', { name: 'Old Network', disabled: true });
  dir.group('Network Team');
  dir.person('nina', { memberOf: [staff] }); dir.person('omar', { memberOf: [staff] });
  const search = async (q) => (await owner.agent.get(`${LIST}/search`).query({ q })).body.results;
  expect(await search('network')).toEqual([
    expect.objectContaining({ kind: 'group', name: 'Network Team', path: 'CORP › Groups › IT', members: 0, listed: false }),
    expect.objectContaining({ kind: 'person', name: 'Sam (Network) Rivera', username: 'srivera', account: null }),
  ]);
  expect(await search('(network)')).toHaveLength(1);
  expect(await search('**')).toEqual([]);
  const [entry] = await allow(staff);
  expect((await search('prism'))[0]).toMatchObject({ members: 2, listed: true });
  expect((await owner.agent.get(`${LIST}/group-sizes`)).body.sizes).toEqual({ [entry.id]: 2 });
});

it('says so when the directory can\'t be reached, and lets nobody in', async () => {
  dir.person('dana', { memberOf: [staff] });
  const user = await existingAccount('dana');
  await allow(staff);
  await connect({ 'ldap.port': '1' });
  expect((await signIn('dana')).status).toBe(502);
  await expect(directoryAccess.assertMayComeIn(user)).rejects.toMatchObject({ status: 502 });
  expect((await owner.agent.get(`${LIST}/search`).query({ q: 'dana' })).status).toBe(502);
  expect((await owner.agent.get(LIST)).status).toBe(200);
});

it('only an Owner changes the list; approving needs both permissions and a role the approver may give', async () => {
  const sam = dir.person('sam'); dir.person('casey', { memberOf: [staff] });
  await allow(staff);
  await signIn('casey');
  const { id } = await DirectoryRequest.findOne();
  const admin = await createUserAndLogin({ username: 'admin2', roleName: ROLE.ADMIN, legacyRole: 'admin' });
  const tech = await createUserAndLogin({ username: 'tech', roleName: ROLE.TECHNICIAN });
  expect((await admin.agent.get(LIST)).status).toBe(403);
  expect((await admin.agent.post(LIST).send({ items: [{ guid: sam.guid, roleId: technician }] })).status).toBe(403);
  expect((await tech.agent.get(WAITING)).status).toBe(403);
  expect((await tech.agent.post(`${WAITING}/${id}/approve`).send({ roleId: technician })).status).toBe(403);
  const top = await roleIdByName(ROLE.ADMIN);
  expect((await admin.agent.post(`${WAITING}/${id}/approve`).send({ roleId: top })).status).toBe(403);
  expect((await admin.agent.post(`${WAITING}/${id}/approve`).send({ roleId: technician })).status).toBe(201);
});

it('someone without a role opens nothing', async () => {
  const { user, agent } = await createUserAndLogin({ username: 'nobody', roleName: ROLE.TECHNICIAN });
  expect((await agent.get('/api/v1/auth/me')).body.user.hasAccess).toBe(true);
  await models.UserRole.destroy({ where: { userId: user.id } });
  await user.update({ roleId: null });
  require('../../src/services/permissionService').invalidateUserPermissions(user.id); // eslint-disable-line global-require
  expect((await agent.get('/api/v1/auth/me')).body.user.hasAccess).toBe(false);
  for (const path of ['users/directory', 'users/assignable', 'departments', 'teams']) {
    const res = await agent.get(`/api/v1/${path}`); // eslint-disable-line no-await-in-loop
    expect([path, res.status, res.body.code]).toEqual([path, 403, 'NO_ROLE']);
  }
});

it('names a group\'s place in the directory', () => {
  expect(ldap.pathOf('CN=A\\, B,OU=IT,OU=Groups,DC=corp,DC=example')).toBe('CORP › Groups › IT');
});
