const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const ctrl = require('../controllers/settingsController');
const ldapCtrl = require('../controllers/ldapSettingsController');
const emailCtrl = require('../controllers/emailSettingsController');
const templatesCtrl = require('../controllers/emailTemplatesController');
const { authenticate } = require('../middleware/auth');
const { blockUntilPasswordChanged } = require('../middleware/role');
const { requirePermission } = require('../middleware/requirePermission');
const { hasPermission } = require('../services/permissionService');
const { ApiError } = require('../middleware/error');
const { requireOwner } = require('../services/ownership');
const { verifyFileSignature, scanUpload } = require('../middleware/upload');

const router = express.Router();

// Logo/favicon uploads (images only, 5MB) stored under <uploads>/branding/.
const brandingStorage = (prefix) => multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdir(ctrl.BRANDING_DIR, { recursive: true }, (err) => cb(err, ctrl.BRANDING_DIR));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.png';
    cb(null, `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});
// file.mimetype is whatever the client's multipart part declared, so it is a
// hint, not evidence — anything can claim image/png. The extension is checked
// here and the bytes actually written are checked by verifyFileSignature on
// the route, which is the part that can't be lied about.
const BRANDING_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp']);
const imageFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (/^image\//.test(file.mimetype) && BRANDING_EXTENSIONS.has(ext)) return cb(null, true);
  const err = new Error('Only PNG, JPG, GIF, WEBP, SVG, ICO or BMP images are allowed');
  err.status = 400;
  err.code = 'INVALID_FILE_TYPE';
  cb(err, false);
};
const logoUpload = multer({
  storage: brandingStorage('logo'),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});
const faviconUpload = multer({
  storage: brandingStorage('favicon'),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});

// Public endpoints (no auth) — needed by the login page and global theming.
router.get('/public', ctrl.getPublic);
router.get('/logo', ctrl.getLogo);
router.get('/favicon', ctrl.getFavicon);

// Admin endpoints.
const manageSystem = [authenticate, blockUntilPasswordChanged, requirePermission('settings.manage_system')];
// Sign-in and mail settings are a way to take over accounts or read mail:
// they need an Owner (user decision 2026-10-11).
const ownerSettings = [...manageSystem, requireOwner('Sign-in and mail settings')];
const manageBranding = [authenticate, blockUntilPasswordChanged, requirePermission('settings.manage_branding')];
// GET is widened to settings.manage_branding too — a branding-only role
// (no manage_system) still needs to load the Company/Branding pages to use
// its own logo/favicon-upload permission (manageBranding below). Safe to
// widen: GET already redacts integration secrets to booleans via
// redactSettings(). PUT/PATCH deliberately stay manage_system-only — the
// same settings blob also holds integrations.* OAuth client secrets, and a
// branding-only role writing to this endpoint could overwrite those, which
// is a real permission escalation, not just a UX gap.
const readSettings = [authenticate, blockUntilPasswordChanged, requirePermission('settings.manage_system', 'settings.manage_branding', 'settings.manage_business_hours')];
// The Workload settings (hours, default ticket size) are writable with
// settings.manage_business_hours alone, but only those keys: the same blob
// holds integration secrets, so any other key still needs manage_system.
const writeSettings = [authenticate, blockUntilPasswordChanged, async (req, res, next) => {
  try {
    if (await hasPermission(req.user.id, 'settings.manage_system')) return next();
    const body = req.body || {};
    const keys = Object.keys(body.settings && typeof body.settings === 'object' ? body.settings : body);
    if (keys.length && keys.every((k) => k.startsWith('workload.')) && await hasPermission(req.user.id, 'settings.manage_business_hours')) return next();
    return next(new ApiError(403, 'Insufficient permissions', 'FORBIDDEN', { required: 'settings.manage_system' }));
  } catch (err) {
    return next(err);
  }
}];
router.get('/', readSettings, ctrl.get);
router.put('/', writeSettings, ctrl.update);
router.patch('/', writeSettings, ctrl.patch);
// The client portal's Microsoft app (7b): its redirect address, and a test
// sign-in to a linked tenant (Owner, like the other sign-in tests).
const m365Ctrl = require('../controllers/companyM365Controller');
router.get('/portal-microsoft', manageSystem, m365Ctrl.appInfo);
router.post('/portal-microsoft/test', ownerSettings, m365Ctrl.testApp);
router.get('/ldap', ownerSettings, ldapCtrl.get);
router.patch('/ldap', ownerSettings, ldapCtrl.update);
router.post('/ldap/test', ownerSettings, ldapCtrl.test);
// Who can sign in with Active Directory.
const directoryCtrl = require('../controllers/directoryAccessController');
router.get('/directory-access', ownerSettings, directoryCtrl.get);
router.get('/directory-access/group-sizes', ownerSettings, directoryCtrl.groupSizes);
router.get('/directory-access/search', ownerSettings, directoryCtrl.search);
router.post('/directory-access', ownerSettings, directoryCtrl.add);
router.delete('/directory-access/:id', ownerSettings, directoryCtrl.remove);
// Confirming people on their computers by their Windows sign-in.
const windowsCtrl = require('../controllers/windowsSignInController');
router.get('/windows-sign-in', ownerSettings, windowsCtrl.get);
router.put('/windows-sign-in', ownerSettings, windowsCtrl.put);
router.delete('/windows-sign-in', ownerSettings, windowsCtrl.remove);
router.post('/windows-sign-in/test', ownerSettings, windowsCtrl.test);
router.get('/inbound-email', ownerSettings, emailCtrl.getInbound);
router.patch('/inbound-email', ownerSettings, emailCtrl.updateInbound);
router.post('/inbound-email/test', ownerSettings, emailCtrl.testInbound);
router.get('/smtp', ownerSettings, emailCtrl.getSmtp);
router.patch('/smtp', ownerSettings, emailCtrl.updateSmtp);
router.post('/smtp/test', ownerSettings, emailCtrl.testSmtp);
router.get('/email-log', ownerSettings, emailCtrl.getEmailLog);
router.get('/email-templates', manageSystem, templatesCtrl.list);
router.get('/email-templates/:key', manageSystem, templatesCtrl.get);
router.put('/email-templates/:key', manageSystem, templatesCtrl.update);
router.delete('/email-templates/:key', manageSystem, templatesCtrl.reset);
router.post('/email-templates/:key/preview', manageSystem, templatesCtrl.preview);
router.get('/status', ownerSettings, ctrl.status);
router.get('/virus-scan/status', manageSystem, ctrl.virusScanStatus);
router.post('/logo', manageBranding, logoUpload.single('file'), verifyFileSignature, scanUpload('Branding'), ctrl.uploadLogo);
router.delete('/logo', manageBranding, ctrl.removeLogo);
router.post('/favicon', manageBranding, faviconUpload.single('file'), verifyFileSignature, scanUpload('Branding'), ctrl.uploadFavicon);
router.delete('/favicon', manageBranding, ctrl.removeFavicon);

module.exports = router;
