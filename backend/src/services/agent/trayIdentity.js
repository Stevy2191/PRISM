// Who is at the computer (owner, 2026-11-13). In order:
//
//  1. Their sign-in's email (a directory account's UPN) matches a contact
//     of the computer's company: the original rule.
//  2. Staff have said so: a ticket this account raised from this computer
//     was given to a contact, and PRISM remembered it (AgentUserLinks).
//  3. The computer is assigned to a contact, and this account is the one
//     the agent reports as the computer's usual user: it is that contact,
//     and PRISM remembers it.
//
// 2 and 3 are for Macs and PCs that aren't joined to a directory, where the
// account is just a local name. A link is always for one computer and one
// account, inside the computer's own company; another account on the same
// computer stays unknown until staff link it too.
//
// All of these say who the person probably is, which is enough to put a new
// ticket under their name. None is proof, because the computer itself says
// who is signed in: a link counts as confirmed only once confirmedAt is set
// (services/agent/trayConfirm), and only then are tickets shown.
const { Op } = require('sequelize');
const {
  Contact, AgentUserLink, AssetTicket, Device, Ticket, sequelize,
} = require('../../models');
const { matchContact } = require('./inventory');

// Accounts one computer can add to the list without being confirmed.
const MAX_LINKS = 50;

const key = (account) => (typeof account === 'string' ? account.trim().toLowerCase().slice(0, 255) : '');

async function contactInCompany(id, companyId, transaction) {
  if (!id) return null;
  return Contact.findOne({ where: { id, companyId, isPlaceholder: false }, attributes: ['id', 'departmentId', 'status'], transaction });
}

async function remember(deviceId, account, contactId, source, createdBy, transaction) {
  const where = { deviceId, account: key(account) };
  if (!where.account) return;
  const [row, created] = await AgentUserLink.findOrCreate({ where, defaults: { contactId, source, createdBy: createdBy || null }, transaction });
  // A different contact has to be confirmed again.
  if (!created && row.contactId !== contactId) {
    await row.update({
      contactId, source, createdBy: createdBy || null, confirmedAt: null, confirmedVia: null, confirmedById: null,
    }, { transaction });
  }
}

// This account on this computer is that contact, and it's been proven.
async function confirmLink(deviceId, account, contactId, via, userId = null) {
  await remember(deviceId, account, contactId, via, userId);
  await AgentUserLink.update({ confirmedAt: new Date(), confirmedVia: via, confirmedById: userId }, { where: { deviceId, account: key(account), contactId } });
}

// Lists someone the computer named, so staff can confirm them.
async function noteUnconfirmed(device, account, contactId) {
  if (!key(account) || await AgentUserLink.findOne({ where: { deviceId: device.id, account: key(account) } })) return;
  if (await AgentUserLink.count({ where: { deviceId: device.id } }) >= MAX_LINKS) return;
  await remember(device.id, account, contactId, 'email');
}

// The contact confirmed for this account on this computer, or null.
async function confirmedContact(device, asset, user) {
  const account = key(user && user.account);
  if (!account || !device) return null;
  const link = await AgentUserLink.findOne({ where: { deviceId: device.id, account, confirmedAt: { [Op.ne]: null } } });
  const contact = link && await contactInCompany(link.contactId, asset.companyId);
  return contact && contact.status === 'active' ? contact : null;
}

// → { id, departmentId } or null. `how` says which rule matched.
async function resolveContact(device, asset, user, { transaction } = {}) {
  const confirmed = await confirmedContact(device, asset, user);
  if (confirmed) return Object.assign(confirmed, { how: 'confirmed' });
  const byEmail = await matchContact(asset.companyId, user, transaction);
  if (byEmail) return Object.assign(byEmail, { how: 'email' });
  const account = key(user && user.account);
  if (!account || !device) return null;

  const link = await AgentUserLink.findOne({ where: { deviceId: device.id, account }, transaction });
  if (link) {
    const linked = await contactInCompany(link.contactId, asset.companyId, transaction);
    if (linked) return Object.assign(linked, { how: 'link' });
  }

  // The computer's assignee, for the account the agent says uses it.
  const usual = key(device.inventory && device.inventory.signedInUser && device.inventory.signedInUser.account);
  if (asset.assignedToContactId && usual && usual === account) {
    const assignee = await contactInCompany(asset.assignedToContactId, asset.companyId, transaction);
    if (assignee) {
      await remember(device.id, account, assignee.id, 'assigned', null, transaction).catch(() => {});
      return Object.assign(assignee, { how: 'assigned' });
    }
  }
  return null;
}

// A ticket raised from the agent by someone PRISM didn't know was given to
// a real contact: remember that account on that computer as the contact,
// and hand them the other tickets the same account raised there that are
// still under the stand-in. → how many other tickets moved.
async function learnFromTicket(ticket, previousContactId, actorId) {
  if (ticket.source !== 'agent' || !previousContactId || previousContactId === ticket.contactId) return 0;
  // The caller's ticket may have been loaded without this column.
  const account = ticket.agentAccount !== undefined ? ticket.agentAccount
    : (await Ticket.findByPk(ticket.id, { attributes: ['agentAccount'] }) || {}).agentAccount;
  if (!account) return 0;
  const [previous, now] = await Promise.all([
    Contact.findByPk(previousContactId, { attributes: ['id', 'isPlaceholder', 'companyId'] }),
    Contact.findByPk(ticket.contactId, { attributes: ['id', 'isPlaceholder', 'companyId'] }),
  ]);
  if (!previous || !previous.isPlaceholder || !now || now.isPlaceholder || now.companyId !== previous.companyId) return 0;
  const links = await AssetTicket.findAll({ where: { ticketId: ticket.id }, attributes: ['assetId'], raw: true });
  const devices = links.length ? await Device.findAll({ where: { assetId: links.map((l) => l.assetId), companyId: now.companyId }, attributes: ['id', 'assetId'] }) : [];
  if (!devices.length) return 0;
  return sequelize.transaction(async (transaction) => {
    for (const d of devices) await remember(d.id, account, now.id, 'staff', actorId, transaction); // eslint-disable-line no-await-in-loop
    const siblings = await AssetTicket.findAll({ where: { assetId: devices.map((d) => d.assetId) }, attributes: ['ticketId'], raw: true, transaction });
    const [moved] = await Ticket.update({ contactId: now.id }, {
      where: {
        id: { [Op.in]: siblings.map((s) => s.ticketId), [Op.ne]: ticket.id }, contactId: previous.id, source: 'agent', agentAccount: account,
      },
      transaction,
    });
    return moved;
  });
}

module.exports = {
  resolveContact, confirmedContact, confirmLink, noteUnconfirmed, contactInCompany, learnFromTicket, remember, accountKey: key,
};
