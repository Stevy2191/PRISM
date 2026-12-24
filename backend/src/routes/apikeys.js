const express = require('express');
const ctrl = require('../controllers/apikeysController');
const { requireRole } = require('../middleware/role');
const { apiKeyCreateLimiter } = require('../middleware/rateLimit');
const { ApiError } = require('../middleware/error');

const router = express.Router();

// Administrators only, and only signed in: an API key can't make another one.
router.use(requireRole('admin'), (req, res, next) => (
  req.authMethod === 'session' ? next() : next(new ApiError(403, 'Sign in to PRISM in your browser', 'SESSION_REQUIRED'))
));
router.get('/', ctrl.list);
router.post('/', apiKeyCreateLimiter, ctrl.create);
router.put('/policy', ctrl.setPolicy);
router.delete('/:id', ctrl.remove);

module.exports = router;
