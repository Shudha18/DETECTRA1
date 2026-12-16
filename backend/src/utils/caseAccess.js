/**
 * Case-level authorization helpers shared by the Case module and other modules
 * (e.g. Documents) that must never bypass case access rules.
 *
 * IMPORTANT: keep in sync with case.service.js semantics — list query filters
 * and per-record checks derive from these rules so they cannot diverge.
 */
const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  SENSITIVITY_LEVELS,
  SENSITIVITY_RANK,
  CASE_STATUSES,
  CLEARANCE_BY_ROLE,
  COURT_REVIEW_STATUSES,
} = require('./constants');

function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === ROLES.SUPER_ADMIN) return true;
  const personal = Array.isArray(user.permissions) ? user.permissions : [];
  const rolePerms = ROLE_PERMISSIONS[user.role] || [];
  return personal.includes(permission) || rolePerms.includes(permission);
}

function hasAnyPermission(user, permissions) {
  return (permissions || []).some((permission) => hasPermission(user, permission));
}

function roleClearance(user) {
  return CLEARANCE_BY_ROLE[user && user.role] != null ? CLEARANCE_BY_ROLE[user.role] : 0;
}

function clearedLevels(user) {
  return Object.values(SENSITIVITY_LEVELS).filter(
    (level) => SENSITIVITY_RANK[level] <= roleClearance(user)
  );
}

/**
 * Clamp a requested sensitivity filter to the caller's clearance.
 * Returns the requested level when it is within the caller's cleared levels,
 * or null when the request demands a sensitivity the caller cannot access
 * (callers must then receive an empty result set — never a widened scope).
 */
function clampSensitivityFilter(user, requested) {
  if (!requested) return null;
  const cleared = clearedLevels(user);
  return cleared.includes(requested) ? requested : null;
}

function idRef(value) {
  if (!value) return null;
  return value._id ? String(value._id) : String(value);
}

function isOnCase(user, caseDoc) {
  const id = String(user && user.id);
  if (!id) return false;
  if (caseDoc.createdBy && idRef(caseDoc.createdBy) === id) return true;
  if (caseDoc.seniorOfficer && idRef(caseDoc.seniorOfficer) === id) return true;
  if (caseDoc.superOfficer && idRef(caseDoc.superOfficer) === id) return true;
  if (Array.isArray(caseDoc.assignedOfficers) && caseDoc.assignedOfficers.some((o) => o && idRef(o.userId) === id)) return true;
  if (Array.isArray(caseDoc.investigators) && caseDoc.investigators.some((i) => idRef(i) === id)) return true;
  if (Array.isArray(caseDoc.assignedTeam) && caseDoc.assignedTeam.some((t) => idRef(t) === id)) return true;
  return false;
}

/**
 * The active court-side reviewer of a case: COURT_USER is a CONTROLLED
 * court-side access role who may only see cases where they are the assigned,
 * active court reviewer (a court review round assigned to them that has not yet
 * completed). This prevents browsing-all of court-ready cases: case access for
 * COURT_USER is assignment-scoped, court-ready status (APPROVED/CLOSED/ARCHIVED)
 * gated, and revocable simply by completing the round.
 */
function isAssignedCourtReviewer(user, caseDoc) {
  const id = String(user && user.id);
  if (!id) return false;
  const rounds = Array.isArray(caseDoc.courtReviews) ? caseDoc.courtReviews : [];
  return (
    [CASE_STATUSES.APPROVED, CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED].includes(caseDoc.status)
    && rounds.some(
      (r) => r && idRef(r.assignedTo) === id && r.status !== COURT_REVIEW_STATUSES.COMPLETED
    )
  );
}

function canViewCase(user, caseDoc) {
  if (!user || !caseDoc) return false;
  if (caseDoc.deleted && caseDoc.deleted.isDeleted) return false;
  if (!hasPermission(user, PERMISSIONS.CASES_VIEW)) return false;
  if (user.role === ROLES.SUPER_ADMIN) return true;
  if (SENSITIVITY_RANK[caseDoc.sensitivity] > roleClearance(user)) return false;
  if (user.role === ROLES.SENIOR_OFFICER || user.role === ROLES.SUPER_OFFICER) return true;
  if (user.role === ROLES.AUDITOR) return true;
  if (user.role === ROLES.SAFETY_RESPONDER) {
    return Array.isArray(caseDoc.tags) && caseDoc.tags.some((t) => String(t || '').startsWith('emergency:'));
  }
  if (user.role === ROLES.COURT_USER) {
    return isAssignedCourtReviewer(user, caseDoc);
  }
  return isOnCase(user, caseDoc);
}

function canModifyCase(user, caseDoc) {
  if (!user || !caseDoc) return false;
  if (caseDoc.deleted && caseDoc.deleted.isDeleted) return false;
  if (!hasPermission(user, PERMISSIONS.CASES_UPDATE)) return false;
  if (!canViewCase(user, caseDoc)) return false;
  if (caseDoc.status === CASE_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (caseDoc.status === CASE_STATUSES.CLOSED && user.role !== ROLES.SUPER_ADMIN) return false;
  return true;
}

function isClosedOrArchived(caseDoc) {
  return [CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED].includes(caseDoc && caseDoc.status);
}

/**
 * Build a Case.find() query filter that matches every case the user can see.
 * Used by the Document module to authorize document listing against case access.
 */
function buildCaseAccessQuery(user, extra = {}) {
  if (!user) return { _id: -1 };
  const baseQuery = { 'deleted.isDeleted': false };

  if (user.role === ROLES.SUPER_ADMIN) {
    return { ...baseQuery, ...extra };
  }

  const query = { ...baseQuery, sensitivity: { $in: clearedLevels(user) }, ...extra };

  if (user.role === ROLES.SENIOR_OFFICER || user.role === ROLES.SUPER_OFFICER) {
    return query;
  }

  if (user.role === ROLES.AUDITOR) {
    return query;
  }

  if (user.role === ROLES.COURT_USER) {
    // Controlled court-side access: COURT_USER never browses all court-ready
    // cases. They see only cases where they are the assigned, active court
    // reviewer (a court review round assigned to them that has not yet
    // completed) AND the case is in a court-ready status.
    query.status = { ...(extra.status || {}), $in: [CASE_STATUSES.APPROVED, CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED] };
    query.courtReviews = { $elemMatch: { assignedTo: user.id, status: { $nin: [COURT_REVIEW_STATUSES.COMPLETED] } } };
    return query;
  }

  if (user.role === ROLES.SAFETY_RESPONDER) {
    // Responders see only emergency-originated safety cases (auto-linked by the
    // Emergency module); investigation cases stay invisible (identity-locked).
    query.tags = { ...(extra.tags || {}), $regex: '^emergency:' };
    return query;
  }

  query.$or = [
    { createdBy: user.id },
    { 'assignedOfficers.userId': user.id },
    { investigators: user.id },
    { assignedTeam: user.id },
    { seniorOfficer: user.id },
    { superOfficer: user.id },
  ];
  return query;
}

module.exports = {
  hasPermission,
  hasAnyPermission,
  roleClearance,
  clearedLevels,
  clampSensitivityFilter,
  isOnCase,
  isAssignedCourtReviewer,
  canViewCase,
  canModifyCase,
  isClosedOrArchived,
  buildCaseAccessQuery,
  idRef,
};