// Role-based authorization. Use after `authenticate`.
const { ApiError } = require('./error');
const { hasAnyAccess } = require('../services/permissionService');

// requireRole('admin') or requireRole('admin', 'technician')
function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required', 'UNAUTHENTICATED'));
    }
    if (!allowed.includes(req.user.role)) {
      return next(
        new ApiError(403, 'You do not have permission to perform this action', 'FORBIDDEN')
      );
    }
    return next();
  };
}

// Blocks all protected actions for a local account that still must change its
// password. The user can only hit /auth/change-password (and /auth/me, /logout)
// until they do. Use after `authenticate`.
function blockUntilPasswordChanged(req, res, next) {
  if (req.user && req.user.mustChangePassword) {
    return next(
      new ApiError(403, 'You must change your password before continuing', 'PASSWORD_CHANGE_REQUIRED')
    );
  }
  return next();
}

// Someone without a role or any permission opens nothing, not even the pages
// that need no particular permission (staff names, departments).
function requireAccess(req, res, next) {
  hasAnyAccess(req.user).then((ok) => next(ok ? undefined
    : new ApiError(403, 'Your account has no role yet. Ask your administrator.', 'NO_ROLE')), next);
}

module.exports = { requireAccess, requireRole, blockUntilPasswordChanged };
