const { Op } = require('sequelize');
const {
  Ticket, Project, User, TimeEntry, Notification, TicketActivity, ProjectActivity, DashboardLayout, Asset,
  License, Contract,
  TicketSla, SlaPolicy, Contact, Company,
} = require('../models');
const { ApiError, asyncHandler } = require('../middleware/error');
const { syncDerivedNotifications } = require('../services/notifications');
const { getTicketStatusBuckets } = require('../services/statusBehavior');
const { orgTimeZone, orgToday, todayInZone, addDays, zoneDayStart } = require('../utils/orgTime');
const { computeProjectCompletion } = require('../services/projectCompletion');
const { hasPermission, companyScopeWhere, departmentsFor } = require('../services/permissionService');
const { andWhere, isEmpty, ticketScopeWhere } = require('../services/recordScope');
const { slaFilterWhere, toSlaView } = require('../services/sla/slaView');
const { ledgerCompanyWhere } = require('./reports/shared');
const { getUserPerformanceStats, getTeamHappiness } = require('../services/csatStatsService');
const { getAllSettings } = require('./settingsController');
const { getSubscriptionRenewals } = require('../services/assetSubscriptionService');
const { ticketNumberOf } = require('../services/tickets/numbers');

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// The instants at which this week and last week began (Monday 00:00 on the
// organization's calendar), plus today's date there.
async function weekBounds() {
  const tz = await orgTimeZone();
  const today = todayInZone(tz);
  const day = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const monday = addDays(today, day === 0 ? -6 : 1 - day);
  return { today, thisWeekStart: zoneDayStart(monday, tz), lastWeekStart: zoneDayStart(addDays(monday, -7), tz) };
}

// `behaviorByName` is the Map<statusName, behaviorType> for the current
// ticket_statuses table — passed in rather than a hardcoded list so a
// custom/renamed status is classified correctly the moment it exists.
function displayStatus(ticket, behaviorByName, today) {
  if (behaviorByName.get(ticket.status) === 'closed') return 'closed';
  if (ticket.dueDate && ticket.dueDate < today) return 'overdue';
  if (behaviorByName.get(ticket.status) === 'on_hold') return 'on_hold';
  return 'open';
}

// green (>14 days out), amber (<=14 days), red (overdue), none (no due date).
function dueDateBadge(dueDate, today) {
  if (!dueDate) return 'none';
  const days = Math.round((new Date(dueDate) - new Date(today)) / 86400000);
  if (days < 0) return 'red';
  if (days <= 14) return 'amber';
  return 'green';
}

// Project completion is tracked project-wide (closed ProjectTasks / total
// ProjectTasks — see services/projectCompletion.js), regardless of which
// user's view is requesting it.
async function projectHealthFor(projectWhere) {
  const projects = await Project.findAll({ where: projectWhere, order: [['dueDate', 'ASC']] });
  const today = await orgToday();

  return Promise.all(
    projects.map(async (project) => {
      const { percent, totalTasks, closedTasks } = await computeProjectCompletion(project.id);
      return {
        id: project.id,
        name: project.name,
        dueDate: project.dueDate,
        dueBadge: dueDateBadge(project.dueDate, today),
        totalTasks,
        closedTasks,
        openTasks: totalTasks - closedTasks,
        percent,
      };
    })
  );
}

async function statsForUser(userId, scopeField, buckets, companyWhere = {}) {
  const { today, thisWeekStart, lastWeekStart } = await weekBounds();

  const [openTickets, overdueTickets, highPriorityOpen, closedThisWeek, closedLastWeek] = await Promise.all([
    Ticket.count({ where: andWhere({ [scopeField]: userId, status: { [Op.in]: buckets.open } }, companyWhere) }),
    Ticket.count({
      // Only OPEN tickets can be "overdue" — archived/closed tickets are
      // hidden from this count rather than lumped in via a NOT-closed check.
      where: andWhere({ [scopeField]: userId, status: { [Op.in]: buckets.open }, dueDate: { [Op.lt]: today } }, companyWhere),
    }),
    Ticket.count({
      where: andWhere({
        [scopeField]: userId,
        status: { [Op.in]: buckets.open },
        priority: { [Op.in]: ['high', 'critical'] },
      }, companyWhere),
    }),
    Ticket.count({ where: andWhere({ [scopeField]: userId, resolvedAt: { [Op.gte]: thisWeekStart } }, companyWhere) }),
    Ticket.count({
      where: andWhere({ [scopeField]: userId, resolvedAt: { [Op.gte]: lastWeekStart, [Op.lt]: thisWeekStart } }, companyWhere),
    }),
  ]);

  return {
    openTickets,
    overdueTickets,
    highPriorityOpen,
    closedThisWeek,
    closedLastWeek,
    closedDelta: closedThisWeek - closedLastWeek,
  };
}

// `extraWhere` narrows every count to a department (or any other Ticket
// column filter) — an empty object (the default) means system-wide, as before.
async function systemStats(buckets, extraWhere = {}) {
  const { today, thisWeekStart, lastWeekStart } = await weekBounds();

  const [openTickets, overdueTickets, unassignedTickets, closedThisWeek, closedLastWeek] = await Promise.all([
    Ticket.count({ where: andWhere(extraWhere, { status: { [Op.in]: buckets.open }  }) }),
    Ticket.count({ where: andWhere(extraWhere, { status: { [Op.in]: buckets.open }, dueDate: { [Op.lt]: today }  }) }),
    Ticket.count({ where: andWhere(extraWhere, { assigneeId: null, status: { [Op.in]: buckets.open }  }) }),
    Ticket.count({ where: andWhere(extraWhere, { resolvedAt: { [Op.gte]: thisWeekStart }  }) }),
    Ticket.count({ where: andWhere(extraWhere, { resolvedAt: { [Op.gte]: lastWeekStart, [Op.lt]: thisWeekStart }  }) }),
  ]);

  return {
    openTickets,
    overdueTickets,
    unassignedTickets,
    closedThisWeek,
    closedLastWeek,
    closedDelta: closedThisWeek - closedLastWeek,
  };
}

async function ticketsForUser(userId, scopeField, behaviorByName, companyWhere = {}) {
  const tickets = await Ticket.findAll({
    where: andWhere({ [scopeField]: userId }, companyWhere),
    order: [['updatedAt', 'DESC']],
    limit: 20,
  });
  const today = await orgToday();
  return tickets.map((t) => ({
    id: t.id,
    ticketNumber: ticketNumberOf(t),
    title: t.title,
    status: t.status,
    displayStatus: displayStatus(t, behaviorByName, today),
    priority: t.priority,
    dueDate: t.dueDate,
    updatedAt: t.updatedAt,
  }));
}

async function notificationsForUser(userId) {
  await syncDerivedNotifications(userId);
  return Notification.findAll({
    where: { userId },
    order: [['createdAt', 'DESC']],
    limit: 20,
  });
}

// This week's hours (Monday first) on the organization's calendar, by work
// date, every day — ticket and project time alike (Q12).
// Fenced to the companies the viewer can reach, through each entry's ticket or project.
async function hoursForUser(userId, viewer) {
  const today = todayInZone(await orgTimeZone());
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = WEEKDAYS.map((label, i) => ({ label, date: addDays(today, i - sinceMonday) }));
  const entries = await TimeEntry.findAll({
    where: andWhere(
      { userId, entryDate: { [Op.gte]: days[0].date, [Op.lte]: days[6].date } },
      await ledgerCompanyWhere(viewer),
    ),
    include: [
      { model: Ticket, as: 'ticket', attributes: [], required: false },
      { model: Project, as: 'project', attributes: [], required: false },
    ],
    attributes: ['entryDate', 'durationSeconds'],
  });
  const byDay = days.map(({ label, date }) => {
    const seconds = entries.filter((e) => e.entryDate === date).reduce((sum, e) => sum + e.durationSeconds, 0);
    return { day: label, hours: Math.round((seconds / 3600) * 10) / 10 };
  });
  const total = Math.round(byDay.reduce((sum, d) => sum + d.hours, 0) * 10) / 10;
  return { total, byDay };
}

// Small admin-dashboard "Assets" summary — same counts as GET /assets/stats,
// duplicated here rather than imported (it's a 3-query helper, not worth a
// shared service module for).
async function assetsSummaryStats(companyWhere = {}) {
  const scoped = (where) => ({ where: andWhere(where, companyWhere) });
  const todayStr = await orgToday();
  const in90Str = addDays(todayStr, 90);
  const in30Str = addDays(todayStr, 30);
  const in60Str = addDays(todayStr, 60);
  const [dueForReplacement, expiredWarranty, totalActive, renewingSoon, licensesExpiringSoon, contractsRenewingSoon] = await Promise.all([
    Asset.count(scoped({ replacementPlanDate: { [Op.ne]: null, [Op.lte]: in90Str } })),
    Asset.count(scoped({ warrantyExpiryDate: { [Op.ne]: null, [Op.lt]: todayStr } })),
    Asset.count(scoped({ status: 'active' })),
    getSubscriptionRenewals({ withinDays: 30, where: companyWhere }),
    License.count(scoped({ expiryDate: { [Op.ne]: null, [Op.gte]: todayStr, [Op.lte]: in30Str } })),
    Contract.count(scoped({
      [Op.or]: [
        { renewalDate: { [Op.ne]: null, [Op.gte]: todayStr, [Op.lte]: in60Str } },
        { renewalDate: null, endDate: { [Op.ne]: null, [Op.gte]: todayStr, [Op.lte]: in60Str } },
      ],
    })),
  ]);
  return {
    dueForReplacement, expiredWarranty, totalActive, subscriptionsRenewingSoon: renewingSoon.length,
    licensesExpiringSoon, contractsRenewingSoon,
  };
}

async function teamWorkload(buckets, extraUserWhere = {}, companyWhere = {}) {
  const staffUsers = await User.findAll({
    where: { role: { [Op.in]: ['admin', 'technician'] }, ...extraUserWhere },
    attributes: ['id', 'displayName'],
  });
  const rows = await Promise.all(
    staffUsers.map(async (u) => ({
      userId: u.id,
      displayName: u.displayName,
      openCount: await Ticket.count({ where: andWhere({ assigneeId: u.id, status: { [Op.in]: buckets.open } }, companyWhere) }),
    }))
  );
  return rows.sort((a, b) => b.openCount - a.openCount);
}

// Only these TicketActivity/ProjectActivity `action` values are meaningful
// enough to show on the dashboard feed — everything else (type/team/dept/
// dueDate changes, attachments, time logged, relations, custom fields, task
// created/deleted, expenses, materials, members, files) is real activity but
// too granular/low-value for an at-a-glance feed. The per-ticket/per-project
// Activity tabs (unaffected by this) remain the complete record.
const MEANINGFUL_TICKET_ACTIONS = ['created', 'status', 'assigneeId', 'priority', 'comment'];
const MEANINGFUL_PROJECT_ACTIONS = ['project_created', 'status_changed', 'task_closed'];
const GROUP_WINDOW_MS = 5 * 60 * 1000;
// How a ticket not opened by staff arrived, for the activity feed.
const ARRIVED = {
  agent: 'from the PRISM tray', portal: 'in the portal', email: 'by email', recurring: 'on its schedule',
};

function isClosedStatusName(name, buckets) {
  if (!name) return false;
  return buckets.closed.some((n) => n.toLowerCase() === String(name).toLowerCase());
}

// Ticket-side event -> { colorKey, verb, suffix }. `toValue`/`fromValue` are
// already resolved, human-readable display strings (see services/ticketActivity.js).
function describeTicketAction(action, fromValue, toValue, buckets) {
  if (action === 'created') return { colorKey: 'created', verb: 'opened' };
  if (action === 'comment') return { colorKey: 'comment', verb: 'replied on' };
  if (action === 'priority') return { colorKey: 'priority', verb: 'changed priority of', suffix: toValue ? `to ${toValue}` : null };
  if (action === 'assigneeId') {
    return toValue
      ? { colorKey: 'assigned', verb: 'assigned', suffix: `to ${toValue}` }
      : { colorKey: 'assigned', verb: 'unassigned' };
  }
  if (action === 'status') {
    if (isClosedStatusName(toValue, buckets)) return { colorKey: 'closed', verb: 'closed' };
    return { colorKey: 'status', verb: 'changed', suffix: toValue ? `to ${toValue}` : null };
  }
  return { colorKey: 'status', verb: 'updated' };
}

function describeProjectAction(action, detail) {
  if (action === 'project_created') return { colorKey: 'created', verb: 'created project' };
  if (action === 'status_changed') return { colorKey: 'status', verb: 'changed', suffix: detail?.to ? `to ${detail.to}` : null };
  if (action === 'task_closed') return { colorKey: 'closed', verb: `completed task "${detail?.title || 'task'}" on` };
  return { colorKey: 'status', verb: 'updated' };
}

// Collapses consecutive events (already sorted newest-first) by the same
// user, on the same target, of the same action, when each is within 5
// minutes of the previous one kept in the run — a chain of rapid edits (each
// gap <=5min) collapses into a single entry even if the first-to-last span
// exceeds 5 minutes, matching "duplicate consecutive events... within 5
// minutes" rather than a fixed rolling window anchored to the first event.
function groupEvents(events) {
  const groups = [];
  for (const ev of events) {
    const last = groups[groups.length - 1];
    const sameBucket = last
      && last.userId === ev.userId
      && last.targetType === ev.targetType
      && last.targetId === ev.targetId
      && last.action === ev.action
      && Math.abs(new Date(last.chainAt) - new Date(ev.occurredAt)) <= GROUP_WINDOW_MS;
    if (sameBucket) {
      last.count += 1;
      last.chainAt = ev.occurredAt;
    } else {
      groups.push({ ...ev, count: 1, chainAt: ev.occurredAt });
    }
  }
  return groups.map(({ chainAt, ...rest }) => rest);
}

// Recent, meaningful events across tickets and projects, newest first, with
// rapid repeated actions collapsed (see groupEvents). `ticketWhere`/
// `projectWhere` (default: no filter) narrow both to a department for the
// department-manager dashboard. Fetches a wider window than `limit` since
// grouping only shrinks the result, then paginates over the grouped list.
async function activityFeed(buckets, ticketWhere = {}, projectWhere = {}, { limit = 20, offset = 0 } = {}) {
  const fetchLimit = (limit + offset) * 3 + 30;

  let ticketIdSet = null;
  if (!isEmpty(ticketWhere)) {
    const rows = await Ticket.findAll({ where: ticketWhere, attributes: ['id'], raw: true });
    ticketIdSet = new Set(rows.map((r) => r.id));
  }
  let projectIdSet = null;
  if (!isEmpty(projectWhere)) {
    const rows = await Project.findAll({ where: projectWhere, attributes: ['id'], raw: true });
    projectIdSet = new Set(rows.map((r) => r.id));
  }

  const ticketActWhere = { action: { [Op.in]: MEANINGFUL_TICKET_ACTIONS } };
  if (ticketIdSet) ticketActWhere.ticketId = { [Op.in]: [...ticketIdSet] };
  const projectActWhere = { action: { [Op.in]: MEANINGFUL_PROJECT_ACTIONS } };
  if (projectIdSet) projectActWhere.projectId = { [Op.in]: [...projectIdSet] };

  const [ticketActs, projectActs] = await Promise.all([
    TicketActivity.findAll({
      where: ticketActWhere,
      include: [
        { model: User, as: 'user', attributes: ['id', 'displayName'] },
        {
          model: Ticket,
          as: 'ticket',
          attributes: ['id', 'number', 'title', 'source'],
          include: [{ model: Contact, as: 'contact', attributes: ['id', 'displayName', 'isPlaceholder'] }],
        },
      ],
      // `id DESC` breaks ties deterministically — MariaDB's DATETIME here has
      // only second precision, so several activity rows from a rapid burst
      // of edits (e.g. two PATCHes in the same request-handling second) can
      // share an identical createdAt, making createdAt-only DESC ordering
      // (and therefore the grouping logic that walks this order) unstable.
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: fetchLimit,
    }),
    ProjectActivity.findAll({
      where: projectActWhere,
      include: [
        { model: User, as: 'user', attributes: ['id', 'displayName'] },
        { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
      ],
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: fetchLimit,
    }),
  ]);

  const fromTickets = ticketActs
    .filter((a) => a.ticket)
    .map((a) => {
      const { colorKey, verb, suffix } = describeTicketAction(a.action, a.fromValue, a.toValue, buckets);
      // A ticket that came in from the tray, the portal, email or a schedule
      // was opened by its contact (or by PRISM), not by the account PRISM
      // creates such tickets with (found walking through the app, 2026-11-12).
      const via = a.action === 'created' ? ARRIVED[a.ticket.source] : null;
      const contact = a.ticket.contact && !a.ticket.contact.isPlaceholder ? a.ticket.contact.displayName : null;
      const arrivedName = via ? (a.ticket.source === 'recurring' ? 'PRISM' : (contact || 'Someone')) : null;
      return {
        id: `ticket-${a.id}`,
        userId: a.userId,
        actorName: arrivedName || a.user?.displayName || 'System',
        colorKey,
        verb,
        suffix: via || suffix || null,
        targetType: 'ticket',
        targetId: a.ticket.id,
        targetLabel: `${ticketNumberOf(a.ticket)} ${a.ticket.title}`,
        action: a.action,
        occurredAt: a.createdAt,
      };
    });

  const fromProjects = projectActs
    .filter((a) => a.project)
    .map((a) => {
      const { colorKey, verb, suffix } = describeProjectAction(a.action, a.detail);
      return {
        id: `project-${a.id}`,
        userId: a.userId,
        actorName: a.user?.displayName || 'System',
        colorKey,
        verb,
        suffix: suffix || null,
        targetType: 'project',
        targetId: a.project.id,
        targetLabel: `${a.project.projectCode} ${a.project.name}`,
        action: a.action,
        occurredAt: a.createdAt,
      };
    });

  const merged = [...fromTickets, ...fromProjects].sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
  const grouped = groupEvents(merged);
  return {
    events: grouped.slice(offset, offset + limit),
    hasMore: grouped.length > offset + limit,
  };
}

// Shared by GET /dashboard and GET /dashboard/activity: whether the caller
// sees the system-wide or department-scoped variant of the dashboard.
async function resolveDashboardScope(userId) {
  const [canViewAllTickets, canViewAllProjects, canViewDeptTickets, canViewDeptProjects] = await Promise.all([
    hasPermission(userId, 'tickets.view_all'),
    hasPermission(userId, 'projects.view_all'),
    hasPermission(userId, 'tickets.view_department'),
    hasPermission(userId, 'projects.view_department'),
  ]);
  const isSystemView = canViewAllTickets || canViewAllProjects;
  const isDepartmentView = !isSystemView && (canViewDeptTickets || canViewDeptProjects);
  return { isSystemView, isDepartmentView };
}

// The departments a department dashboard covers: whose tickets, whose
// projects, and whose people (either of those).
async function dashboardDepartments(user) {
  const [tickets, projects] = await Promise.all([
    departmentsFor(user, 'tickets.view_department'), departmentsFor(user, 'projects.view_department'),
  ]);
  return { tickets, projects, people: [...new Set([...tickets, ...projects])] };
}

// GET /dashboard?userId= — everything the dashboard page needs in one round
// trip. Modes:
//   admin_system     — tickets.view_all or projects.view_all, no userId:
//                      system-wide stats/workload/activity
//   admin_department — tickets.view_department or projects.view_department
//                      (but not view_all), no userId: same shape as
//                      admin_system but narrowed to the caller's department
//   admin_filtered   — either of the above, userId given: that user's
//                      tech-mode dashboard (department viewers may only
//                      target users in their own department)
//   tech             — neither: the logged-in user's own dashboard
// "SLA at risk" panel: open tickets in `where` with a breached or at-risk
// clock, most urgent (soonest due) first.
const SLA_PANEL_LIMIT = 10;
async function slaAtRiskFor(buckets, where) {
  const now = new Date();
  const base = andWhere(where, { status: { [Op.in]: buckets.open } });
  const tickets = await Ticket.findAll({
    where: andWhere(base, { [Op.or]: [slaFilterWhere('breached', now), slaFilterWhere('at_risk', now)] }),
    attributes: ['id', 'number', 'title', 'priority', 'status', 'assigneeId'],
    include: [
      { model: TicketSla, as: 'sla', required: true, include: [{ model: SlaPolicy, as: 'policy', attributes: ['id', 'name'] }] },
      { model: User, as: 'assignee', attributes: ['id', 'displayName'] },
    ],
    limit: 200,
  });
  const dueOf = (t) => (t.sla.worst ? new Date(t.sla.worst.dueAt).getTime() : Infinity);
  return tickets
    .map((t) => ({
      id: t.id, ticketNumber: ticketNumberOf(t), title: t.title, priority: t.priority, status: t.status, assignee: t.assignee, sla: toSlaView(t.sla, now),
    }))
    .sort((a, b) => dueOf(a) - dueOf(b))
    .slice(0, SLA_PANEL_LIMIT);
}

// "Needs attention": open tickets someone has to act on: an SLA breached or
// at risk, nobody assigned, or a category the person wasn't sure of.
// Breached first, then at risk (soonest due first), then the oldest others.
const ATTENTION_LIMIT = 8;
async function needsAttentionFor(buckets, where) {
  const now = new Date();
  const tickets = await Ticket.findAll({
    where: andWhere(where, {
      status: { [Op.in]: buckets.open },
      [Op.or]: [slaFilterWhere('breached', now), slaFilterWhere('at_risk', now), { assigneeId: null }, { categoryUnsure: true }],
    }),
    attributes: ['id', 'number', 'title', 'priority', 'status', 'assigneeId', 'categoryUnsure', 'createdAt'],
    include: [
      { model: TicketSla, as: 'sla', required: false, include: [{ model: SlaPolicy, as: 'policy', attributes: ['id', 'name'] }] },
      { model: User, as: 'assignee', attributes: ['id', 'displayName'] },
      { model: Contact, as: 'contact', attributes: ['id', 'displayName'] },
      { model: Company, as: 'company', attributes: ['id', 'name'] },
    ],
    order: [['createdAt', 'ASC']],
    limit: 200,
  });
  const rank = { breached: 0, at_risk: 1 };
  const rows = tickets.map((t) => {
    const sla = t.sla ? toSlaView(t.sla, now) : null;
    const state = sla?.worst?.state;
    return {
      id: t.id,
      ticketNumber: ticketNumberOf(t),
      title: t.title,
      priority: t.priority,
      status: t.status,
      assignee: t.assignee,
      contact: t.contact ? { id: t.contact.id, displayName: t.contact.displayName } : null,
      company: t.company ? { id: t.company.id, name: t.company.name } : null,
      categoryUnsure: !!t.categoryUnsure,
      sla: state === 'breached' || state === 'at_risk' ? sla : null,
      order: [rank[state] ?? 2, state in rank ? new Date(sla.worst.dueAt).getTime() : new Date(t.createdAt).getTime()],
    };
  });
  rows.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]);
  return { total: rows.length, tickets: rows.slice(0, ATTENTION_LIMIT).map(({ order, ...t }) => t) };
}

const get = asyncHandler(async (req, res) => {
  // Asking for your own is your own dashboard, not "viewing someone".
  const asked = req.query.userId ? parseInt(req.query.userId, 10) : null;
  const requestedUserId = asked && asked !== req.user.id ? asked : null;
  const own = asked === req.user.id;

  const { isSystemView, isDepartmentView } = await resolveDashboardScope(req.user.id);
  // The company fence follows the viewer: whatever dashboard is shown, it
  // only counts records in companies the viewer can reach.
  const companyWhere = await companyScopeWhere(req.user);

  if (requestedUserId && !isSystemView && !isDepartmentView) {
    throw new ApiError(403, "You don't have permission to view another user's dashboard", 'FORBIDDEN');
  }

  // Fetched once per request and threaded through every stat below, so a
  // custom or renamed status is reflected immediately with no extra queries.
  const buckets = await getTicketStatusBuckets();
  const behaviorByName = new Map();
  buckets.open.forEach((name) => behaviorByName.set(name, 'open'));
  buckets.closed.forEach((name) => behaviorByName.set(name, 'closed'));
  buckets.archived.forEach((name) => behaviorByName.set(name, 'archived'));
  buckets.onHold.forEach((name) => behaviorByName.set(name, 'on_hold'));

  if (requestedUserId && isDepartmentView) {
    const targetCheck = await User.findByPk(requestedUserId, { attributes: ['id', 'departmentId'] });
    if (!targetCheck || !(await dashboardDepartments(req.user)).people.includes(targetCheck.departmentId)) {
      throw new ApiError(403, 'You can only view dashboards for users in your department', 'FORBIDDEN');
    }
  }

  if (isSystemView && !requestedUserId && !own) {
    const settings = await getAllSettings();
    const minResponses = Number(settings['csat.minTicketsToShowRating']) || 3;
    const [stats, projectHealth, workload, activity, teamHappiness, assetsSummary, slaAtRisk, needsAttention] = await Promise.all([
      systemStats(buckets, companyWhere),
      projectHealthFor(companyWhere),
      teamWorkload(buckets, {}, companyWhere),
      activityFeed(buckets, companyWhere, companyWhere),
      getTeamHappiness({ companyWhere }),
      assetsSummaryStats(companyWhere),
      slaAtRiskFor(buckets, andWhere(await ticketScopeWhere(req.user), companyWhere)),
      needsAttentionFor(buckets, andWhere(await ticketScopeWhere(req.user), companyWhere)),
    ]);
    return res.json({
      mode: 'admin_system',
      viewingUser: null,
      stats,
      projectHealth,
      teamWorkload: workload,
      activity: activity.events,
      activityHasMore: activity.hasMore,
      teamHappiness: teamHappiness.map((t) => ({ ...t, showRating: t.responseCount >= minResponses })),
      assetsSummary,
      slaAtRisk,
      needsAttention,
    });
  }

  if (isDepartmentView && !requestedUserId && !own) {
    const depts = await dashboardDepartments(req.user);
    const deptProjectWhere = { [Op.or]: [{ ownerDepartmentId: depts.projects }, { forDepartmentId: depts.projects }] };
    const settings = await getAllSettings();
    const minResponses = Number(settings['csat.minTicketsToShowRating']) || 3;
    const [stats, projectHealth, workload, activity, teamHappiness, slaAtRisk, needsAttention] = await Promise.all([
      systemStats(buckets, andWhere({ departmentId: depts.tickets }, companyWhere)),
      projectHealthFor(andWhere(deptProjectWhere, companyWhere)),
      teamWorkload(buckets, { departmentId: depts.people }, companyWhere),
      activityFeed(buckets, andWhere({ departmentId: depts.tickets }, companyWhere), andWhere(deptProjectWhere, companyWhere)),
      getTeamHappiness({ departmentId: depts.people, companyWhere }),
      slaAtRiskFor(buckets, andWhere({ departmentId: depts.tickets }, andWhere(await ticketScopeWhere(req.user), companyWhere))),
      needsAttentionFor(buckets, andWhere({ departmentId: depts.tickets }, andWhere(await ticketScopeWhere(req.user), companyWhere))),
    ]);
    return res.json({
      mode: 'admin_department',
      viewingUser: null,
      stats,
      projectHealth,
      teamWorkload: workload,
      activity: activity.events,
      activityHasMore: activity.hasMore,
      teamHappiness: teamHappiness.map((t) => ({ ...t, showRating: t.responseCount >= minResponses })),
      slaAtRisk,
      needsAttention,
    });
  }

  const targetId = requestedUserId || req.user.id;
  const targetUser = requestedUserId ? await User.findByPk(targetId) : req.user;
  if (!targetUser) throw new ApiError(404, 'User not found', 'NOT_FOUND');

  // Every PRISM user is staff now — "my work" is always what's assigned to me.
  const scopeField = 'assigneeId';

  const taskProjectRows = await Ticket.findAll({
    where: andWhere({ [scopeField]: targetId, projectId: { [Op.ne]: null } }, companyWhere),
    attributes: ['projectId'],
    group: ['projectId'],
    raw: true,
  });
  const taskProjectIds = taskProjectRows.map((r) => r.projectId);

  const [stats, tickets, notifications, projectHealth, hours, myRatingsRaw, settings, slaAtRisk, needsAttention] = await Promise.all([
    statsForUser(targetId, scopeField, buckets, companyWhere),
    ticketsForUser(targetId, scopeField, behaviorByName, companyWhere),
    notificationsForUser(targetId),
    taskProjectIds.length ? projectHealthFor(andWhere({ id: { [Op.in]: taskProjectIds } }, companyWhere)) : [],
    hoursForUser(targetId, req.user),
    getUserPerformanceStats(targetId, {}, companyWhere),
    getAllSettings(),
    slaAtRiskFor(buckets, andWhere({ [scopeField]: targetId }, andWhere(await ticketScopeWhere(req.user), companyWhere))),
    // Theirs, and the ones nobody has taken yet (as far as the viewer sees tickets).
    needsAttentionFor(buckets, andWhere({ [Op.or]: [{ [scopeField]: targetId }, { assigneeId: null }] }, andWhere(await ticketScopeWhere(req.user), companyWhere))),
  ]);
  const minResponses = Number(settings['csat.minTicketsToShowRating']) || 3;

  res.json({
    mode: requestedUserId ? 'admin_filtered' : 'tech',
    viewingUser: { id: targetUser.id, displayName: targetUser.displayName },
    stats,
    tickets,
    notifications,
    projectHealth,
    hours,
    myRatings: { ...myRatingsRaw, showRating: myRatingsRaw.responseCount >= minResponses },
    slaAtRisk,
    needsAttention,
  });
});

// GET /dashboard/activity?offset= — "Load more" pagination for the activity
// feed panel, reusing the same system/department scope rules as GET /dashboard.
const activityMore = asyncHandler(async (req, res) => {
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

  const { isSystemView, isDepartmentView } = await resolveDashboardScope(req.user.id);
  if (!isSystemView && !isDepartmentView) {
    throw new ApiError(403, "You don't have permission to view the activity feed", 'FORBIDDEN');
  }

  const buckets = await getTicketStatusBuckets();
  const companyWhere = await companyScopeWhere(req.user);
  let activity;
  if (isSystemView) {
    activity = await activityFeed(buckets, companyWhere, companyWhere, { offset });
  } else {
    const depts = await dashboardDepartments(req.user);
    const deptProjectWhere = { [Op.or]: [{ ownerDepartmentId: depts.projects }, { forDepartmentId: depts.projects }] };
    activity = await activityFeed(buckets, andWhere({ departmentId: depts.tickets }, companyWhere), andWhere(deptProjectWhere, companyWhere), { offset });
  }
  res.json({ activity: activity.events, activityHasMore: activity.hasMore });
});

// GET /dashboard/layout — the caller's saved dashboard panel layout, or null
// if they haven't customized it (frontend falls back to the default layout).
const getLayout = asyncHandler(async (req, res) => {
  const row = await DashboardLayout.findOne({ where: { userId: req.user.id } });
  res.json({ layout: row ? row.layout : null });
});

// PUT /dashboard/layout { layout } — upserts the caller's layout. `layout` is
// an opaque JSON blob owned entirely by the frontend (panel order/sizes/hidden).
const saveLayout = asyncHandler(async (req, res) => {
  const { layout } = req.body || {};
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) {
    throw new ApiError(400, 'layout must be an object', 'VALIDATION_ERROR');
  }
  const [row, created] = await DashboardLayout.findOrCreate({ where: { userId: req.user.id }, defaults: { layout } });
  if (!created) {
    row.layout = layout;
    await row.save();
  }
  res.json({ layout: row.layout });
});

// DELETE /dashboard/layout — "Reset to default": removes the saved
// customization so the frontend's built-in default layout applies again.
const resetLayout = asyncHandler(async (req, res) => {
  await DashboardLayout.destroy({ where: { userId: req.user.id } });
  res.json({ ok: true });
});

module.exports = { get, activityMore, getLayout, saveLayout, resetLayout };
