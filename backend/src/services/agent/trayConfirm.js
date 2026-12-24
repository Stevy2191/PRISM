// Confirming who uses a computer, before the Help desk app shows anyone's
// tickets there. A computer only says who is signed in; that alone is never
// proof. Someone is confirmed, once per computer and account, by:
//
//  - 'code': typing a one-time code sent to their contact's email address
//  - 'staff': someone who manages devices confirming them on the Asset
//
// Raising a ticket never needs it. Answers here never say whether an email
// address is on file.
const crypto = require('crypto');
const { Op, literal } = require('sequelize');
const {
  AgentConfirmCode, AgentUserLink, Asset, Contact,
} = require('../../models');
const { ApiError } = require('../../middleware/error');
const { sendMail } = require('../emailSender');
const { render } = require('../email/templates');
const { logAssetActivity } = require('../assetActivity');
const { accountKey, contactInCompany, confirmLink } = require('./trayIdentity');

const CODE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
// Codes one contact can be sent in an hour, from every computer together.
const MAX_PER_CONTACT = 5;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const hashCode = (deviceId, account, code) => crypto
  .createHmac('sha256', String(process.env.ENCRYPTION_KEY || process.env.SESSION_SECRET))
  .update(`agent-confirm\n${deviceId}\n${account}\n${code}`)
  .digest('hex');

function accountOf(body) {
  const account = accountKey(body && body.account);
  if (!account) throw new ApiError(400, 'An account is required', 'VALIDATION_ERROR');
  return account;
}

async function issueCode(device, account, email) {
  const asset = await Asset.findByPk(device.assetId, { attributes: ['id', 'companyId'] });
  const contact = asset && await Contact.findOne({
    where: {
      companyId: asset.companyId, email, isPlaceholder: false, status: 'active',
    },
  });
  if (!contact) return;
  const recent = await AgentConfirmCode.count({ where: { contactId: contact.id, createdAt: { [Op.gt]: new Date(Date.now() - 60 * 60 * 1000) } } });
  if (recent >= MAX_PER_CONTACT) return;
  // Only the newest code works.
  await AgentConfirmCode.update({ usedAt: new Date() }, { where: { deviceId: device.id, account, usedAt: null } });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await AgentConfirmCode.create({
    deviceId: device.id, account, contactId: contact.id, codeHash: hashCode(device.id, account, code), expiresAt: new Date(Date.now() + CODE_MS),
  });
  const mail = await render('contact_computer_code', {
    contact: { firstName: contact.firstName || contact.displayName || '', name: contact.displayName || '' },
    computer: { name: device.hostname || 'a computer', code },
  });
  if (!mail.enabled) return;
  await sendMail({
    to: [contact.email], subject: mail.subject, html: mail.html, text: mail.text, attachments: mail.attachments,
  });
}

// { account, email } → { sent: true }, the same (and as quickly) whether or
// not the address is on file: the rest happens after the answer.
function startCode(device, body) {
  const account = accountOf(body);
  const email = typeof (body && body.email) === 'string' ? body.email.trim() : '';
  if (!EMAIL.test(email) || email.length > 255) throw new ApiError(400, 'Enter your work email address', 'VALIDATION_ERROR');
  setImmediate(() => {
    issueCode(device, account, email).catch((err) => console.error('[agent] a confirmation code was not sent:', err.message));
  });
  return { sent: true };
}

const invalid = () => new ApiError(400, "That code isn't right, or it has expired. Check it, or send another code.", 'CODE_INVALID');

// { account, code } → { confirmed: true }
async function checkCode(device, body) {
  const account = accountOf(body);
  const code = String((body && body.code) || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) throw invalid();
  const live = { usedAt: null, expiresAt: { [Op.gt]: new Date() } };
  const row = await AgentConfirmCode.findOne({ where: { deviceId: device.id, account, ...live }, order: [['id', 'DESC']] });
  if (!row) throw invalid();
  // Each try is counted before it is checked, so tries sent together can't
  // get past the limit.
  const [counted] = await AgentConfirmCode.update({ attempts: literal('attempts + 1') }, { where: { id: row.id, attempts: { [Op.lt]: MAX_ATTEMPTS }, ...live } });
  if (counted !== 1) throw invalid();
  if (!crypto.timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(hashCode(device.id, account, code)))) throw invalid();
  const [spent] = await AgentConfirmCode.update({ usedAt: new Date() }, { where: { id: row.id, ...live } });
  if (spent !== 1) throw invalid();
  const asset = await Asset.findByPk(device.assetId, { attributes: ['id', 'companyId'] });
  const contact = asset && await contactInCompany(row.contactId, asset.companyId);
  if (!contact || contact.status !== 'active') throw invalid();
  await confirmLink(device.id, account, contact.id, 'code');
  await logAssetActivity(asset.id, null, 'agent_person_confirmed', { account, via: 'code' });
  return { confirmed: true };
}

// The people PRISM knows on a computer, for its Device tab.
async function listPeople(device, asset) {
  const links = await AgentUserLink.findAll({ where: { deviceId: device.id }, order: [['account', 'ASC']] });
  const contacts = links.length ? await Contact.findAll({
    where: { id: links.map((l) => l.contactId), companyId: asset.companyId, isPlaceholder: false }, attributes: ['id', 'displayName', 'status'],
  }) : [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return links.filter((l) => byId.has(l.contactId)).map((l) => {
    const c = byId.get(l.contactId);
    return {
      account: l.account, contact: { id: c.id, displayName: c.displayName }, confirmedAt: l.confirmedAt, confirmedVia: l.confirmedAt ? l.confirmedVia : null,
    };
  });
}

module.exports = { startCode, checkCode, listPeople, CODE_MS };
