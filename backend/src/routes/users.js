const express = require('express');
const contactsCtrl = require('../controllers/contactsController');
const ctrl = require('../controllers/usersController');
const access = require('../controllers/userAccessController');
const { requireRole } = require('../middleware/role');
const { requirePermission } = require('../middleware/requirePermission');
const { passwordChangeLimiter } = require('../middleware/rateLimit');

// All routes here are already behind `authenticate` (mounted in routes/index.js).
const router = express.Router();

const companyAccess = require('../controllers/companyAccessController');
const manageCompanyAccess = requirePermission('companies.manage_access');
router.get('/:id/company-access', manageCompanyAccess, companyAccess.getUserAccess);
router.put('/:id/company-access', manageCompanyAccess, companyAccess.putUserAccess);

const manageRoles = requirePermission('people.manage_roles');
const manageOverrides = requirePermission('people.manage_permission_overrides');
const viewAccess = requirePermission('people.manage_roles', 'people.manage_permission_overrides', 'people.edit_users');

router.get('/', requirePermission('people.view_own_department', 'people.view_all'), ctrl.list);
router.post('/', requirePermission('people.create_users'), ctrl.create); // create local account
router.get('/assignable', ctrl.listAssignable); // must precede /:id
router.get('/directory', ctrl.listDirectory); // must precede /:id
// Members of an allowed Active Directory group waiting for an account.
const directoryCtrl = require('../controllers/directoryAccessController');
const approveAccounts = [requirePermission('people.create_users'), requirePermission('people.manage_roles')];
router.get('/waiting', approveAccounts, directoryCtrl.listWaiting); // must precede /:id
router.post('/waiting/:id/approve', approveAccounts, directoryCtrl.approve);
router.post('/waiting/:id/decline', approveAccounts, directoryCtrl.decline);
router.get('/:id', ctrl.get); // self-or-admin enforced in controller
// "Make contact": copy this user into a contact of the internal company.
router.post('/:id/contact', requirePermission('people.edit_users'), contactsCtrl.createFromUser);
router.patch('/:id', ctrl.update); // self (profile fields) or people.edit_users (everything) — enforced in controller
router.patch('/:id/work-hours', requirePermission('settings.manage_business_hours'), ctrl.updateWorkHours);
router.patch('/:id/preferences', ctrl.updatePreferences); // self-or-admin enforced in controller
router.delete('/:id/second-step', requirePermission('people.edit_users'), ctrl.resetSecondStep);
router.delete('/:id', requireRole('admin'), ctrl.remove);

// Roles & Permissions tab
router.get('/:id/roles', manageRoles, access.listRoles);
router.post('/:id/roles', manageRoles, access.assignRole);
router.delete('/:id/roles/:roleId', manageRoles, access.removeRole);
router.get('/:id/overrides', manageOverrides, access.listOverrides);
router.post('/:id/overrides', manageOverrides, access.createOverride);
router.delete('/:id/overrides/:overrideId', manageOverrides, access.revokeOverride);
router.get('/:id/permissions', viewAccess, access.getEffectivePermissions);
// Ownership: the owner only (enforced in the controller).
router.put('/:id/owner', access.setOwnerMark);
router.post('/:id/owner/transfer', passwordChangeLimiter, access.transferOwnership);

module.exports = router;
