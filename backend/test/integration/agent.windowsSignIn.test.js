const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Sequelize = require('sequelize');

jest.mock('../../src/config/ldap', () => ({
  ...jest.requireActual('../../src/config/ldap'),
  isConfigured: jest.fn(async () => true),
  findByServiceName: jest.fn(async () => []),
}));

const {
  resetData, closeDb, models, getApp, sequelize,
} = require('./helpers');
const { API, expectOk, makeTech, makeWorld } = require('./fixtures');
const { resetRateLimits } = require('../../src/middleware/rateLimit');
const { findByServiceName } = require('../../src/config/ldap');
const { getInternalCompanyId } = require('../../src/services/companyService');
const { processEnabledUser } = require('../../src/services/adContactSync');
const { readKeytab } = require('../../src/services/agent/keytab');
const { decryptToken } = require('../../src/utils/tokenCrypto');
const { enrollDevice } = require('./agentClient');
const migration = require('../../migrations/20260101000124-contact-ad-username');

// Confirming someone by their Windows sign-in, against a real throwaway
// Kerberos server in place of Active Directory. CI installs one; elsewhere
// (`apt install krb5-kdc krb5-admin-server krb5-user`) those tests are skipped.
const which = (cmd) => ['/usr/sbin', '/usr/bin', '/sbin'].map((d) => path.join(d, cmd)).find((f) => fs.existsSync(f));
const KDC = which('krb5kdc');
const withKdc = KDC && which('kadmin.local') ? it : it.skip;
if (process.env.CI && !KDC) throw new Error('CI must install krb5-kdc for these tests');

const TRAY = '/api/v1/agent/v1/tray';
const SETTINGS = `${API}/settings/windows-sign-in`;
const PORT = 20000 + (process.pid % 20000);
let dir;
let kdc;
let env;
let w;
let companyId;
let device;
let assetId;
let publicUrl;
const a = () => w.admin.agent;
const sh = (cmd, args, input) => execFileSync(which(cmd), args, { env, input, stdio: ['pipe', 'pipe', 'pipe'] });
const keyFile = (name) => fs.readFileSync(path.join(dir, `${name}.keytab`)).toString('base64');
const homeOf = async (account, dev = device) => (await dev.get(`${TRAY}/home?account=${encodeURIComponent(account)}`)).body;
const prove = (account, ticket, dev = device) => dev.post(`${TRAY}/windows`, { account, ticket });
const person = (name, adUsername, extra = {}) => models.Contact.create({
  firstName: name, displayName: name, email: `${name.toLowerCase()}@mail.test`, companyId, adSynced: true, adUsername, ...extra,
});

// What Windows hands the app: a ticket from `user` for a service.
async function ticketFrom(user, host = 'prism.corp.test') {
  const cc = path.join(dir, `cc-${user.replace(/\W/g, '_')}`);
  sh('kinit', ['-c', `FILE:${cc}`, user], 'pw-Test-123\n');
  // In a program of its own: the library reads the environment.
  const get = `const k = require('kerberos'); k.initializeClient('HTTP@${host}', { mechOID: k.GSS_MECH_OID_KRB5 })
    .then(async (c) => { await c.step(''); process.stdout.write(c.response); });`;
  return execFileSync(process.execPath, ['-e', get], { env: { ...env, NODE_OPTIONS: '', KRB5CCNAME: `FILE:${cc}` }, cwd: __dirname }).toString();
}

beforeAll(async () => {
  publicUrl = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = 'https://prism.corp.test:8443';
  if (!KDC) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-kdc-'));
  const realm = (name, body) => ` ${name} = {\n${body.map((l) => `  ${l}\n`).join('')} }\n`;
  fs.writeFileSync(path.join(dir, 'krb5.conf'), `[libdefaults]\n default_realm = CORP.TEST\n dns_lookup_kdc = false\n dns_lookup_realm = false\n rdns = false\n dns_canonicalize_hostname = false\n[realms]\n${realm('CORP.TEST', [`kdc = 127.0.0.1:${PORT}`])}`);
  fs.writeFileSync(path.join(dir, 'kdc.conf'), `[kdcdefaults]\n kdc_listen = 127.0.0.1:${PORT}\n kdc_tcp_listen = 127.0.0.1:${PORT}\n[realms]\n${realm('CORP.TEST', [`database_name = ${dir}/db`, `key_stash_file = ${dir}/stash`, `acl_file = ${dir}/acl`, 'supported_enctypes = aes256-cts-hmac-sha1-96:normal'])}`);
  env = { ...process.env, KRB5_CONFIG: path.join(dir, 'krb5.conf'), KRB5_KDC_PROFILE: path.join(dir, 'kdc.conf') };
  sh('kdb5_util', ['create', '-s', '-r', 'CORP.TEST', '-P', 'throwaway']);
  const admin = (q) => sh('kadmin.local', ['-q', q]);
  ['jlee', 'sam', 'host/pc1.corp.test'].forEach((p) => admin(`addprinc -pw pw-Test-123 ${p}`));
  ['prism', 'files'].forEach((h) => { admin(`addprinc -randkey HTTP/${h}.corp.test`); admin(`ktadd -k ${dir}/${h}.keytab HTTP/${h}.corp.test`); });
  admin(`ktadd -k ${dir}/both.keytab HTTP/files.corp.test`);
  admin(`ktadd -norandkey -k ${dir}/both.keytab HTTP/prism.corp.test`);
  admin('addprinc -randkey -e arcfour-hmac:normal HTTP/old.corp.test');
  admin(`ktadd -norandkey -k ${dir}/old.keytab HTTP/old.corp.test`);
  kdc = spawn(KDC, ['-n'], { env, stdio: 'ignore' });
  for (let i = 0; i < 50; i += 1) {
    try { sh('kinit', ['-c', `FILE:${dir}/cc-ready`, 'jlee'], 'pw-Test-123\n'); break; } catch { await new Promise((r) => { setTimeout(r, 100); }); } // eslint-disable-line no-await-in-loop
  }
}, 60000);
beforeEach(async () => {
  await resetData();
  await models.SystemSettings.destroy({ where: { key: ['windowsSignIn.keyFile', 'windowsSignIn.info'] } });
  resetRateLimits();
  findByServiceName.mockReset().mockResolvedValue([]);
  w = await makeWorld();
  companyId = await getInternalCompanyId();
  const key = expectOk(await a().post(`${API}/companies/${companyId}/agent-keys`).send({ name: 'GPO', expiresAt: null }), 201);
  device = await enrollDevice(getApp(), key.secret);
  ({ assetId } = await models.Device.findByPk(device.deviceId));
});
afterAll(async () => {
  if (kdc) kdc.kill();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  if (publicUrl === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = publicUrl;
  await closeDb();
});

withKdc('the person signed in to a domain computer is confirmed with nothing to do', async () => {
  await person('Jordan', 'JLee');
  expect((await homeOf('CORP\\jlee')).windows).toBe(false); // not set up yet
  expectOk(await a().put(SETTINGS).send({ keyFile: keyFile('prism') }));
  expect(await homeOf('CORP\\jlee')).toMatchObject({ matched: false, windows: true });

  // Their email isn't their sign-in name, and that doesn't matter.
  const res = await prove('CORP\\jlee', await ticketFrom('jlee'));
  expect([res.status, res.body]).toEqual([200, { confirmed: true }]);
  expect(await homeOf('CORP\\jlee')).toMatchObject({ matched: true, confirm: null, windows: false });
  expect((await a().get(`${API}/assets/${assetId}/device`)).body.device.people)
    .toMatchObject([{ account: 'corp\\jlee', contact: { displayName: 'Jordan' }, confirmedVia: 'windows' }]);
  expect(await models.AssetActivity.count({ where: { assetId, action: 'agent_person_confirmed' } })).toBe(1);
  // Nothing is left behind.
  expect(fs.readdirSync('/dev/shm').filter((f) => f.startsWith('prism-'))).toEqual([]);
});

withKdc('only a fresh ticket for PRISM, from that very person, counts', async () => {
  await person('Jordan', 'jlee');
  await person('Sam', 'sam');
  await person('Computer', 'host');
  expectOk(await a().put(SETTINGS).send({ keyFile: keyFile('prism') }));
  const refused = async (account, ticket) => {
    const res = await prove(account, ticket);
    expect([res.status, res.body.code]).toEqual([400, 'SIGN_IN_NOT_PROVEN']);
  };
  await refused('CORP\\jlee', await ticketFrom('sam')); // someone else's
  await refused('CORP\\jlee', await ticketFrom('jlee', 'files.corp.test')); // for another service
  await refused('CORP\\host', await ticketFrom('host/pc1.corp.test')); // not a person
  await refused('CORP\\jlee', 'AAAA');
  await refused('CORP\\jlee', '');
  await refused('CORP\\jlee', { a: 1 });
  const t = await ticketFrom('sam');
  expect((await prove('CORP\\sam', t)).status).toBe(200);
  await models.AgentUserLink.destroy({ where: {} });
  await refused('CORP\\sam', t); // used before
  expect(await models.AgentUserLink.count()).toBe(0);
});

withKdc('the contact must be an active one from the directory, in this company, with exactly that name', async () => {
  expectOk(await a().put(SETTINGS).send({ keyFile: keyFile('prism') }));
  const contact = await person('Jordan', 'jlee', { status: 'inactive' });
  const status = async () => (await prove('CORP\\jlee', await ticketFrom('jlee'))).status;
  expect(await status()).toBe(400);
  await contact.update({ status: 'active', adSynced: false });
  expect(await status()).toBe(400);
  await contact.update({ adSynced: true, adUsername: 'jlée' });
  expect(await status()).toBe(400);
  await contact.update({ adUsername: 'jlee' });
  const two = await person('Double', 'jlee');
  expect(await status()).toBe(400);
  await two.destroy();
  expect(await status()).toBe(200);
});

withKdc('the key file: checked, kept encrypted, never sent back, Owners only', async () => {
  const put = (keys) => a().put(SETTINGS).send({ keyFile: keys });
  const bad = async (keys, says) => {
    const res = await put(keys);
    expect([res.status, res.body.code]).toEqual([400, 'KEY_FILE_INVALID']);
    expect(res.body.message).toMatch(says);
  };
  await bad(Buffer.from('hello there').toString('base64'), /isn't a key file/);
  await bad(keyFile('files'), /is for HTTP\/files\.corp\.test\. It must be for HTTP\/prism\.corp\.test only/);
  await bad(keyFile('both'), /must be for HTTP\/prism\.corp\.test only/);
  await bad(Buffer.from(keyFile('prism'), 'base64').subarray(0, 40).toString('base64'), /isn't a key file/);
  expect(readKeytab(Buffer.from(keyFile('old'), 'base64'))[0].aes).toBe(false);
  expect((await a().get(SETTINGS)).body).toMatchObject({ configured: false, serviceName: 'HTTP/prism.corp.test' });

  const saved = expectOk(await put(keyFile('prism')));
  expect(saved).toMatchObject({ configured: true, serviceName: 'HTTP/prism.corp.test', realm: 'CORP.TEST' });
  expect(JSON.stringify([saved, (await a().get(`${API}/settings`)).body])).not.toContain(keyFile('prism').slice(10, 60));
  const row = (await models.SystemSettings.findByPk('windowsSignIn.keyFile')).value;
  expect(row).not.toContain(keyFile('prism').slice(0, 40));
  expect(decryptToken(row)).toBe(keyFile('prism'));

  expectOk(await a().delete(SETTINGS));
  expect((await homeOf('CORP\\jlee')).windows).toBe(false);
  expect(await models.SystemSettings.findByPk('windowsSignIn.keyFile')).toBeNull();
});

withKdc('Test says what is wrong, in words', async () => {
  const run = async () => expectOk(await a().post(`${SETTINGS}/test`));
  expect(await run()).toMatchObject({ success: false, message: 'Add the key file first.' });
  expectOk(await a().put(SETTINGS).send({ keyFile: keyFile('prism') }));
  const [{ kvno }] = readKeytab(Buffer.from(keyFile('prism'), 'base64'));
  expect((await run()).message).toMatch(/No account in Active Directory/);
  findByServiceName.mockResolvedValue([{ username: 'svc-prism', kvno: String(kvno + 1), disabled: false }]);
  expect((await run()).message).toMatch(/password of svc-prism has changed/);
  findByServiceName.mockResolvedValue([{ username: 'svc-prism', kvno: String(kvno), disabled: true }]);
  expect((await run()).message).toMatch(/disabled/);
  findByServiceName.mockResolvedValue([{ username: 'svc-prism', kvno: String(kvno), disabled: false }]);
  expect(await run()).toMatchObject({ success: false, message: expect.stringMatching(/sync contacts once/) });
  await person('Jordan', 'jlee');
  expect(await run()).toMatchObject({ success: true, account: 'svc-prism' });
  expect(findByServiceName).toHaveBeenLastCalledWith('HTTP/prism.corp.test');
});

it('only an Owner reads or changes it', async () => {
  const tech = await makeTech('tech', w.deptA.id);
  const anon = require('supertest')(getApp());
  expect((await anon.get(SETTINGS)).status).toBe(401);
  expect((await tech.agent.get(SETTINGS)).status).toBe(403);
  expect((await tech.agent.put(SETTINGS).send({ keyFile: 'AAAA' })).status).toBe(403);
  expect((await tech.agent.delete(SETTINGS)).status).toBe(403);
});

it('the directory sync records the Windows user name', async () => {
  const entry = { attributes: [['givenName', 'Jordan'], ['sn', 'Lee'], ['mail', 'jordan.lee@corp.test'], ['sAMAccountName', 'jlee']].map(([type, v]) => ({ type, values: [v] })) };
  const config = { firstNameAttr: 'givenName', lastNameAttr: 'sn', emailAttr: 'mail', displayNameAttr: 'displayName', usernameAttr: 'userPrincipalName', phoneAttr: 'telephoneNumber' };
  const id = await processEnabledUser(entry, new Map(), { contactsCreated: 0, contactsUpdated: 0 }, config);
  expect((await models.Contact.findByPk(id)).adUsername).toBe('jlee');
  entry.attributes[3].values = ['jordanl'];
  await processEnabledUser(entry, new Map(), { contactsCreated: 0, contactsUpdated: 0 }, config);
  expect((await models.Contact.findByPk(id)).adUsername).toBe('jordanl');
});

it('migration 124 down and up', async () => {
  const qi = sequelize.getQueryInterface();
  await migration.down(qi, Sequelize);
  try {
    expect((await qi.describeTable('Contacts')).adUsername).toBeUndefined();
  } finally {
    await migration.up(qi, Sequelize);
  }
  await migration.up(qi, Sequelize);
  expect((await qi.describeTable('Contacts')).adUsername).toBeDefined();
});
