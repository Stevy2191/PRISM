const { Op, fn, col } = require('sequelize');
const {
  Contact, Ticket, Department, User, ContactActivity, Company, Site, PortalToken, CompanyPortalAdmin, DepartmentPortalAdmin, Asset, Device, AssetCategory, AssetCheckout, sequelize,
} = require('../models');
const { ApiError, asyncHandler } = require('../middleware/error');
const { writeAudit } = require('../middleware/audit');
const {
  hasPermission, findAccessibleContact, canAccessContact, contactDepartments, parseRecordId, companyScopeWhere,
} = require('../services/permissionService');
const { TIERS, effectiveTier } = require('../services/money/tiers');
const { getTicketStatusBuckets } = require('../services/statusBehavior');
const { andWhere, contactScopeWhere, ticketScopeWhere } = require('../services/recordScope');
const {
  findDepartmentInCompany, findSiteInCompany, resolveRecordCompany, isCompanyChange, getInternalCompanyId,
} = require('../services/companyService');
const { logContactActivity } = require('../services/contactActivity');
const { normalizePhone, normalizeExtension } = require('../utils/phone');
const { parsePagination, paginated } = require('../utils/pagination');
const { orgToday } = require('../utils/orgTime');
const { issuePortalToken } = require('../services/portal/tokens');
const { sendPortalLink } = require('../services/portal/portalMail');
const { signInMethod } = require('../services/portal/signInMethod');
const { portalOpen } = require('../services/portal/company');

const userAttrs = ['id', 'displayName', 'username', 'email'];
const contactInclude = [
  { model: Department, as: 'department', attributes: ['id', 'name', 'defaultSupportTier'] },
  { model: Company, as: 'company', attributes: ['id', 'name'] },
  { model: Site, as: 'site', attributes: ['id', 'name'] },
  { model: User, as: 'assignedToUser', attributes: userAttrs },
];
const ticketAttrs = ['id', 'number', 'title', 'status', 'priority', 'type', 'dueDate', 'resolvedAt', 'createdAt', 'updatedAt'];

// Chunk size for the "load more" lists on a contact's detail page.
const SUBLIST_LIMIT = 25;
// The detail-page lists grow by "load more", which asks for a larger single
// page rather than a second one — so their ceiling is higher than the shared
// 200 used for browsable tables.
const SUBLIST_MAX = 500;

const SORTABLE_COLUMNS = ['firstName', 'lastName', 'displayName', 'email', 'createdAt', 'updatedAt'];

// Builds the WHERE clause for a contact listing. Shared by the paginated
// list and the A-Z index so the index always describes the list it sits above.
// The caller's scope (recordScope.contactScopeWhere) is ANDed in last, so a
// filter can only narrow it — it used to be merged, which let ?departmentId=
// and ?noDept=true replace a department-scoped user's own department (S10).
async function buildContactListWhere(req) {
  const {
    search, departmentId, assignedTo, myContacts, noDept, status, companyId,
  } = req.query;

  const where = {};
  if (companyId) where.companyId = parseRecordId(companyId) || -1;
  if (departmentId) where.departmentId = departmentId;
  if (noDept === 'true') where.departmentId = null;
  if (assignedTo) where.assignedTo = assignedTo;
  if (myContacts === 'true') where.assignedTo = req.user.id;
  if (status === 'active' || status === 'inactive') where.status = status;

  if (search && search.trim()) {
    const term = search.trim();
    where[Op.or] = [
      { displayName: { [Op.like]: `%${term}%` } },
      { firstName: { [Op.like]: `%${term}%` } },
      { lastName: { [Op.like]: `%${term}%` } },
      { email: { [Op.like]: `%${term}%` } },
      { phone: { [Op.like]: `%${term}%` } },
      { mobile: { [Op.like]: `%${term}%` } },
    ];
  }
  return andWhere(where, await contactScopeWhere(req.user));
}

function contactOrder(req) {
  const orderColumn = SORTABLE_COLUMNS.includes(req.query.sortBy) ? req.query.sortBy : 'lastName';
  const orderDir = req.query.sortDir === 'desc' ? 'DESC' : 'ASC';
  return { orderColumn, orderDir, order: [[orderColumn, orderDir], ['firstName', 'ASC'], ['id', 'ASC']] };
}

// GET /contacts — paginated
const list = asyncHandler(async (req, res) => {
  const where = await buildContactListWhere(req);
  const { page, limit, offset } = parsePagination(req);
  const { order } = contactOrder(req);

  // contactInclude is belongsTo-only, so a single findAndCountAll is safe
  // here — no hasMany join to multiply the count or eat into the LIMIT.
  const { rows, count } = await Contact.findAndCountAll({
    where,
    include: contactInclude,
    order,
    limit,
    offset,
    distinct: true,
  });

  const contactIds = rows.map((c) => c.id);
  const ticketStats = contactIds.length
    ? await Ticket.findAll({
        where: { contactId: { [Op.in]: contactIds } },
        attributes: ['contactId', [fn('COUNT', col('id')), 'count'], [fn('MAX', col('createdAt')), 'lastTicketAt']],
        group: ['contactId'],
        raw: true,
      })
    : [];
  const statsByContact = new Map(ticketStats.map((r) => [r.contactId, { count: Number(r.count) || 0, lastTicketAt: r.lastTicketAt }]));

  res.json(paginated(
    'contacts',
    {
      rows: rows.map((c) => ({
        ...c.toJSON(),
        ticketCount: statsByContact.get(c.id)?.count || 0,
        lastTicketAt: statsByContact.get(c.id)?.lastTicketAt || null,
      })),
      count,
    },
    { page, limit }
  ));
});

// GET /contacts/index — which page each letter of the alphabet starts on,
// for the A-Z jump strip.
//
// The strip used to scroll to a row index within the fully-loaded list. With
// one page in the browser at a time it has to resolve to a page number
// instead, which only the server can work out. Takes the same filters, sort
// and ?limit as the listing so the two always agree.
const alphaIndex = asyncHandler(async (req, res) => {
  const where = await buildContactListWhere(req);
  const { orderColumn, order } = contactOrder(req);
  const { limit } = parsePagination(req);

  // One indexed column, no joins — cheap enough to walk the whole matching
  // set, and there is no way to get a letter's ordinal position without it.
  const rows = await Contact.findAll({ where, attributes: ['id', orderColumn, 'firstName'], order, raw: true });

  const index = {};
  rows.forEach((row, i) => {
    const source = String(row[orderColumn] || row.firstName || '').trim();
    if (!source) return;
    const letter = source[0].toUpperCase();
    if (!/[A-Z]/.test(letter)) return;
    // First occurrence wins — that's where the jump should land.
    if (index[letter] === undefined) index[letter] = Math.floor(i / limit) + 1;
  });

  res.json({ index, total: rows.length, limit });
});

// POST /contacts
const create = asyncHandler(async (req, res) => {
  const {
    firstName, lastName, email, phone, phoneExt, mobile, departmentId, siteId, jobTitle, assignedTo, notes, displayName, companyId,
  } = req.body || {};
  const first = (firstName || '').trim();
  const last = (lastName || '').trim();
  if (!first && !last) {
    throw new ApiError(400, 'First or last name is required', 'VALIDATION_ERROR');
  }
  if (email) {
    const existing = await Contact.findOne({ where: { email } });
    if (existing) throw new ApiError(409, 'A contact with this email already exists', 'EMAIL_TAKEN');
  }
  // A contact belongs to one company (internal unless one is chosen); its
  // department and site belong to that company.
  const company = await resolveRecordCompany(req.user, companyId);
  const contactCompanyId = company.id;
  let resolvedDepartmentId = null;
  if (departmentId) {
    const dept = await findDepartmentInCompany(departmentId, contactCompanyId);
    if (!dept) throw new ApiError(400, 'Department not found', 'VALIDATION_ERROR');
    resolvedDepartmentId = dept.id;
  }
  let resolvedSiteId = null;
  if (siteId) {
    const site = await findSiteInCompany(siteId, contactCompanyId);
    if (!site) throw new ApiError(400, 'Site not found', 'VALIDATION_ERROR');
    resolvedSiteId = site.id;
  }

  const contact = await Contact.create({
    firstName: first,
    lastName: last,
    displayName: (displayName && displayName.trim()) || `${first} ${last}`.trim(),
    email: email || null,
    phone: normalizePhone(phone),
    phoneExt: normalizeExtension(phoneExt),
    mobile: normalizePhone(mobile),
    companyId: contactCompanyId,
    departmentId: resolvedDepartmentId,
    siteId: resolvedSiteId,
    jobTitle: jobTitle || null,
    notes: notes || null,
    assignedTo: assignedTo || req.user.id,
    createdBy: req.user.id,
  });
  await writeAudit(req, 'contact.create', 'Contact', contact.id, { displayName: contact.displayName });
  await logContactActivity(contact.id, req.user.id, 'created', { displayName: contact.displayName });

  const fresh = await Contact.findByPk(contact.id, { include: contactInclude });
  res.status(201).json({ contact: fresh });
});

// GET /contacts/:id — includes stats + recent tickets for the Overview tab.
const get = asyncHandler(async (req, res) => {
  const contact = await Contact.findByPk(req.params.id, { include: contactInclude });
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  // Route-level viewMin only checked "has EITHER view tier" — a
  // department-scoped user could otherwise read any contact by id.
  if (!(await canAccessContact(req.user, contact))) {
    throw new ApiError(403, 'You do not have access to this contact', 'FORBIDDEN');
  }

  const buckets = await getTicketStatusBuckets();
  // A contact's tickets are counted and listed only as far as the viewer may
  // see tickets: seeing the contact doesn't open every ticket they raised.
  const visible = andWhere(await ticketScopeWhere(req.user), { contactId: contact.id });
  const [totalTickets, openTickets, overdueTickets, resolvedTickets, recentTickets] = await Promise.all([
    Ticket.count({ where: visible }),
    Ticket.count({ where: andWhere(visible, { status: { [Op.in]: buckets.open } }) }),
    Ticket.count({
      where: andWhere(visible, {
        status: { [Op.in]: buckets.open },
        dueDate: { [Op.lt]: await orgToday() },
      }),
    }),
    Ticket.findAll({
      where: andWhere(visible, { resolvedAt: { [Op.ne]: null } }),
      attributes: ['createdAt', 'resolvedAt'],
      raw: true,
    }),
    Ticket.findAll({
      where: visible,
      attributes: ticketAttrs,
      include: [{ model: User, as: 'assignee', attributes: userAttrs }],
      order: [['createdAt', 'DESC']],
      limit: 5,
    }),
  ]);

  // Everything assigned to this person (the Assets tab): by a checkout, by
  // hand, or by the agent from who signs in. Only for staff who see assets.
  let computers = [];
  if (await hasPermission(req.user.id, 'assets.view')) {
    const assets = await Asset.findAll({
      where: andWhere({ assignedToContactId: contact.id }, await companyScopeWhere(req.user)),
      attributes: ['id', 'name', 'assetTag', 'serialNumber', 'make', 'model', 'operatingSystem', 'osVersion', 'status'],
      include: [
        { model: Device, as: 'device', attributes: ['id', 'lastSeenAt', 'revokedAt'], required: false },
        { model: AssetCategory, as: 'category', attributes: ['id', 'name'], required: false },
      ],
      order: [['name', 'ASC']],
      limit: 200,
    });
    // The open checkout to this person, when the asset was checked out to them.
    const open = assets.length ? await AssetCheckout.findAll({
      where: { assetId: assets.map((a) => a.id), contactId: contact.id, checkedInAt: null },
      attributes: ['id', 'assetId', 'checkedOutAt'],
      order: [['checkedOutAt', 'DESC']],
      raw: true,
    }) : [];
    const checkoutOf = new Map();
    open.forEach((c) => { if (!checkoutOf.has(c.assetId)) checkoutOf.set(c.assetId, c); });
    computers = assets.map((a) => ({
      id: a.id,
      name: a.name,
      assetTag: a.assetTag,
      serialNumber: a.serialNumber,
      makeModel: [a.make, a.model].filter(Boolean).join(' ') || null,
      category: a.category ? a.category.name : null,
      checkout: checkoutOf.has(a.id) ? { id: checkoutOf.get(a.id).id, checkedOutAt: checkoutOf.get(a.id).checkedOutAt } : null,
      operatingSystem: [a.operatingSystem, a.osVersion].filter(Boolean).join(' ') || null,
      status: a.status,
      agent: a.device && !a.device.revokedAt ? {
        online: !!a.device.lastSeenAt && Date.now() - new Date(a.device.lastSeenAt).getTime() <= 10 * 60 * 1000,
        lastSeenAt: a.device.lastSeenAt,
      } : null,
    }));
  }

  let avgResolutionHours = null;
  if (resolvedTickets.length) {
    const totalHours = resolvedTickets.reduce((sum, t) => {
      const ms = new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime();
      return sum + ms / (1000 * 60 * 60);
    }, 0);
    avgResolutionHours = totalHours / resolvedTickets.length;
  }

  res.json({
    contact: { ...contact.toJSON(), ...(await portalFields(contact)), effectiveSupportTier: effectiveTier(contact, contact.department) },
    stats: { totalTickets, openTickets, overdueTickets, avgResolutionHours },
    recentTickets,
    // `assets` is the Assets tab's list; `computers` is its older name.
    assets: computers,
    computers,
  });
});

// PATCH /contacts/:id
const update = asyncHandler(async (req, res) => {
  const contact = await Contact.findByPk(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  if (!(await canAccessContact(req.user, contact))) {
    throw new ApiError(403, 'You do not have access to this contact', 'FORBIDDEN');
  }

  const allowed = [
    'firstName', 'lastName', 'displayName', 'email', 'phone', 'phoneExt', 'mobile', 'departmentId', 'siteId', 'jobTitle', 'assignedTo', 'notes',
  ];
  const changes = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) changes[key] = req.body[key] === '' ? null : req.body[key];
  }
  // The support tier (Phase 3) is billing: money.billing.manage only.
  if ((req.body || {}).supportTier !== undefined) {
    const tier = req.body.supportTier === '' ? null : req.body.supportTier;
    if (tier !== null && !TIERS.includes(tier)) throw new ApiError(400, 'The support tier must be full, light or none', 'VALIDATION_ERROR');
    if (!(await hasPermission(req.user.id, 'money.billing.manage'))) {
      throw new ApiError(403, 'You need the Manage invoices and payments permission to set a support tier', 'FORBIDDEN');
    }
    changes.supportTier = tier;
  }
  if (changes.phone !== undefined) changes.phone = normalizePhone(changes.phone);
  if (changes.phoneExt !== undefined) changes.phoneExt = normalizeExtension(changes.phoneExt);
  if (changes.mobile !== undefined) changes.mobile = normalizePhone(changes.mobile);
  // The company's "Unknown tray user" stands in for agent tickets from
  // people who match no contact. Making it a person would file every
  // unknown person's tickets under them, and their own agent would still
  // not match (owner, 2026-11-13: exactly that happened).
  if (contact.isPlaceholder) {
    const identity = ['firstName', 'lastName', 'displayName', 'email'].some((k) => changes[k] !== undefined && (changes[k] || null) !== (contact[k] || null));
    if (identity || (req.body || {}).portalAccess === true || isCompanyChange((req.body || {}).companyId, contact.companyId)) {
      throw new ApiError(409, 'This is the stand-in for agent tickets from people who aren\'t contacts yet, so it can\'t be made into a person. Add the person as a new contact; their next ticket will be theirs.', 'PLACEHOLDER_CONTACT');
    }
  }
  if (changes.email) {
    const existing = await Contact.findOne({ where: { email: changes.email, id: { [Op.ne]: contact.id } } });
    if (existing) throw new ApiError(409, 'A contact with this email already exists', 'EMAIL_TAKEN');
  }

  // Moving to another company takes the contact's tickets with it (model
  // hook), so it needs people.edit_users and access to both companies:
  // canAccessContact above covered the current one, resolveRecordCompany
  // covers the destination.
  const fromCompanyId = contact.companyId;
  let targetCompanyId = fromCompanyId;
  const rawCompanyId = (req.body || {}).companyId;
  if (isCompanyChange(rawCompanyId, fromCompanyId)) {
    if (!(await hasPermission(req.user.id, 'people.edit_users'))) {
      throw new ApiError(403, 'Moving a contact to another company needs people.edit_users', 'FORBIDDEN');
    }
    targetCompanyId = (await resolveRecordCompany(req.user, rawCompanyId)).id;
    changes.companyId = targetCompanyId;
  }

  if (changes.departmentId) {
    const dept = await findDepartmentInCompany(changes.departmentId, targetCompanyId);
    if (!dept) throw new ApiError(400, 'Department not found', 'VALIDATION_ERROR');
    changes.departmentId = dept.id;
  }
  if (changes.siteId) {
    const site = await findSiteInCompany(changes.siteId, targetCompanyId);
    if (!site) throw new ApiError(400, 'Site not found', 'VALIDATION_ERROR');
    changes.siteId = site.id;
  }

  // Portal access opens the client portal to this person, so it needs
  // portal.manage, not just edit access to the contact.
  const rawPortalAccess = (req.body || {}).portalAccess;
  if (rawPortalAccess !== undefined) {
    if (typeof rawPortalAccess !== 'boolean') throw new ApiError(400, 'portalAccess must be true or false', 'VALIDATION_ERROR');
    if (!(await hasPermission(req.user.id, 'portal.manage'))) {
      throw new ApiError(403, 'Turning portal access on or off needs Manage portal access', 'FORBIDDEN');
    }
    if (rawPortalAccess !== contact.portalAccess) changes.portalAccess = rawPortalAccess;
  }

  // Invite and reset links went to the old address: they stop working.
  if (changes.email !== undefined && String(changes.email || '').toLowerCase() !== String(contact.email || '').toLowerCase()) {
    await PortalToken.update({ usedAt: new Date() }, { where: { contactId: contact.id, usedAt: null } });
  }

  const ticketsMoved = changes.companyId !== undefined ? await Ticket.count({ where: { contactId: contact.id } }) : 0;
  const previousDepartmentId = contact.departmentId;
  await contact.update(changes);
  await writeAudit(req, 'contact.update', 'Contact', contact.id, changes);
  if (changes.portalAccess !== undefined) {
    await writeAudit(req, 'portal.access_changed', 'Contact', contact.id, { portalAccess: changes.portalAccess });
  }
  if (changes.companyId !== undefined) {
    await writeAudit(req, 'contact.move', 'Contact', contact.id, { fromCompanyId, toCompanyId: targetCompanyId, ticketsMoved });
  }

  if (changes.departmentId !== undefined && changes.departmentId !== previousDepartmentId) {
    const dept = changes.departmentId ? await Department.findByPk(changes.departmentId) : null;
    await logContactActivity(contact.id, req.user.id, 'department_assigned', { departmentName: dept?.name || null });
  } else {
    await logContactActivity(contact.id, req.user.id, 'updated', { fields: Object.keys(changes) });
  }

  const fresh = await Contact.findByPk(contact.id, { include: contactInclude });
  res.json({ contact: { ...fresh.toJSON(), ...(await portalFields(fresh)), effectiveSupportTier: effectiveTier(fresh, fresh.department) } });
});

// PATCH /contacts/:id/department { departmentId } — assigns a department and
// retroactively updates every existing ticket for this contact to match, so
// their history stays consistent. Powers the inline "no department" prompt.
const assignDepartment = asyncHandler(async (req, res) => {
  // This also moves every ticket the contact owns into the department, so it
  // decides who can see those tickets: the caller must be able to see the
  // contact (missing and out-of-scope look the same), and a caller without
  // people.view_all may only assign a department they work with — otherwise a
  // department-scoped user could pull another department's tickets into view.
  const contact = await findAccessibleContact(req.user, req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');

  const { departmentId: rawDepartmentId } = req.body || {};
  if (!rawDepartmentId) {
    throw new ApiError(400, 'departmentId is required', 'VALIDATION_ERROR');
  }
  const dept = await Department.findByPk(parseRecordId(rawDepartmentId) || 0);
  if (!dept) throw new ApiError(400, 'Department does not exist', 'VALIDATION_ERROR');
  // The department must be one of the contact's own company's.
  if (dept.companyId !== contact.companyId) throw new ApiError(400, 'Department does not exist', 'VALIDATION_ERROR');
  const departmentId = dept.id;
  if (!(await hasPermission(req.user.id, 'people.view_all')) && !(await contactDepartments(req.user)).includes(departmentId)) {
    throw new ApiError(403, 'You can only assign contacts to your own department', 'FORBIDDEN');
  }

  const ticketCount = await sequelize.transaction(async (t) => {
    await contact.update({ departmentId }, { transaction: t });
    const [affected] = await Ticket.update(
      { departmentId },
      { where: { contactId: contact.id }, transaction: t }
    );
    return affected;
  });

  await writeAudit(req, 'contact.assign_department', 'Contact', contact.id, { departmentId, ticketCount });
  await logContactActivity(contact.id, req.user.id, 'department_assigned', { departmentName: dept.name, ticketsUpdated: ticketCount });

  const fresh = await Contact.findByPk(contact.id, { include: contactInclude });
  res.json({ contact: { ...fresh.toJSON(), ...(await portalFields(fresh)) }, ticketsUpdated: ticketCount });
});

// DELETE /contacts/:id — warns (409) if the contact has open tickets unless
// ?force=true is passed, so the frontend can confirm before retrying.
const remove = asyncHandler(async (req, res) => {
  const contact = await Contact.findByPk(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  if (!(await canAccessContact(req.user, contact))) {
    throw new ApiError(403, 'You do not have access to this contact', 'FORBIDDEN');
  }

  if (req.query.force !== 'true') {
    const buckets = await getTicketStatusBuckets();
    const openCount = await Ticket.count({ where: { contactId: contact.id, status: { [Op.in]: buckets.open } } });
    if (openCount > 0) {
      throw new ApiError(
        409,
        `${contact.displayName} has ${openCount} open ticket${openCount === 1 ? '' : 's'}. Delete anyway?`,
        'HAS_OPEN_TICKETS'
      );
    }
  }

  // Historical tickets are kept (never cascade-deleted) but must not be left
  // pointing at a contact id that no longer exists.
  await sequelize.transaction(async (t) => {
    await Ticket.update({ contactId: null }, { where: { contactId: contact.id }, transaction: t });
    await contact.destroy({ transaction: t });
  });
  await writeAudit(req, 'contact.delete', 'Contact', contact.id, { displayName: contact.displayName });
  res.json({ ok: true });
});

// GET /contacts/:id/tickets
const listTickets = asyncHandler(async (req, res) => {
  const contact = await Contact.findByPk(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  if (!(await canAccessContact(req.user, contact))) {
    throw new ApiError(403, 'You do not have access to this contact', 'FORBIDDEN');
  }

  const { page, limit, offset } = parsePagination(req, { defaultLimit: SUBLIST_LIMIT, maxLimit: SUBLIST_MAX });
  const { rows, count } = await Ticket.findAndCountAll({
    where: andWhere(await ticketScopeWhere(req.user), { contactId: contact.id }),
    include: [{ model: User, as: 'assignee', attributes: userAttrs }],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
  res.json(paginated('tickets', { rows, count }, { page, limit }));
});

// GET /contacts/:id/activity
const listActivity = asyncHandler(async (req, res) => {
  const contact = await Contact.findByPk(req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  if (!(await canAccessContact(req.user, contact))) {
    throw new ApiError(403, 'You do not have access to this contact', 'FORBIDDEN');
  }

  const { page, limit, offset } = parsePagination(req, { defaultLimit: SUBLIST_LIMIT, maxLimit: SUBLIST_MAX });
  const { rows, count } = await ContactActivity.findAndCountAll({
    where: { contactId: contact.id },
    include: [{ model: User, as: 'user', attributes: userAttrs }],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit,
    offset,
  });
  res.json(paginated('activity', { rows, count }, { page, limit }));
});

// The contact page's "Support portal" block: how they sign in and what
// they're a portal admin of (portalAccess and portalLastSignInAt are plain
// columns already on the contact).
async function portalFields(contact) {
  const [withHash, companyAdmin, deptRows] = await Promise.all([
    Contact.scope('withPassword').findByPk(contact.id, { attributes: ['id', 'passwordHash', 'msObjectId'] }),
    CompanyPortalAdmin.findOne({ where: { contactId: contact.id, companyId: contact.companyId } }),
    DepartmentPortalAdmin.findAll({
      where: { contactId: contact.id },
      include: [{ model: Department, as: 'department', attributes: ['id', 'name'], where: { companyId: contact.companyId } }],
    }),
  ]);
  return {
    signInMethod: signInMethod(withHash),
    adminOf: { company: !!companyAdmin, departments: deptRows.map((r) => ({ id: r.department.id, name: r.department.name })) },
  };
}

// POST /users/:id/contact — "Make contact": copies a staff user into a contact
// of the internal company (same department), for organisations whose people
// don't come in through Microsoft 365 sync. A one-time copy: the two aren't
// linked afterwards. Needs people.edit_users (route).
const createFromUser = asyncHandler(async (req, res) => {
  const id = parseRecordId(req.params.id);
  const user = id ? await User.findByPk(id) : null;
  if (!user) throw new ApiError(404, 'User not found', 'NOT_FOUND');
  if (user.email) {
    const existing = await Contact.findOne({ where: { email: user.email }, attributes: ['id'] });
    if (existing) {
      return res.status(409).json({
        error: true, message: 'A contact with this email already exists', code: 'CONTACT_EXISTS', contactId: existing.id,
      });
    }
  }
  let first = (user.firstName || '').trim();
  let last = (user.lastName || '').trim();
  const shown = (user.displayName || '').trim() || user.username;
  if (!first && !last) {
    const parts = shown.split(/\s+/);
    first = parts.shift() || shown;
    last = parts.join(' ');
  }
  const companyId = await getInternalCompanyId();
  const dept = user.departmentId ? await findDepartmentInCompany(user.departmentId, companyId) : null;
  const contact = await Contact.create({
    firstName: first,
    lastName: last,
    displayName: shown || `${first} ${last}`.trim(),
    email: user.email || null,
    phone: normalizePhone(user.phone),
    phoneExt: user.phoneExt || null,
    companyId,
    departmentId: dept ? dept.id : null,
    jobTitle: user.jobTitle || null,
    assignedTo: req.user.id,
    createdBy: req.user.id,
  });
  await writeAudit(req, 'contact.create', 'Contact', contact.id, { displayName: contact.displayName, fromUserId: user.id });
  await logContactActivity(contact.id, req.user.id, 'created', { displayName: contact.displayName });
  return res.status(201).json({ contact: await Contact.findByPk(contact.id, { include: contactInclude }) });
});

// POST /contacts/:id/portal-invite — turns portal access on and emails the
// contact a one-time link to set their password (spec 7, verification link).
// Needs portal.manage (route) and the contact in the caller's reach (company
// fence + contact scope); out of reach looks the same as missing.
const sendPortalInvite = asyncHandler(async (req, res) => {
  const contact = await findAccessibleContact(req.user, req.params.id);
  if (!contact) throw new ApiError(404, 'Contact not found', 'NOT_FOUND');
  if (!contact.email) throw new ApiError(400, 'This contact has no email address to send the invite to', 'VALIDATION_ERROR');
  if (contact.msObjectId) throw new ApiError(400, 'This contact signs in with Microsoft, so there is no invite to send', 'USE_MICROSOFT');
  if (contact.status !== 'active') throw new ApiError(400, 'This contact is inactive', 'VALIDATION_ERROR');
  // The invite is to the contact's own company's portal (CS), which must be open.
  const company = await Company.findByPk(contact.companyId);
  if (!portalOpen(company)) {
    throw new ApiError(409, `Turn on ${company ? `${company.name}'s` : 'the company\'s'} portal first (its page, Setup › Portal)`, 'PORTAL_CLOSED');
  }

  const { token, expiresAt } = await issuePortalToken(contact.id, 'invite');
  let sent;
  try {
    sent = await sendPortalLink('invite', contact, company, token);
  } catch (err) {
    await PortalToken.update({ usedAt: new Date() }, { where: { contactId: contact.id, kind: 'invite', usedAt: null } });
    throw new ApiError(502, `The invite email could not be sent: ${err.message}`, err.code || 'EMAIL_FAILED');
  }
  if (!sent) {
    await PortalToken.update({ usedAt: new Date() }, { where: { contactId: contact.id, kind: 'invite', usedAt: null } });
    throw new ApiError(409, 'The "Portal invite" email template is switched off (Settings → Email templates)', 'TEMPLATE_DISABLED');
  }
  if (!contact.portalAccess) {
    await contact.update({ portalAccess: true });
    await writeAudit(req, 'portal.access_changed', 'Contact', contact.id, { portalAccess: true });
  }
  await writeAudit(req, 'portal.invite_sent', 'Contact', contact.id, { email: contact.email });
  await logContactActivity(contact.id, req.user.id, 'updated', { fields: ['portalInvite'] });
  res.json({ ok: true, expiresAt });
});

module.exports = {
  createFromUser,
  sendPortalInvite,
  list,
  alphaIndex,
  create,
  get,
  update,
  assignDepartment,
  remove,
  listTickets,
  listActivity,
};
