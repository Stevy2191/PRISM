const express = require('express');
const ctrl = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { loginLimiter, secondStepLimiter, passwordChangeLimiter } = require('../middleware/rateLimit');

const { ApiError } = require('../middleware/error');

const router = express.Router();

// A person signed in to PRISM in the browser, never an API key.
const inBrowser = [authenticate, (req, res, next) => (
  req.authMethod === 'session' ? next() : next(new ApiError(403, 'Sign in to PRISM in your browser', 'SESSION_REQUIRED'))
)];

router.post('/login', loginLimiter, ctrl.login);
// The second step of signing in, after the password.
router.post('/login/second-step', secondStepLimiter, ctrl.loginSecondStep);
router.post('/login/authenticator', secondStepLimiter, ctrl.loginStartAuthenticator);
router.post('/login/authenticator/confirm', secondStepLimiter, ctrl.loginConfirmAuthenticator);
// Passkeys: instead of the password and second step, or as the second step.
router.get('/login/options', ctrl.loginOptions);
router.post('/login/passkey/options', secondStepLimiter, ctrl.loginPasskeyOptions);
router.post('/login/passkey', secondStepLimiter, ctrl.loginPasskey);
router.post('/login/new-passkey/options', secondStepLimiter, ctrl.loginNewPasskeyOptions);
router.post('/login/new-passkey', secondStepLimiter, ctrl.loginNewPasskey);
// Your own second step (Settings › You › Sign-in security).
router.get('/second-step', inBrowser, ctrl.mySecondStep);
router.post('/second-step/confirm', inBrowser, secondStepLimiter, ctrl.confirmSecondStep);
router.post('/second-step/authenticator', inBrowser, ctrl.requireConfirmed, ctrl.startAuthenticator);
router.post('/second-step/authenticator/confirm', inBrowser, secondStepLimiter, ctrl.requireConfirmed, ctrl.confirmAuthenticator);
router.delete('/second-step/authenticator', inBrowser, ctrl.requireConfirmed, ctrl.removeAuthenticator);
router.post('/second-step/confirm/passkey', inBrowser, secondStepLimiter, ctrl.confirmPasskeyOptions);
router.post('/second-step/passkeys/options', inBrowser, ctrl.requireConfirmed, ctrl.newPasskeyOptions);
router.post('/second-step/passkeys', inBrowser, secondStepLimiter, ctrl.requireConfirmed, ctrl.addPasskey);
router.delete('/second-step/passkeys/:id', inBrowser, ctrl.requireConfirmed, ctrl.removePasskey);
router.post('/second-step/recovery-codes', inBrowser, ctrl.requireConfirmed, ctrl.renewRecoveryCodes);
router.post('/logout', ctrl.logout);
router.get('/me', authenticate, ctrl.me);
router.get('/me/permissions', authenticate, ctrl.myPermissions);
router.get('/me/other-access', authenticate, ctrl.otherAccess);
// Forced/voluntary password change for local accounts. Authenticated, but not
// behind the must-change-password guard (so users can actually change it).
router.post('/change-password', passwordChangeLimiter, authenticate, ctrl.changePassword);

module.exports = router;
