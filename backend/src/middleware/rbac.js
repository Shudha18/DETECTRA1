const { sendError } = require('../utils/response');
const { PERMISSIONS, ROLE_PERMISSIONS, ROLE_HIERARCHY, ROLES, SECURITY_EVENTS, SEVERITY } = require('../utils/constants');
const logger = require('../utils/logger');
const auditService = require('../services/audit.service');

const auditDenial = (req, user, reason) => {
  try {
    const write = auditService.logNoWait || auditService.log;
    const returned = write.call(
      auditService,
      SECURITY_EVENTS.UNAUTHORIZED_ACCESS_ATTEMPT,
      user ? user.id || null : null,
      'Route',
      (req && (req.originalUrl || req.url)) || null,
      { reason, role: user ? user.role || null : null },
      req,
      { severity: SEVERITY.HIGH, result: 'FAILURE' }
    );
    if (returned && typeof returned.catch === 'function') {
      returned.catch((err) => logger.error(`Audit log error: ${err.message}`));
    }
  } catch (err) {
    logger.error(`Audit log error: ${err.message}`);
  }
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required.', 401);
    }

    const userRole = req.user.role;
    if (!userRole || !allowedRoles.includes(userRole)) {
      logger.warn(`Role access denied: user=${req.user.id || req.user.email} role=${userRole} required=${allowedRoles.join(',')}`);
      auditDenial(req, req.user, `role_denied:${allowedRoles.join(',')}`);
      return sendError(res, 'Insufficient role permissions.', 403);
    }

    next();
  };
};

const requirePermission = (...requiredPermissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required.', 401);
    }

    const userRole = req.user.role;
    if (!userRole) {
      return sendError(res, 'No role assigned.', 403);
    }

    const rolePerms = ROLE_PERMISSIONS[userRole] || [];
    const hasAll = requiredPermissions.every((p) => rolePerms.includes(p));

    if (!hasAll) {
      logger.warn(`Permission denied: user=${req.user.id || req.user.email} role=${userRole} required=${requiredPermissions.join(',')}`);
      auditDenial(req, req.user, `permission_denied:${requiredPermissions.join(',')}`);
      return sendError(res, 'Insufficient permissions.', 403);
    }

    next();
  };
};

const requireAnyPermission = (...requiredPermissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required.', 401);
    }
    const userRole = req.user.role;
    if (!userRole) {
      return sendError(res, 'No role assigned.', 403);
    }
    const rolePerms = ROLE_PERMISSIONS[userRole] || [];
    const personalPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const hasAny = requiredPermissions.some((p) =>
      rolePerms.includes(p) || personalPerms.includes(p) || userRole === ROLES.SUPER_ADMIN
    );
    if (!hasAny) {
      logger.warn(`Permission denied: user=${req.user.id || req.user.email} role=${userRole} requiredAny=${requiredPermissions.join(',')}`);
      auditDenial(req, req.user, `permission_denied_any:${requiredPermissions.join(',')}`);
      return sendError(res, 'Insufficient permissions.', 403);
    }
    next();
  };
};

const requireMinRole = (minimumRole) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 'Authentication required.', 401);
    }

    const userLevel = ROLE_HIERARCHY[req.user.role] || 0;
    const requiredLevel = ROLE_HIERARCHY[minimumRole] || 0;

    if (userLevel < requiredLevel) {
      logger.warn(`Role level denied: user=${req.user.id || req.user.email} level=${userLevel} required=${requiredLevel}`);
      auditDenial(req, req.user, `insufficient_role_level:${minimumRole}`);
      return sendError(res, 'Insufficient authority level.', 403);
    }

    next();
  };
};

const preventSelfModification = (req, res, next) => {
  if (!req.user) {
    return sendError(res, 'Authentication required.', 401);
  }

  const targetUserId = req.params.id;
  // req.params.id is a string while req.user.id is a Mongoose ObjectId, so the
  // comparison must normalize both sides or the self-modification guard silently
  // never fires (defense-in-depth: user.service also enforces the same checks).
  if (targetUserId && String(targetUserId) === String(req.user && req.user.id)) {
    const disallowedFields = ['role', 'permissions', 'isActive'];
    const attemptedFields = Object.keys(req.body || {}).filter((f) => disallowedFields.includes(f));
    if (attemptedFields.length > 0) {
      logger.warn(`Self-modification attempt: user=${req.user.id} fields=${attemptedFields.join(',')}`);
      auditDenial(req, req.user, `self_modification_attempt:${attemptedFields.join(',')}`);
      return sendError(res, 'Cannot modify your own role, permissions, or active status.', 403);
    }
  }

  next();
};

/**
 * Hard server-side refusal of the internal DETECTRA platform for WOMEN_USER.
 *
 * Why this exists in addition to the permission lists:
 *
 *   1. Defence in depth. `ROLE_PERMISSIONS[WOMEN_USER]` no longer contains
 *      cases/documents/evidence/audit/workflow/admin permissions, so the
 *      per-route `requirePermission` guards already refuse her. This makes that
 *      refusal unconditional: even if a permission were ever re-granted by
 *      mistake, or a route is added later without a guard, a survivor can
 *      still never read or write an investigation record.
 *   2. It also covers the routers that had NO guard at all. workflow.routes.js
 *      had 18 routes behind `authenticate` only, and sharing.routes.js had 3,
 *      so before this change any signed-in woman could create workflow
 *      definitions, act on workflow instances and read platform statistics.
 *
 * It is deliberately a role refusal rather than a permission check, so it
 * cannot be satisfied by a per-user `permissions` override, and it is applied
 * to a whole router with one `router.use(...)` so a new route on that router
 * is covered automatically.
 *
 * The 403 body names the personal safety home so a client that somehow reaches
 * a denied URL can send her somewhere real instead of a blank screen. It
 * deliberately reveals no existence information about the module.
 *
 * An UNAUTHENTICATED request is passed straight through rather than answered
 * here, so each router's own `authenticate` guard produces the 401 it always
 * did, and so an unknown URL under a module still falls through to the app's
 * JSON 404 handler. Every internal router route carries at least one guard
 * (verified per-file), so nothing becomes reachable by removing that 401.
 */
const denyWomenUser = (moduleName) => {
  return (req, res, next) => {
    if (!req.user) {
      return next();
    }
    if (String(req.user.role) === ROLES.WOMEN_USER) {
      logger.warn(`Women Safety boundary denied: user=${req.user.id || req.user.email} path=${(req && (req.originalUrl || req.url)) || ''} module=${moduleName}`);
      auditDenial(req, req.user, `women_user_internal_module:${moduleName}`);
      return sendError(res, 'This area is not part of your personal safety service.', 403, {
        code: 'WOMEN_USER_INTERNAL_MODULE',
        redirectTo: '/women-safety/home',
      });
    }
    next();
  };
};

module.exports = { requireRole, requirePermission, requireAnyPermission, requireMinRole, preventSelfModification, denyWomenUser, ROLES };
