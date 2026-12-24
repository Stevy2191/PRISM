// Mounts all API v1 routes. Auth + public settings are open; everything else
// sits behind the `authenticate` (+ forced-password-change) guard.
const express = require('express');
const { authenticate } = require('../middleware/auth');
const { blockUntilPasswordChanged, requireAccess } = require('../middleware/role');
const { globalLimiter } = require('../middleware/rateLimit');

const authRoutes = require('./auth');
const usersRoutes = require('./users');
const rolesRoutes = require('./roles');
const permissionsRoutes = require('./permissions');
const departmentsRoutes = require('./departments');
const companiesRoutes = require('./companies');
const projectsRoutes = require('./projects');
const projectTemplatesRoutes = require('./projectTemplates');
const ticketsRoutes = require('./tickets');
const apikeysRoutes = require('./apikeys');
const reportsRoutes = require('./reports');
const blueprintsRoutes = require('./blueprints');
const settingsRoutes = require('./settings');
const teamsRoutes = require('./teams');
const customFieldsRoutes = require('./customFields');
const timerRoutes = require('./timer');
const taskStatuses = require('../controllers/taskStatusesController');
const workTypes = require('../controllers/workTypesController');
const { requirePermission } = require('../middleware/requirePermission');
const dashboardRoutes = require('./dashboard');
const preferencesRoutes = require('./preferences');
const agentNoticesRoutes = require('./agentNotices');
const notificationsRoutes = require('./notifications');
const savedFiltersRoutes = require('./savedFilters');
const contactsRoutes = require('./contacts');
const ticketStatusesRoutes = require('./ticketStatuses');
const projectStatusesRoutes = require('./projectStatuses');
const workCatalog = require('../controllers/workCatalogController');
const auditLogRoutes = require('./auditLog');
const workflowRulesRoutes = require('./workflowRules');
const searchRoutes = require('./search');
const adSyncRoutes = require('./adSync');
const calendarRoutes = require('./calendar');
const startingValuesRoutes = require('./startingValues');
const schedulesRoutes = require('./schedules');
const surveyRoutes = require('./survey');
const csatRoutes = require('./csat');
const assetsRoutes = require('./assets');
const devicesRoutes = require('./devices');
const mdmsRoutes = require('./mdms');
const formsRoutes = require('./forms');
const playbooksRoutes = require('./playbooks');
const licensesRoutes = require('./licenses');
const contractsRoutes = require('./contracts');
const knowledgeRoutes = require('./knowledge');
const ssoRoutes = require('./sso');
const ssoAdminRoutes = require('./ssoAdmin');
const cannedResponsesRoutes = require('./cannedResponses');
const ticketCategoriesRoutes = require('./ticketCategories');
const recurringTicketsRoutes = require('./recurringTickets');
const workloadRoutes = require('./workload');
const portalRoutes = require('./portal');
const agentRoutes = require('./agent');
const installRoutes = require('./install');
const oauthRoutes = require('./oauth');

const { getVersionInfo } = require('../utils/version');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true, service: 'prism-backend' }));

router.use('/auth', authRoutes);

// Fully public — contact CSAT survey links, no PRISM login involved.
router.use('/survey', surveyRoutes);
// Fully public (Phase 3): the invoice pay link, and Stripe's webhook (its
// signature is the credential). Both 404 while Customer billing is off.
router.use('/pay', require('./pay')); // eslint-disable-line global-require
router.post('/money/stripe/webhook', require('../middleware/customerBilling').requireCustomerBilling, require('../controllers/money/payLinkController').webhook); // eslint-disable-line global-require

// Fully public — single sign-on. These run before a session exists by
// necessity; protection comes from single-use expiring state rows and the
// protocol libraries' signature/nonce validation (see ssoController).
router.use('/sso', ssoRoutes);

// The client portal: contacts, never staff. Runs on its own session (app.js)
// and its own guard (routes/portal), so it sits outside the staff `guard`.
router.use('/portal', portalRoutes);

// The PRISM agent (8a): computers, not people. No session; enrollment keys and
// per-device request signatures authenticate it (routes/agent).
router.use('/agent', agentRoutes);
// Install links (8d): public; the install key in the path is the credential.
router.use('/install', installRoutes);

// Claude connections (MCP-O): PRISM as the OAuth authorization server for
// /mcp. Apps call these without a session; the consent and Owner endpoints
// inside check the staff session themselves.
router.use('/oauth', oauthRoutes);

// Settings has its own public (login branding) + admin endpoints inside it.
router.use('/settings', settingsRoutes);

// Protected routes. `guard` = authenticated AND (for local accounts) not pending a
// forced password change AND under the generous per-user request-rate backstop
// AND given a role or permission.
const guard = [authenticate, blockUntilPasswordChanged, globalLimiter, requireAccess];

// Which build this instance is running. Behind `guard` on purpose, and kept off
// the unauthenticated /health endpoint: an exact version handed to anonymous
// callers is a list of known CVEs to try. Any logged-in user may read it —
// it's the number you'd quote in a bug report, not privileged information.
router.get('/version', guard, (req, res) => res.json(getVersionInfo()));

router.use('/users', guard, usersRoutes);
// Money (Phase 3).
router.use('/money', guard, require('./money'));
router.use('/timesheets', guard, require('./timesheets')); // eslint-disable-line global-require
router.use('/roles', guard, rolesRoutes);
router.use('/permissions', guard, permissionsRoutes);
router.use('/departments', guard, departmentsRoutes);
router.use('/companies', guard, companiesRoutes);
router.use('/projects', guard, projectsRoutes);
router.use('/project-templates', guard, projectTemplatesRoutes);
router.use('/tickets', guard, ticketsRoutes);
router.use('/canned-responses', guard, cannedResponsesRoutes);
router.use('/ticket-categories', guard, ticketCategoriesRoutes);
router.use('/recurring-tickets', guard, recurringTicketsRoutes);
router.use('/workload', guard, workloadRoutes);
router.use('/apikeys', guard, apikeysRoutes);
router.use('/reports', guard, reportsRoutes);
router.use('/blueprints', guard, blueprintsRoutes);
router.use('/teams', guard, teamsRoutes);
router.use('/custom-fields', guard, customFieldsRoutes);
router.use('/timer', guard, timerRoutes);
router.use('/dashboard', guard, dashboardRoutes);
router.use('/preferences', guard, preferencesRoutes);
router.use('/agent-notices', guard, agentNoticesRoutes);
router.use('/notifications', guard, notificationsRoutes);
router.use('/saved-filters', guard, savedFiltersRoutes);
router.use('/contacts', guard, contactsRoutes);
router.use('/ticket-statuses', guard, ticketStatusesRoutes);
router.use('/project-statuses', guard, projectStatusesRoutes);
router.get('/task-statuses', guard, workCatalog.taskStatuses);
router.get('/work-types', guard, workCatalog.workTypes);
const manageStatuses = requirePermission('settings.manage_statuses');
router.post('/task-statuses', guard, manageStatuses, taskStatuses.create);
router.put('/task-statuses/reorder', guard, manageStatuses, taskStatuses.reorder);
router.patch('/task-statuses/:id', guard, manageStatuses, taskStatuses.update);
router.delete('/task-statuses/:id', guard, manageStatuses, taskStatuses.remove);
const manageSystem = requirePermission('settings.manage_system');
router.post('/work-types', guard, manageSystem, workTypes.create);
router.patch('/work-types/:id', guard, manageSystem, workTypes.update);
router.delete('/work-types/:id', guard, manageSystem, workTypes.remove);
router.use('/audit-log', guard, auditLogRoutes);
router.use('/workflow-rules', guard, workflowRulesRoutes);
router.use('/search', guard, searchRoutes);
router.use('/ad-sync', guard, adSyncRoutes);
router.use('/calendar', guard, calendarRoutes);
router.use('/sla/starting-values', guard, startingValuesRoutes);
router.use('/schedules', guard, schedulesRoutes);
router.use('/csat', guard, csatRoutes);
router.use('/assets', guard, assetsRoutes);
router.use('/devices', guard, devicesRoutes);
router.use('/mdms', guard, mdmsRoutes);
router.use('/forms', guard, formsRoutes);
router.use('/playbooks', guard, playbooksRoutes);
router.use('/licenses', guard, licensesRoutes);
router.use('/contracts', guard, contractsRoutes);
router.use('/knowledge', guard, knowledgeRoutes);
router.use('/sso-admin', guard, ssoAdminRoutes);

module.exports = router;
