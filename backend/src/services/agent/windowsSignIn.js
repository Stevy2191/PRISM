// Confirming someone by their Windows sign-in. On a domain computer the Help
// desk app asks Windows for a Kerberos ticket addressed to PRISM
// (HTTP/<PRISM's address>). Only Active Directory can issue one, and only to
// the person signed in, so a ticket PRISM can open is proof of who they are.
// The computer's own word is never used for that.
//
// PRISM opens it with the service account's key file, added once by an Owner
// in Settings › Directory. It is stored encrypted. MIT Kerberos (the
// `kerberos` package) does the checking, replays included; it only reads keys
// from a file, so each check puts them in memory (/dev/shm), never on disk.
const { execFile } = require('child_process');
const fs = require('fs');
const { Op } = require('sequelize');
const path = require('path');
const { SystemSettings, Asset, Contact, AgentUserLink } = require('../../models');
const { ApiError } = require('../../middleware/error');
const { encryptToken, decryptToken } = require('../../utils/tokenCrypto');
const { isConfigured, findByServiceName } = require('../../config/ldap');
const { logAssetActivity } = require('../assetActivity');
const { accountKey, confirmLink } = require('./trayIdentity');
const { readKeytab } = require('./keytab');

const KEYS = { file: 'windowsSignIn.keyFile', info: 'windowsSignIn.info' };
const MAX_KEY_FILE = 16 * 1024;
const MAX_TICKET = 128 * 1024;
const MEMORY_DIR = '/dev/shm';

async function stored() {
  const rows = await SystemSettings.findAll({ where: { key: Object.values(KEYS) }, raw: true });
  const by = new Map(rows.map((r) => [r.key, r.value]));
  if (!by.get(KEYS.file)) return null;
  return { file: by.get(KEYS.file), ...JSON.parse(by.get(KEYS.info) || '{}') };
}

const isOn = async () => !!(await stored());

// What the settings page shows. Never the key file.
async function status(host) {
  const s = await stored();
  return {
    configured: !!s, serviceName: s ? s.serviceName : `HTTP/${host}`, realm: s ? s.realm : null, addedAt: s ? s.addedAt : null, host,
  };
}

// The realm goes into a file the library reads.
const REALM = /^[A-Za-z0-9.-]{1,255}$/;
const badFile = (message) => new ApiError(400, message, 'KEY_FILE_INVALID');

async function saveKeyFile(base64, host, userId) {
  const buf = typeof base64 === 'string' && base64.length <= MAX_KEY_FILE * 2 ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
  if (buf.length > MAX_KEY_FILE) throw badFile("That isn't a key file from Active Directory");
  let entries;
  try { entries = readKeytab(buf); } catch { throw badFile("That isn't a key file from Active Directory"); }
  if (!REALM.test(entries[0].realm)) throw badFile("That isn't a key file from Active Directory");
  const want = `HTTP/${host.toLowerCase()}`;
  // Exactly PRISM's own name: a file with other services' keys would let
  // tickets meant for them in too.
  const other = entries.find((e) => e.principal !== want || e.realm !== entries[0].realm);
  if (other) throw badFile(`The key file is for ${other.principal}. It must be for ${want} only.`);
  if (!entries.every((e) => e.aes)) throw badFile('The key file uses old encryption. Create it again with /crypto AES256-SHA1.');
  const info = {
    serviceName: want, realm: entries[0].realm, kvno: Math.max(...entries.map((e) => e.kvno)), addedAt: new Date().toISOString(),
  };
  await SystemSettings.upsert({ key: KEYS.file, value: encryptToken(buf.toString('base64')), updatedById: userId });
  await SystemSettings.upsert({ key: KEYS.info, value: JSON.stringify(info), updatedById: userId });
  return info;
}

const removeKeyFile = () => SystemSettings.destroy({ where: { key: Object.values(KEYS) } });

function available() {
  try {
    require('kerberos'); // eslint-disable-line global-require
    return fs.existsSync(MEMORY_DIR);
  } catch (err) {
    console.error('[agent] Windows sign-in: Kerberos is not available:', err.message);
    return false;
  }
}

// Runs openTicket.js with only what it needs: no database password, no
// encryption key.
function runCheck(ticket, dir) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [path.join(__dirname, 'openTicket.js')], {
      env: { PATH: process.env.PATH, KRB5_KTNAME: `FILE:${path.join(dir, 'keys')}`, KRB5_CONFIG: path.join(dir, 'krb5.conf') },
      timeout: 10000,
      maxBuffer: 64 * 1024,
    }, (err, stdout) => {
      if (err) { reject(new Error('the check did not finish')); return; }
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error('the check gave no answer')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(ticket);
  });
}

// A ticket (base64) → { user, realm }, or throws.
async function openTicket(ticket) {
  const s = await stored();
  if (!s) throw new Error('not set up');
  const keys = Buffer.from(decryptToken(s.file) || '', 'base64');
  if (!keys.length) throw new Error('the stored key file cannot be read');
  const dir = await fs.promises.mkdtemp(path.join(MEMORY_DIR, 'prism-'));
  let answer;
  try {
    await fs.promises.writeFile(path.join(dir, 'keys'), keys, { mode: 0o600 });
    await fs.promises.writeFile(path.join(dir, 'krb5.conf'), [
      '[libdefaults]', ` default_realm = ${s.realm}`, ' dns_lookup_kdc = false', ' dns_lookup_realm = false', ' rdns = false',
      ' permitted_enctypes = aes256-cts-hmac-sha1-96 aes128-cts-hmac-sha1-96 aes256-cts-hmac-sha384-192 aes128-cts-hmac-sha256-128', '',
    ].join('\n'));
    answer = await runCheck(ticket, dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
  if (!answer.principal) throw new Error(answer.error || 'no answer');
  // A person of this domain: not a computer (PC$), a service (a/b) or
  // someone from another, trusted domain.
  const m = /^([^@/\\$]+)@([^@/\\]+)$/.exec(answer.principal);
  if (!m || m[2] !== s.realm) throw new Error('not a person in this domain');
  return { user: m[1], realm: m[2] };
}

const notProven = () => new ApiError(400, "Your Windows sign-in couldn't be confirmed", 'SIGN_IN_NOT_PROVEN');

// { account, ticket } → { confirmed: true }
async function confirmByWindows(device, body) {
  const account = accountKey(body && body.account);
  const ticket = body && body.ticket;
  if (!account || typeof ticket !== 'string' || !ticket || ticket.length > MAX_TICKET || !/^[A-Za-z0-9+/]+={0,2}$/.test(ticket)) throw notProven();
  let who;
  try {
    who = await openTicket(ticket);
  } catch (err) {
    console.warn(`[agent] a Windows sign-in from device ${device.id} was not confirmed: ${err.message}`);
    throw notProven();
  }
  const user = who.user.toLowerCase();
  // The app runs as the account it says, so the two names are the same.
  if (account.split('\\').pop() !== user) throw notProven();
  const asset = await Asset.findByPk(device.assetId, { attributes: ['id', 'companyId'] });
  const found = asset ? await Contact.findAll({
    where: {
      companyId: asset.companyId, adSynced: true, adUsername: who.user, status: 'active', isPlaceholder: false,
    },
    attributes: ['id', 'adUsername'],
  }) : [];
  // The database also matches accents loosely; a name must be exactly theirs.
  const people = found.filter((c) => c.adUsername.toLowerCase() === user);
  if (people.length !== 1) throw notProven();
  const was = await AgentUserLink.findOne({ where: { deviceId: device.id, account } });
  await confirmLink(device.id, account, people[0].id, 'windows');
  if (!was || !was.confirmedAt || was.contactId !== people[0].id) await logAssetActivity(asset.id, null, 'agent_person_confirmed', { account, via: 'windows' });
  return { confirmed: true };
}

// The Test button: can PRISM use the key file, and is it still the service
// account's current one? → { success, message, account? }
async function test() {
  const s = await stored();
  if (!s) return { success: false, message: 'Add the key file first.' };
  if (!available()) return { success: false, message: "This PRISM server can't check Windows sign-ins. Update to the current PRISM image." };
  if (!decryptToken(s.file)) return { success: false, message: "The stored key file can't be read. Replace it." };
  if (!(await isConfigured())) return { success: false, message: 'Connect Active Directory above first: people are matched to its contacts.' };
  let found;
  try {
    found = await findByServiceName(s.serviceName);
  } catch {
    return { success: false, message: "PRISM couldn't reach Active Directory. Test the connection above." };
  }
  if (!found.length) return { success: false, message: `No account in Active Directory has the name ${s.serviceName}. Run the setup command again.` };
  if (found.length > 1) return { success: false, message: `More than one account has the name ${s.serviceName}. Remove it from all but the service account.` };
  const [{ username, kvno, disabled }] = found;
  if (disabled) return { success: false, message: `The service account ${username} is disabled.` };
  if (kvno && s.kvno && Number(kvno) !== s.kvno) return { success: false, message: `The password of ${username} has changed since the key file was made. Create a new key file and replace it.` };
  if (!(await Contact.count({ where: { adUsername: { [Op.ne]: null } } }))) return { success: false, message: `The key file matches the service account ${username}. Now sync contacts once, so PRISM knows their Windows user names.` };
  return { success: true, message: `The key file matches the service account ${username}.`, account: username };
}

module.exports = {
  isOn, status, saveKeyFile, removeKeyFile, confirmByWindows, test,
};
