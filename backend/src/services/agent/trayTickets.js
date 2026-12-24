// Tickets from the agent's tray app (8a, task 5).
//
// The tray's "Submit a ticket" form is filled from whoami (who is signed in,
// their company and computer, and since 9 the company's categories) and
// posts a subject, a description, the type (incident or request), the
// category or "not sure", and a health snapshot. The ticket is raised in the device's company, linked to
// its Asset, with source 'agent', through the normal new-ticket path (SLA,
// workflow rules, notifications).
//
// The requester is the signed-in user's contact, matched by UPN or email
// within the device's company only. With no match it is the company's
// "Unknown tray user" placeholder (owner decision 2026-11-03: every ticket
// needs a contact), and the description says who raised it from where, so
// staff can set the right person. No other contact is ever created.
//
// The health snapshot becomes a private note. Everything the tray sends is
// untrusted text: type-checked, cleaned and cut.
const {
  sequelize, Asset, Company, Contact, Comment, Department, SystemSettings, Ticket, CompanyCatalogItem,
} = require('../../models');
const { ApiError } = require('../../middleware/error');
const { createTicket } = require('../tickets/ticketWrite');
const {
  loadTree, isEffectivelyActive, companyHasCategories, typeOf,
} = require('../tickets/categories');
const { getSystemActorUserId } = require('../inboundEmailService');
const { resolveContact, confirmedContact } = require('./trayIdentity');
const { orgTimeZone } = require('../../utils/orgTime');
const { portalOpen } = require('../portal/company');
const { ticketNumberOf } = require('../tickets/numbers');

const PLACEHOLDER_NAME = 'Unknown tray user';
const MAX_DESCRIPTION = 20000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const clean = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, max) : null); // eslint-disable-line no-control-regex
const line = (v, max = 255) => (clean(v, max) || '').replace(/[\r\n\t]+/g, ' ') || null;

// Who is asking: the Windows account (DOMAIN\user) and, when known, the UPN.
function parseUser(source) {
  const s = source || {};
  const account = line(s.account);
  const upn = typeof s.upn === 'string' && EMAIL.test(s.upn.trim()) ? s.upn.trim().slice(0, 255) : null;
  const email = typeof s.email === 'string' && EMAIL.test(s.email.trim()) ? s.email.trim().slice(0, 255) : null;
  return { account, upn, email };
}

// The company's placeholder, created on first use. The company row is locked
// so two tray tickets at once can't create two.
async function placeholderFor(companyId) {
  return sequelize.transaction(async (transaction) => {
    await Company.findByPk(companyId, { attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });
    const found = await Contact.findOne({ where: { companyId, isPlaceholder: true }, order: [['id', 'ASC']], transaction });
    if (found) return found;
    return Contact.create({
      firstName: 'Unknown',
      lastName: 'tray user',
      displayName: PLACEHOLDER_NAME,
      email: null,
      companyId,
      isPlaceholder: true,
      portalAccess: false,
      notes: 'Requester of tickets raised from the PRISM agent by people who match no contact. Each ticket says who raised it.',
    }, { transaction });
  });
}

// The help desk's own details, for the form and the offline message. The
// portal is the device's company's own (CS), while it is open.
async function helpdesk(company) {
  const rows = await SystemSettings.findAll({
    where: { key: ['branding.appName', 'company.name', 'inboundEmail.enabled', 'inboundEmail.address'] },
    raw: true,
  });
  const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const base = (process.env.PUBLIC_APP_URL || '').replace(/\/$/, '');
  return {
    name: v['company.name'] || v['branding.appName'] || 'PRISM',
    email: v['inboundEmail.enabled'] === 'true' && v['inboundEmail.address'] ? v['inboundEmail.address'] : null,
    portalUrl: portalOpen(company) && base ? `${base}/portal/${encodeURIComponent(company.portalSlug)}` : null,
  };
}

async function deviceAsset(device) {
  const asset = await Asset.findByPk(device.assetId, { attributes: ['id', 'name', 'companyId', 'assignedToContactId'] });
  if (!asset) throw new ApiError(404, 'This device has no Asset', 'NOT_FOUND');
  return asset;
}

// The company's active categories for the tray's form (9): id, parent, name,
// whether a sub-category must be chosen, and the ticket type it's for
// ('incident', 'request', or null for both); nothing else about them.
async function trayCategories(companyId) {
  const t = await loadTree();
  return [...t.values()]
    .filter((n) => n.companyId === companyId && isEffectivelyActive(t, n.id))
    .sort((x, y) => (x.sortOrder - y.sortOrder) || x.name.localeCompare(y.name))
    .map((n) => ({
      id: n.id, parentId: n.parentId, name: n.name, requireChild: !!n.requireChild, ticketType: typeOf(t, n.id), pickKind: n.pickKind || null,
    }));
}

// The company's active apps for a "which app?" step (9): id and name only.
async function traySoftware(companyId) {
  const items = await CompanyCatalogItem.findAll({
    where: { companyId, kind: 'software', active: true }, attributes: ['id', 'name'], order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  return items.map((i) => ({ id: i.id, name: i.name }));
}

// → { name, company, department, computer, helpdesk, categories, software }
async function whoami(device, query) {
  const user = parseUser(query);
  const asset = await deviceAsset(device);
  const company = await Company.findByPk(asset.companyId, { attributes: ['id', 'name', 'status', 'portalEnabled', 'portalSlug'] });
  const [contact, desk] = await Promise.all([
    // The name on file is only for someone confirmed here.
    confirmedContact(device, asset, user),
    helpdesk(company),
  ]);
  let full = null;
  if (contact) full = await Contact.findByPk(contact.id, { include: [{ model: Department, as: 'department', attributes: ['name'] }] });
  return {
    name: full ? full.displayName : user.account,
    company: company ? company.name : null,
    department: full && full.department ? full.department.name : null,
    computer: asset.name,
    helpdesk: desk,
    categories: await trayCategories(asset.companyId),
    software: await traySoftware(asset.companyId),
  };
}

// The health snapshot as a readable private note.
const GB = 1024 ** 3;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const gb = (b) => `${(b / GB).toFixed(b >= 100 * GB ? 0 : 1)} GB`;

// "Nov 4, 2026, 2:15 PM CST": an instant in a time zone, with the zone.
function wallTime(instant, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(instant);
}

// When the snapshot was taken: in the help desk's time zone, and also as the
// computer's own clock showed it when that differs (agents send their local
// time with its offset; older ones sent UTC).
function takenLine(takenAt, timeZone) {
  if (typeof takenAt !== 'string' || Number.isNaN(Date.parse(takenAt))) return null;
  const instant = new Date(takenAt);
  const desk = wallTime(instant, timeZone);
  const m = /([+-])(\d{2}):(\d{2})$/.exec(takenAt);
  if (!m) return desk;
  const offsetMin = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  const deskOffsetMin = zoneOffsetMinutes(instant, timeZone);
  if (offsetMin === deskOffsetMin) return desk;
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', hour: 'numeric', minute: '2-digit',
  }).format(new Date(instant.getTime() + offsetMin * 60000));
  return `${desk} (${local} on the computer, UTC${m[1] === '-' ? '−' : '+'}${m[2]}:${m[3]})`;
}

// A zone's offset from UTC at an instant, in minutes.
function zoneOffsetMinutes(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(instant).map((p) => [p.type, p.value]));
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((asUTC - Math.floor(instant.getTime() / 60000) * 60000) / 60000);
}

function snapshotNote(snap, computer, timeZone = 'UTC', sender = null) {
  const s = snap && typeof snap === 'object' ? snap : {};
  const out = [`Health snapshot from ${computer}`];
  const add = (label, value) => { if (value) out.push(`${label}: ${value}`); };
  add('Sender', sender);
  const os = s.os && typeof s.os === 'object' ? s.os : {};
  add('OS', [line(os.name, 100), line(os.version, 30), line(os.build, 30) && `(build ${line(os.build, 30)})`].filter(Boolean).join(' '));
  const up = num(s.uptimeSec);
  if (up !== null) add('Uptime', `${Math.floor(up / 86400)} d ${Math.floor((up % 86400) / 3600)} h ${Math.floor((up % 3600) / 60)} min`);
  const mem = s.memory && typeof s.memory === 'object' ? s.memory : {};
  if (num(mem.usedBytes) !== null && num(mem.totalBytes)) {
    add('Memory in use', `${gb(mem.usedBytes)} of ${gb(mem.totalBytes)} (${Math.round((100 * mem.usedBytes) / mem.totalBytes)}%)`);
  }
  (Array.isArray(s.disks) ? s.disks : []).slice(0, 16).forEach((d) => {
    const name = line(d && d.name, 64);
    if (name && num(d.freeBytes) !== null && num(d.sizeBytes)) add(`Free on ${name}`, `${gb(d.freeBytes)} of ${gb(d.sizeBytes)}`);
  });
  // What the agent could read of: restart pending, network, battery,
  // antivirus, disk encryption. Labels and values are the agent's own words,
  // cleaned like every other line; a label can't pose as one of ours.
  const ours = new Set(['sender', 'os', 'uptime', 'memory in use', 'signed in', 'domain', 'directory', 'realm', 'ip addresses', 'agent version', 'taken']);
  (Array.isArray(s.health) ? s.health : []).slice(0, 12).forEach((h) => {
    const label = (line(h && h.label, 40) || '').replace(/:/g, '');
    if (label && !ours.has(label.toLowerCase()) && !/^free on /i.test(label)) add(label, line(h && h.value, 200));
  });
  add('Signed in', line(s.signedInUser));
  add('Domain', line(s.domain));
  add('Directory', line(s.directory));
  add('Realm', line(s.realm));
  const ips = (Array.isArray(s.ipAddresses) ? s.ipAddresses : []).map((ip) => line(ip, 64)).filter(Boolean).slice(0, 16);
  if (ips.length) add('IP addresses', ips.join(', '));
  add('Agent version', line(s.agentVersion, 50));
  add('Taken', takenLine(s.takenAt, timeZone));
  return out.join('\n');
}

// → { ticketId, number, replyTo }
async function raiseTrayTicket(device, body, req) {
  const b = body || {};
  const subject = line(b.subject);
  if (!subject) throw new ApiError(400, 'A subject is required', 'VALIDATION_ERROR');
  const description = clean(b.description, MAX_DESCRIPTION);
  const user = parseUser(b);
  const asset = await deviceAsset(device);

  const matched = await resolveContact(device, asset, user);
  const confirmed = !!matched && matched.how === 'confirmed';
  const contact = matched ? await Contact.findByPk(matched.id) : await placeholderFor(asset.companyId);
  const raisedBy = `Raised from ${asset.name} by ${user.account || user.upn || 'an unknown user'}`;
  const fullDescription = matched ? (description || raisedBy) : [raisedBy, description].filter(Boolean).join('\n\n');

  // The type, in the form's plain words (9): "Something's broken" is an
  // incident, "I need something" a request; anything else is a request.
  const type = b.type === 'incident' ? 'incident' : 'request';
  // The category, checked against the computer's company like any ticket's.
  // An agent from before 9 (or a form opened offline) sends none: accepted
  // and marked not sure, so a computer can always raise a ticket.
  const hasCategoryId = b.categoryId !== undefined && b.categoryId !== null && b.categoryId !== '';
  const categoryUnsure = b.categoryUnsure === true || !hasCategoryId;

  const actorId = await getSystemActorUserId();
  if (!actorId) throw new ApiError(503, 'The help desk is not ready: no administrator account exists', 'NO_SYSTEM_ACTOR');
  const ticket = await createTicket({ id: actorId }, {
    title: subject,
    description: fullDescription,
    type,
    contactId: contact.id,
    assetIds: [asset.id],
    categoryId: hasCategoryId ? b.categoryId : null,
    categoryUnsure: categoryUnsure && await companyHasCategories(asset.companyId, null, type),
    catalogItemId: b.catalogItemId,
    catalogItemNotListed: b.catalogItemNotListed === true,
  }, {
    req, createdById: actorId, source: 'agent', portal: { contact }, requireCategory: true,
    // An agent from before "which app?" sends neither key: its ticket still gets in.
    requireApp: Object.hasOwn(b, 'catalogItemId') || Object.hasOwn(b, 'catalogItemNotListed'),
  });
  // Who raised it, so that giving the ticket to a contact teaches PRISM who
  // that account on this computer is (trayIdentity).
  if (user.account) await Ticket.update({ agentAccount: user.account.slice(0, 255) }, { where: { id: ticket.id }, hooks: false });
  await Comment.create({
    body: snapshotNote(b.snapshot, asset.name, await orgTimeZone(), confirmed ? 'Confirmed' : 'Not confirmed on this computer'), authorId: actorId, ticketId: ticket.id, type: 'comment_private',
  });
  // Where the help desk's replies go, for the tray's "Ticket sent" screen:
  // the contact's email, once confirmed; otherwise nothing, so the answer
  // doesn't say whether a sign-in name is on file.
  return { ticketId: ticket.id, number: ticketNumberOf(ticket), replyTo: confirmed ? contact.email : null };
}

module.exports = {
  whoami, raiseTrayTicket, placeholderFor, snapshotNote, takenLine, PLACEHOLDER_NAME,
};
