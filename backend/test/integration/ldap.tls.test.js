// Directory sign-in is encrypted by default and checks the certificate,
// against a real LDAPS server with its own certificate authority.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ldapjs = require('ldapjs');
const Sequelize = require('sequelize');
const { resetData, closeDb, models, sequelize } = require('./helpers');
const { resolveLdapConfig, testBind } = require('../../src/config/ldap');
const migration = require('../../migrations/20260101000121-ldap-tls-default');

const { SystemSettings } = models;
const set = (key, value) => SystemSettings.upsert({ key, value });
const useSSL = async () => (await SystemSettings.findOne({ where: { key: 'ldap.useSSL' } }))?.value;

let dir;
let server;
let port;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldap-tls-'));
  const file = (name) => path.join(dir, name);
  const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Test CA');
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'dc.key', '-out', 'dc.csr', '-subj', '/CN=localhost');
  fs.writeFileSync(file('san'), 'subjectAltName=DNS:localhost');
  openssl('x509', '-req', '-in', 'dc.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'dc.crt', '-days', '2', '-extfile', 'san');
  server = ldapjs.createServer({ certificate: fs.readFileSync(file('dc.crt')), key: fs.readFileSync(file('dc.key')) });
  server.bind('cn=svc', (req, res, next) => {
    if (req.credentials !== 'right') return next(new ldapjs.InvalidCredentialsError());
    res.end();
    return next();
  });
  server.search('dc=test', (req, res, next) => { res.end(); return next(); });
  await new Promise((resolve) => { server.listen(0, 'localhost', resolve); });
  port = server.address().port;
});
beforeEach(async () => {
  await resetData();
  await SystemSettings.destroy({ where: { key: { [Sequelize.Op.like]: 'ldap.%' } } });
  delete process.env.LDAP_CA_FILE;
});
afterAll(async () => {
  delete process.env.LDAP_CA_FILE;
  await SystemSettings.destroy({ where: { key: { [Sequelize.Op.like]: 'ldap.%' } } });
  await new Promise((resolve) => { server.close(resolve); });
  fs.rmSync(dir, { recursive: true, force: true });
  await closeDb();
});

const connect = async (host = 'localhost') => {
  await set('ldap.host', host);
  await set('ldap.port', String(port));
  return testBind({ ...(await resolveLdapConfig()), bindDN: 'cn=svc', bindPassword: 'right', baseDN: 'dc=test' });
};

it('is encrypted unless it is turned off', async () => {
  await set('ldap.host', 'dc01.example.com');
  expect((await resolveLdapConfig()).url).toBe('ldaps://dc01.example.com:636');
  await set('ldap.useSSL', 'false');
  expect((await resolveLdapConfig()).url).toBe('ldap://dc01.example.com:389');
});

it('refuses a certificate it has no reason to trust, and says what to do', async () => {
  expect(await connect()).toEqual({ success: false, message: expect.stringMatching(/isn't trusted.*LDAP_CA_FILE/) });
});

it('connects once the certificate authority is added', async () => {
  process.env.LDAP_CA_FILE = path.join(dir, 'ca.crt');
  expect(await connect()).toMatchObject({ success: true });
});

it('refuses a certificate made for another name', async () => {
  process.env.LDAP_CA_FILE = path.join(dir, 'ca.crt');
  expect(await connect('127.0.0.1')).toEqual({ success: false, message: expect.stringMatching(/another name/) });
});

describe('the migration', () => {
  const run = () => migration.up(sequelize.getQueryInterface(), Sequelize);

  it('keeps an install that never chose as it was', async () => {
    await set('ldap.host', 'dc01.example.com');
    await run();
    expect(await useSSL()).toBe('false');
  });

  it('leaves a choice alone, and an install without a directory', async () => {
    await run();
    expect(await useSSL()).toBeUndefined();
    await set('ldap.host', 'dc01.example.com');
    await set('ldap.useSSL', 'true');
    await run();
    expect(await useSSL()).toBe('true');
  });
});
