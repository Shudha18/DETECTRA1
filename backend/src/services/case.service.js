/**
 * Case Service
 * Case management with:
 *  - server-side authorization (case-level + sensitivity clearance)
 *  - validated status lifecycle
 *  - assignment / team management
 *  - append-only timeline and notes
 *  - audit logging for every sensitive operation
 *  - IDOR protection
 */
const Case = require('../models/Case');
const CaseCounter = require('../models/CaseCounter');
const User = require('../models/User');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const AuditLog = require('../models/AuditLog');
const ForensicExaminationRequest = require('../models/ForensicExaminationRequest');
const { isDBConnected } = require('../config/db');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  AUDIT_EVENTS,
  SECURITY_EVENTS,
  SEVERITY,
  CASE_TYPES,
  SENSITIVITY_LEVELS,
  SENSITIVITY_RANK,
  CASE_STATUSES,
  CASE_PRIORITIES,
  CASE_STATUS_TRANSITIONS,
  CLEARANCE_BY_ROLE,
  AUTHORITY_TRANSITIONS,
  SENIOR_REVIEW_STATUSES,
  LEGAL_REVIEW_STATUSES,
  SUPER_REVIEW_STATUSES,
  COURT_REVIEW_STATUSES,
  FORENSIC_REQUEST_STATUSES,
} = require('../utils/constants');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

// Structured business-rule failure. Carries a machine-readable `code` and a
// `blockers` list (unmet closure/archive requirements) that errorHandler passes
// through to API clients so they can explain exactly why an action is blocked.
function blockedError(code, message, blockers) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = code;
  error.blockers = Array.isArray(blockers) ? blockers : [];
  return error;
}

function idRef(value) {
  if (!value) return null;
  return value._id ? String(value._id) : String(value);
}

function hasPermission(user, permission) {
  if (!user) return false;
  if (user.role === ROLES.SUPER_ADMIN) return true;
  const personal = Array.isArray(user.permissions) ? user.permissions : [];
  const rolePerms = ROLE_PERMISSIONS[user.role] || [];
  return personal.includes(permission) || rolePerms.includes(permission);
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
 * Clamp a requested sensitivity filter to the caller's clearance (see
 * ../utils/caseAccess.js). Returns null when the request exceeds clearance so
 * the caller receives an empty scope instead of a widened one.
 */
function clampSensitivityFilter(user, requested) {
  if (!requested) return null;
  const cleared = clearedLevels(user);
  return cleared.includes(requested) ? requested : null;
}

function isOnCase(user, caseDoc) {
  const id = String(user.id);
  if (caseDoc.createdBy && idRef(caseDoc.createdBy) === id) return true;
  if (caseDoc.seniorOfficer && idRef(caseDoc.seniorOfficer) === id) return true;
  if (caseDoc.superOfficer && idRef(caseDoc.superOfficer) === id) return true;
  if (Array.isArray(caseDoc.assignedOfficers) && caseDoc.assignedOfficers.some((o) => o && idRef(o.userId) === id)) return true;
  if (Array.isArray(caseDoc.investigators) && caseDoc.investigators.some((i) => idRef(i) === id)) return true;
  if (Array.isArray(caseDoc.assignedTeam) && caseDoc.assignedTeam.some((t) => idRef(t) === id)) return true;
  return false;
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
    // Controlled court-side access: COURT_USER sees a case only when they are
    // the assigned, active court reviewer on a court-ready case.
    return [CASE_STATUSES.APPROVED, CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED].includes(caseDoc.status)
      && Array.isArray(caseDoc.courtReviews)
      && caseDoc.courtReviews.some(
        (r) => r && String(r.assignedTo ? (r.assignedTo._id || r.assignedTo) : r.assignedTo) === String(user.id)
          && r.status !== COURT_REVIEW_STATUSES.COMPLETED
      );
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
  return [CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED].includes(caseDoc.status);
}

/**
 * Whether a creator is authorized to create a case at the requested
 * sensitivity level.
 *
 * Authorization is derived from the role clearance matrix (CLEARANCE_BY_ROLE +
 * SENSITIVITY_RANK), NOT from a hard-coded role special case. Sensitivity
 * controls who may create/access a case; it does not reduce who may legitimately
 * create within their clearance. A user whose role is not cleared to the
 * requested level is rejected regardless of which administrative/operational
 * role they hold.
 */
function assertCreateSensitivity(user, sensitivity) {
  const targetRank = SENSITIVITY_RANK[sensitivity] || 0;
  if (roleClearance(user) < targetRank) {
    throw httpError('Insufficient clearance to create a case at this sensitivity level', 403);
  }
}

async function logAccessDenied(user, caseId, req, detail) {
  try {
    await auditService.log(
      AUDIT_EVENTS.UNAUTHORIZED_CASE_ACCESS_ATTEMPT,
      user ? user.id : null,
      'Case',
      caseId || null,
      { reason: detail || 'no access', email: user ? user.email : null },
      req
    );
  } catch (e) {
    // audit failures should not block the request path
  }
}

function addTimeline(caseDoc, type, description, user, metadata) {
  caseDoc.timeline.push({
    type,
    description,
    performedBy: user ? user.id : null,
    timestamp: new Date(),
    metadata: metadata || {},
  });
}

/**
 * Verify every supporting-document / supporting-evidence reference selected in
 * an investigation report belongs to the same case. Preventing cross-case
 * references keeps the report tethered to the case's own investigation
 * material and avoids leaking or misattributing material from other cases.
 */
async function reportRefsBelongToCase(caseId, documentIds, evidenceIds) {
  if (documentIds && documentIds.length) {
    const unique = new Set(documentIds.map((v) => String(v)));
    const found = await Document.find({ _id: { $in: [...unique] }, caseId }).select('_id').lean();
    if (found.length !== unique.size) {
      throw httpError('One or more supporting documents do not belong to this case.', 400);
    }
  }
  if (evidenceIds && evidenceIds.length) {
    const unique = new Set(evidenceIds.map((v) => String(v)));
    const found = await Evidence.find({ _id: { $in: [...unique] }, caseId }).select('_id').lean();
    if (found.length !== unique.size) {
      throw httpError('One or more supporting evidence items do not belong to this case.', 400);
    }
  }
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) return null;
  return value.map((v) => String(v).trim()).filter(Boolean).slice(0, 200);
}

// COURT_USER is a controlled court-side access/review role. Court-side
// personnel only ever see cases where they are the assigned, active court
// reviewer (a court review round assigned to them that has not yet completed)
// AND the case is in a court-ready status (approved/closed/archived). Kept next
// to the class so both list filtering and statistics preserve this restriction
// instead of clobbering it.
const COURT_CASE_STATUSES = [
  CASE_STATUSES.APPROVED,
  CASE_STATUSES.CLOSED,
  CASE_STATUSES.ARCHIVED,
];

class CaseService {
  async generateCaseNumber() {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const counter = await CaseCounter.findOneAndUpdate(
        { year },
        { $inc: { seq: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      const candidate = `CASE-${year}-${String(counter.seq).padStart(6, '0')}`;
      const exists = await Case.findOne({ caseNumber: candidate }).select('_id');
      if (!exists) return candidate;
    }
    throw httpError('Could not generate a unique case number. Please retry.', 500);
  }

  async createCase(caseData, user, req) {
    if (!hasPermission(user, PERMISSIONS.CASES_CREATE)) {
      throw httpError('Insufficient permissions to create cases.', 403);
    }

    const sensitivity = caseData.sensitivity || SENSITIVITY_LEVELS.NORMAL;
    assertCreateSensitivity(user, sensitivity);

    const caseNumber = await this.generateCaseNumber();

    // Ownership: the creator is the actual authenticated user. For the
    // operational INVESTIGATION_OFFICER this makes them the investigator of
    // record (investigators[0]). Administrative creators (e.g. SUPER_ADMIN)
    // create on behalf of the unit but are NOT automatically added as the
    // investigator of record — an investigator is assigned through the normal
    // CASES_ASSIGN flow instead, keeping admin and investigator distinct.
    const isOperationalCreator = user.role === ROLES.INVESTIGATION_OFFICER;
    const caseDoc = await Case.create({
      caseNumber,
      title: caseData.title,
      description: caseData.description,
      type: caseData.type,
      category: caseData.category || undefined,
      status: CASE_STATUSES.DRAFT,
      priority: caseData.priority || CASE_PRIORITIES.MEDIUM,
      sensitivity,
      location: caseData.location || undefined,
      incidentDate: caseData.incidentDate || undefined,
      reportedDate: caseData.reportedDate || new Date(),
      tags: caseData.tags || [],
      createdBy: user.id,
      ...(isOperationalCreator ? { investigators: [user.id] } : {}),
    });

    addTimeline(caseDoc, 'CASE_CREATED', 'Case created', user, {
      caseNumber,
      status: CASE_STATUSES.DRAFT,
      creatorRole: user.role,
      investigatorOfRecord: isOperationalCreator ? idRef(user.id) : null,
    });
    await caseDoc.save();

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexCase(caseDoc).catch(() => {});

    await auditService.log(
      AUDIT_EVENTS.CASE_CREATED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber, title: caseDoc.title, type: caseDoc.type, sensitivity: caseDoc.sensitivity, createdBy: idRef(user.id), creatorRole: user.role, investigators: (caseDoc.investigators || []).map(idRef) },
      req
    );

    return this.getCaseById(caseDoc._id, user, req);
  }

  buildAccessQuery(user, extra = {}) {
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
      query.status = { ...(extra.status || {}), $in: COURT_CASE_STATUSES };
      query.courtReviews = { $elemMatch: { assignedTo: user.id, status: { $nin: [COURT_REVIEW_STATUSES.COMPLETED] } } };
      return query;
    }

    if (user.role === ROLES.SAFETY_RESPONDER) {
      // Responders see only emergency-originated safety cases (auto-linked by
      // the Emergency module); investigation cases stay invisible.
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

  async getCases(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.CASES_VIEW)) {
      throw httpError('Insufficient permissions to view cases.', 403);
    }

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const query = this.buildAccessQuery(user);

    if (filters.caseNumber) query.caseNumber = { $regex: filters.caseNumber, $options: 'i' };
    if (filters.status) {
      // COURT_USER may only ever list cases in court-ready statuses; a status
      // filter must not widen that restriction (was leaking non-court drafts/opens).
      query.status = user.role === ROLES.COURT_USER && !COURT_CASE_STATUSES.includes(filters.status)
        ? { $in: [] }
        : filters.status;
    }
    if (filters.priority) query.priority = filters.priority;
    if (filters.type) query.type = filters.type;
    if (filters.sensitivity) query.sensitivity = clampSensitivityFilter(user, filters.sensitivity) || { $in: [] };
    if (filters.createdBy) query.createdBy = filters.createdBy;
    if (filters.assignedOfficer) query['assignedOfficers.userId'] = filters.assignedOfficer;

    if (filters.search) {
      const rx = { $regex: filters.search, $options: 'i' };
      query.$or = [
        ...(query.$or || []),
        { title: rx },
        { caseNumber: rx },
        { description: rx },
        { tags: rx },
      ];
    }

    if (filters.startDate || filters.endDate) {
      query.createdAt = {};
      if (filters.startDate) query.createdAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.createdAt.$lte = new Date(filters.endDate);
    }

    const sortFieldWhitelist = new Set([
      'createdAt', '-createdAt', 'updatedAt', '-updatedAt',
      'caseNumber', '-caseNumber', 'priority', '-priority',
      'incidentDate', '-incidentDate', 'title', '-title', 'status', '-status',
    ]);
    let sort = { createdAt: -1 };
    if (filters.sortBy) {
      const raw = String(filters.sortBy).trim();
      const key = raw.startsWith('-') ? raw.slice(1) : raw;
      const synthesized = `${sortFieldWhitelist.has(raw) ? raw : (sortFieldWhitelist.has('-'+key) ? '-'+key : 'createdAt')}`;
      if (synthesized === 'createdAt') sort = { createdAt: -1 };
      else if (synthesized.startsWith('-')) sort = { [synthesized.slice(1)]: -1 };
      else sort = { [synthesized]: 1 };
    }

    const [cases, total] = await Promise.all([
      Case.find(query)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'name email role department')
        .populate('assignedOfficers.userId', 'name email role department')
        .populate('investigators', 'name email role department')
        .populate('assignedTeam', 'name email role department')
        .populate('seniorOfficer', 'name email role')
        .populate('superOfficer', 'name email role')
        .lean(),
      Case.countDocuments(query),
    ]);

    return {
      cases,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async getCaseStats(user) {
    if (!hasPermission(user, PERMISSIONS.CASES_VIEW)) {
      throw httpError('Insufficient permissions to view case statistics.', 403);
    }
    const base = this.buildAccessQuery(user);
    // Build a count that NEVER widens the caller's access scope. For COURT_USER
    // the per-status count must intersect with the court-ready statuses, otherwise
    // global per-status counts leaked (e.g. court seeing draft/open totals).
    const count = (field) => (value) => {
      const q = { ...base };
      if (field === 'status' && user.role === ROLES.COURT_USER) {
        q.status = { $in: COURT_CASE_STATUSES.includes(value) ? [value] : [] };
      } else {
        q[field] = value;
      }
      return Case.countDocuments(q).catch(() => 0);
    };

    const countStatus = count('status');
    const countPriority = count('priority');

    const [
      total, draft, open, underInvestigation, pendingReview,
      approved, closed, archived, onHold, rejected,
      highPriority, critical,
    ] = await Promise.all([
      Case.countDocuments(base),
      countStatus(CASE_STATUSES.DRAFT),
      countStatus(CASE_STATUSES.OPEN),
      countStatus(CASE_STATUSES.UNDER_INVESTIGATION),
      countStatus(CASE_STATUSES.PENDING_REVIEW),
      countStatus(CASE_STATUSES.APPROVED),
      countStatus(CASE_STATUSES.CLOSED),
      countStatus(CASE_STATUSES.ARCHIVED),
      countStatus(CASE_STATUSES.ON_HOLD),
      countStatus(CASE_STATUSES.REJECTED),
      countPriority(CASE_PRIORITIES.HIGH),
      countPriority(CASE_PRIORITIES.CRITICAL),
    ]);

    return {
      total, draft, open, underInvestigation, pendingReview,
      approved, closed, archived, onHold, rejected,
      highPriority, critical,
    };
  }

  async getCaseById(caseId, user, req, { auditView = true } = {}) {
    const caseDoc = await Case.findById(caseId)
      .populate('createdBy', 'name email role department')
      .populate('assignedOfficers.userId', 'name email role department')
      .populate('investigators', 'name email role department')
      .populate('assignedTeam', 'name email role department')
      .populate('seniorOfficer', 'name email role department')
      .populate('superOfficer', 'name email role department')
      .populate('closedBy', 'name email role department')
      .populate('archivedBy', 'name email role department')
      .populate('relatedDocuments', 'title originalFileName documentType sensitivity status')
      .populate('relatedEvidence', 'title type status hash integrityHash')
      .populate('investigationReport.supportingDocuments', 'title originalFileName documentType sensitivity status')
      .populate('investigationReport.supportingEvidence', 'title type status hash integrityHash');
    if (!caseDoc) {
      throw httpError('Case not found.', 404);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'view denied');
      throw httpError('You do not have access to this case.', 403);
    }

    if (auditView) {
      await auditService.log(
        AUDIT_EVENTS.CASE_VIEWED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, status: caseDoc.status },
        req
      );
    }

    const timeline = (caseDoc.timeline || []).slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const notes = (caseDoc.notes || []).slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    const recentActivity = await AuditLog.find({ targetType: 'Case', targetId: String(caseDoc._id) })
      .sort({ timestamp: -1 })
      .limit(20)
      .populate('performedBy', 'name email role')
      .lean()
      .catch(() => []);

    const closureReadiness = await this._evaluateClosureReadiness(caseDoc);

    return {
      _id: caseDoc._id,
      caseNumber: caseDoc.caseNumber,
      title: caseDoc.title,
      description: caseDoc.description,
      type: caseDoc.type,
      category: caseDoc.category,
      status: caseDoc.status,
      priority: caseDoc.priority,
      sensitivity: caseDoc.sensitivity,
      location: caseDoc.location,
      incidentDate: caseDoc.incidentDate,
      reportedDate: caseDoc.reportedDate,
      createdBy: caseDoc.createdBy,
      assignedOfficers: caseDoc.assignedOfficers,
      investigators: caseDoc.investigators,
      assignedTeam: caseDoc.assignedTeam,
      seniorOfficer: caseDoc.seniorOfficer,
      superOfficer: caseDoc.superOfficer,
      relatedPersons: caseDoc.relatedPersons || [],
      relatedDocuments: caseDoc.relatedDocuments || [],
      relatedEvidence: caseDoc.relatedEvidence || [],
      relatedSafetyReports: caseDoc.relatedSafetyReports || [],
      tags: caseDoc.tags || [],
      notes,
      investigationReport: caseDoc.investigationReport || null,
      // Senior Officer review rounds, newest first. Rounds carry raw user refs
      // (mirroring investigationReport.submittedBy) and are immutable once set.
      seniorReviews: (caseDoc.seniorReviews || [])
        .slice()
        .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)),
      // Conditional legal review state. legalReviewRequired is set ONLY by an
      // explicit audited officer request — never automatically by sensitivity,
      // document type, or AI signals. Rounds are newest-first.
      legalReviewRequired: caseDoc.legalReviewRequired === true,
      legalReviewReason: caseDoc.legalReviewReason || null,
      legalReviewRequestedBy: caseDoc.legalReviewRequestedBy || null,
      legalReviews: (caseDoc.legalReviews || [])
        .slice()
        .sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)),
      // Conditional higher-command (super officer) review state.
      // superOfficerReviewRequired is set ONLY by an explicit audited escalation
      // or documented business rule — never automatically by sensitivity,
      // document type, or AI signals. Rounds are newest-first. Approval is
      // supervisory/command approval of the package only.
      superOfficerReviewRequired: caseDoc.superOfficerReviewRequired === true,
      superOfficerReviewReason: caseDoc.superOfficerReviewReason || null,
      superOfficerReviewRequestedBy: caseDoc.superOfficerReviewRequestedBy || null,
      superReviews: (caseDoc.superReviews || [])
        .slice()
        .sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)),
      // Conditional court-side review state. courtReviewRequired is set ONLY by
      // an explicit audited officer request for a court-related requirement —
      // never automatically by sensitivity, document type (COURT_DOCUMENT), or
      // AI signals. Rounds are the audited read-only lifecycle
      // REQUESTED -> ASSIGNED -> ACCESSED -> RESPONSE_RECORDED -> COMPLETED and
      // are newest-first. A completed court-side review never closes or archives
      // the case and never declares guilt or a verdict.
      courtReviewRequired: caseDoc.courtReviewRequired === true,
      courtReviewReason: caseDoc.courtReviewReason || null,
      courtReviewRequestedBy: caseDoc.courtReviewRequestedBy || null,
      courtReviews: (caseDoc.courtReviews || [])
        .slice()
        .sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)),
      timeline,
      workflowHistory: caseDoc.workflowHistory || [],
      closedAt: caseDoc.closedAt,
      closedBy: caseDoc.closedBy || null,
      closureReason: caseDoc.closureReason || null,
      archivedAt: caseDoc.archivedAt,
      archivedBy: caseDoc.archivedBy || null,
      archiveReason: caseDoc.archiveReason || null,
      closingSummary: caseDoc.closingSummary || null,
      legalHold: caseDoc.legalHold === true,
      legalHoldReason: caseDoc.legalHoldReason || null,
      legalHoldPlacedBy: caseDoc.legalHoldPlacedBy || null,
      legalHoldPlacedAt: caseDoc.legalHoldPlacedAt || null,
      retentionPolicy: caseDoc.retentionPolicy || null,
      retentionUntil: caseDoc.retentionUntil || null,
      closureReadiness,
      createdAt: caseDoc.createdAt,
      updatedAt: caseDoc.updatedAt,
      recentActivity,
      access: {
        canUpdate: canModifyCase(user, caseDoc) && hasPermission(user, PERMISSIONS.CASES_UPDATE),
        canAssign: hasPermission(user, PERMISSIONS.CASES_ASSIGN) && !isClosedOrArchived(caseDoc) && canViewCase(user, caseDoc),
        canChangeStatus: hasPermission(user, PERMISSIONS.CASES_STATUS) && canViewCase(user, caseDoc),
        canReopen:
          hasPermission(user, PERMISSIONS.CASES_STATUS) &&
          canViewCase(user, caseDoc) &&
          [CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED, CASE_STATUSES.REJECTED, CASE_STATUSES.ON_HOLD].includes(caseDoc.status) &&
          [ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER].includes(user.role),
        canAddNotes: hasPermission(user, PERMISSIONS.CASES_NOTES) && canViewCase(user, caseDoc),
        canClose: hasPermission(user, PERMISSIONS.CASES_CLOSE) && canViewCase(user, caseDoc),
        canArchive:
          hasPermission(user, PERMISSIONS.CASES_ARCHIVE) &&
          caseDoc.status === CASE_STATUSES.CLOSED &&
          canViewCase(user, caseDoc),
        canDelete: hasPermission(user, PERMISSIONS.CASES_DELETE),
        canChangePriority: hasPermission(user, PERMISSIONS.CASES_PRIORITY) && canViewCase(user, caseDoc),
        canChangeSensitivity: hasPermission(user, PERMISSIONS.CASES_SENSITIVITY) && canViewCase(user, caseDoc),
        canRequestLegalReview: hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REQUEST) && !isClosedOrArchived(caseDoc) && canModifyCase(user, caseDoc),
        canRequestSuperReview: hasPermission(user, PERMISSIONS.SUPER_REVIEW_REQUEST) && !isClosedOrArchived(caseDoc) && canModifyCase(user, caseDoc),
        canRequestCourtReview: hasPermission(user, PERMISSIONS.COURT_REVIEW_REQUEST) && !isClosedOrArchived(caseDoc) && canModifyCase(user, caseDoc),
        canRespondCourtReview: hasPermission(user, PERMISSIONS.COURT_REVIEW_RESPOND) && canViewCase(user, caseDoc),
      },
    };
  }

  /**
   * Server-side closure gate. Determines whether a case satisfies every
   * required business rule before an authorized human may record the final
   * decision and close it. Produces a readiness structure that is exposed to
   * the UI (closureReadiness) and used by closeCase / the generic update path:
   *
   *   - checks: ordered list of { key, label, ok, blocking, reason } covering
   *     the investigation report, senior review, conditional legal/super/court
   *     reviews (when required), outstanding forensic requests, plus
   *     informational rows for legal hold and the final human decision.
   *   - blocked: true when any blocking check is not satisfied.
   *   - blockers: [{ key, reason }] of the unsatisfied blocking checks.
   *
   * Final decision authority is human-only: this gate NEVER auto-approves,
   * never auto-closes, never declares guilt or a verdict, and never creates a
   * forensic request to satisfy itself. The forensic query is guarded by model
   * availability so a partially-wired deployment degrades gracefully instead
   * of silently blocking closure.
   */
  async _evaluateClosureReadiness(caseDoc) {
    const checks = [];
    const pushCheck = (key, label, ok, blocking, reason) =>
      checks.push({ key, label, ok: !!ok, blocking: !!blocking, reason });

    const report = caseDoc.investigationReport;
    const reportSubmitted = !!(report && report.submittedBy && cleanString(report.summary));
    pushCheck(
      'INVESTIGATION_REPORT',
      'Investigation report',
      reportSubmitted,
      true,
      !report
        ? 'An investigation report is required before closure.'
        : report.submittedBy
          ? 'The investigation report needs a finalized summary.'
          : 'The investigation report has not been submitted.'
    );

    const latestRound = (list) =>
      (list || [])
        .slice()
        .sort((a, b) => new Date(b.submittedAt || b.requestedAt) - new Date(a.submittedAt || a.requestedAt))[0];

    const seniorRound = latestRound(caseDoc.seniorReviews);
    let seniorOk = false;
    let seniorReason = 'Senior review has not been completed.';
    if (seniorRound) {
      if (seniorRound.status === SENIOR_REVIEW_STATUSES.APPROVED) {
        seniorOk = true;
      } else if (seniorRound.status === SENIOR_REVIEW_STATUSES.PENDING) {
        seniorReason = 'Senior review is still pending.';
      } else if (seniorRound.status === SENIOR_REVIEW_STATUSES.SENT_BACK) {
        seniorReason = 'Senior review was sent back; corrections are outstanding.';
      } else if (seniorRound.status === SENIOR_REVIEW_STATUSES.REJECTED) {
        seniorReason = 'Senior review was rejected.';
      } else {
        seniorReason = 'Senior review has not been approved.';
      }
    }
    pushCheck('SENIOR_REVIEW', 'Senior review approval', seniorOk, true, seniorReason);

    let legalOk = true;
    let legalReason = 'Legal review satisfied (not required).';
    if (caseDoc.legalReviewRequired === true) {
      legalOk = false;
      const round = latestRound(caseDoc.legalReviews);
      if (!round) {
        legalReason = 'Legal review was requested but never initiated.';
      } else if (round.status === LEGAL_REVIEW_STATUSES.APPROVED) {
        legalOk = true;
        legalReason = 'Legal review approved.';
      } else if (round.status === LEGAL_REVIEW_STATUSES.PENDING) {
        legalReason = 'Legal review is still pending.';
      } else if (round.status === LEGAL_REVIEW_STATUSES.SENT_BACK) {
        legalReason = 'Legal review was sent back for correction.';
      } else if (round.status === LEGAL_REVIEW_STATUSES.REJECTED) {
        legalReason = 'Legal review was rejected.';
      } else {
        legalReason = 'Legal review has not been approved.';
      }
    }
    pushCheck('LEGAL_REVIEW', 'Legal review approval', legalOk, true, legalReason);

    let superOk = true;
    let superReason = 'Super officer review satisfied (not required).';
    if (caseDoc.superOfficerReviewRequired === true) {
      superOk = false;
      const round = latestRound(caseDoc.superReviews);
      if (!round) {
        superReason = 'Super officer review was required but never initiated.';
      } else if (round.status === SUPER_REVIEW_STATUSES.APPROVED) {
        superOk = true;
        superReason = 'Super officer review approved.';
      } else if (round.status === SUPER_REVIEW_STATUSES.PENDING) {
        superReason = 'Super officer review is still pending.';
      } else if (round.status === SUPER_REVIEW_STATUSES.SENT_BACK) {
        superReason = 'Super officer review was sent back for correction.';
      } else if (round.status === SUPER_REVIEW_STATUSES.REJECTED) {
        superReason = 'Super officer review was rejected.';
      } else {
        superReason = 'Super officer review has not been approved.';
      }
    }
    pushCheck('SUPER_REVIEW', 'Super officer review approval', superOk, true, superReason);

    let courtOk = true;
    let courtReason = 'Court-side review satisfied (not required).';
    if (caseDoc.courtReviewRequired === true) {
      courtOk = false;
      const round = latestRound(caseDoc.courtReviews);
      if (!round) {
        courtReason = 'Court-side review was requested but never initiated.';
      } else if (round.status === COURT_REVIEW_STATUSES.COMPLETED) {
        courtOk = true;
        courtReason = 'Court-side review completed.';
      } else {
        courtReason = 'Court-side review is not complete.';
      }
    }
    pushCheck('COURT_REVIEW', 'Court-side review completion', courtOk, true, courtReason);

    let forensicOk = true;
    let forensicReason = 'No outstanding forensic examination requests.';
    // The forensic query runs only when the model is wired AND a database
    // connection exists (unit tests exercise this service with mocked models
    // and no live connection). Without a live DB the final save inside
    // closeCase/archiveCase still fails loudly, so a skipped check here cannot
    // silently mask real problems.
    if (
      typeof ForensicExaminationRequest !== 'undefined' &&
      typeof ForensicExaminationRequest.findOne === 'function' &&
      isDBConnected()
    ) {
      let outstanding = await ForensicExaminationRequest.findOne({
        caseId: caseDoc._id,
        status: { $ne: FORENSIC_REQUEST_STATUSES.COMPLETED },
      });
      outstanding = outstanding && typeof outstanding.lean === 'function' ? outstanding.lean() : outstanding;
      if (outstanding) {
        forensicOk = false;
        forensicReason = 'Outstanding forensic examination requests must be completed before closure.';
      }
    }
    pushCheck('FORENSIC', 'Forensic examination completion', forensicOk, true, forensicReason);

    // Informational rows — these never block closure/archival by themselves.
    pushCheck(
      'FINAL_DECISION',
      'Authorized final decision',
      false,
      false,
      'An authorized official must record the final decision to close the case.'
    );
    pushCheck(
      'LEGAL_HOLD',
      'Legal hold status',
      !(caseDoc.legalHold === true),
      false,
      caseDoc.legalHold === true
        ? 'Case is under a legal hold — closure/archival preserve all records.'
        : 'No legal hold on this case.'
    );

    const blockers = checks.filter((c) => c.blocking && !c.ok).map(({ key, reason }) => ({ key, reason }));
    return { checks, blockers, blocked: blockers.length > 0 };
  }

  // Records a blocked closure/archival attempt so failed or unauthorized
  // attempts never silently disappear from the audit trail.
  async _logBlocked(event, caseDoc, user, req, details = {}) {
    await auditService.log(
      event,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, status: caseDoc.status, ...details },
      req,
      { result: 'FAILURE' }
    );
  }

  async updateCase(caseId, updateData, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canModifyCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'update denied');
      throw httpError('You do not have permission to update this case.', 403);
    }

    // Protected fields can never be set through the update API
    const protectedFields = ['createdBy', 'caseNumber', 'relatedDocuments', 'relatedEvidence', 'closedAt', 'archivedAt', 'deleted', 'legalReviewRequired', 'legalReviewReason', 'legalReviewRequestedBy', 'legalReviews', 'superOfficerReviewRequired', 'superOfficerReviewReason', 'superOfficerReviewRequestedBy', 'superReviews'];
    for (const field of protectedFields) {
      if (updateData[field] !== undefined) {
        throw httpError(`Field "${field}" is protected and cannot be modified.`, 400);
      }
    }

    const allowedFields = ['title', 'description', 'type', 'category', 'location', 'incidentDate', 'tags', 'relatedPersons'];
    let changed = false;
    let statusChanged = false;
    let priorityChanged = false;
    let sensitivityChanged = false;
    let statusTransitionFrom = null;

    allowedFields.forEach((field) => {
      if (updateData[field] !== undefined) {
        if ((field === 'location' || field === 'category') && updateData[field] === '') {
          caseDoc[field] = null;
        } else {
          caseDoc[field] = updateData[field];
        }
        changed = true;
      }
    });

    if (updateData.status !== undefined && updateData.status !== caseDoc.status) {
      if (!hasPermission(user, PERMISSIONS.CASES_STATUS)) {
        throw httpError('Insufficient permissions to change case status.', 403);
      }
      const requested = updateData.status;
      const allowed = CASE_STATUS_TRANSITIONS[caseDoc.status] || [];
      if (!allowed.includes(requested)) {
        throw httpError(`Invalid status transition from ${caseDoc.status} to ${requested}.`, 400);
      }
      const authorityRoles = AUTHORITY_TRANSITIONS[requested];
      if (authorityRoles && !authorityRoles.includes(user.role)) {
        throw httpError('This status transition requires senior officer authority or above.', 403);
      }
      // Separation of duties, mirroring the review services and the
      // close/reopen paths: an officer must never approve or reject a case they
      // created or whose investigation they submitted via the generic status
      // path. SUPER_ADMIN is exempt (platform administration), identical to the
      // review-service exemption.
      if (
        (requested === CASE_STATUSES.APPROVED || requested === CASE_STATUSES.REJECTED)
        && user.role !== ROLES.SUPER_ADMIN
      ) {
        const isSelf =
          String(user.id) === idRef(caseDoc.createdBy) ||
          String(user.id) === idRef(caseDoc.investigationReport && caseDoc.investigationReport.submittedBy);
        if (isSelf) {
          throw httpError('You cannot approve or reject a case you created or whose investigation you submitted.', 403);
        }
      }
      // PENDING_REVIEW is the readiness hand-off: an investigation cannot be
      // sent for review until a structured investigation report with a summary
      // exists. SUPER_ADMIN may still move a case directly for administration.
      if (requested === CASE_STATUSES.PENDING_REVIEW && user.role !== ROLES.SUPER_ADMIN) {
        const report = caseDoc.investigationReport;
        if (!report || !cleanString(report.summary)) {
          throw httpError('A completed investigation report is required before moving a case to PENDING_REVIEW.', 400);
        }
      }
      // CLOSED / ARCHIVED are gated destinations. They must never be reachable
      // via the generic status-update path using only CASES_STATUS (an
      // INVESTIGATION_OFFICER holds CASES_STATUS + CASES_UPDATE but not
      // CASES_CLOSE / CASES_ARCHIVE). enforce the same permissions as the
      // dedicated close/archive endpoints, require a recorded reason, apply the
      // same closure gate, and require CLOSED before ARCHIVED — direct API
      // manipulation cannot bypass the review / final-decision checks.
      if (requested === CASE_STATUSES.CLOSED && !hasPermission(user, PERMISSIONS.CASES_CLOSE)) {
        throw httpError('Insufficient permissions to close cases.', 403);
      }
      if (requested === CASE_STATUSES.ARCHIVED && !hasPermission(user, PERMISSIONS.CASES_ARCHIVE)) {
        throw httpError('Insufficient permissions to archive cases.', 403);
      }
      if (requested === CASE_STATUSES.CLOSED || requested === CASE_STATUSES.ARCHIVED) {
        const isClose = requested === CASE_STATUSES.CLOSED;
        const reasonField = isClose ? 'closureReason' : 'archiveReason';
        const minLen = isClose ? 10 : 5;
        const reasonLabel = isClose ? 'closure' : 'archive';
        const reason = cleanString(updateData[reasonField]);
        if (reason.length < minLen) {
          throw httpError(`A ${reasonLabel} reason (${minLen}+ characters) is required to move a case to ${requested}.`, 400);
        }
        if (isClose) {
          const readiness = await this._evaluateClosureReadiness(caseDoc);
          if (readiness.blocked) {
            await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, {
              reason: 'requirements_not_met',
              blockers: readiness.blockers.map((b) => b.reason),
            });
            throw blockedError(
              'CASE_CLOSURE_BLOCKED',
              `Case cannot be closed yet (${readiness.blockers.length} requirement${readiness.blockers.length === 1 ? '' : 's'} not met).`,
              readiness.blockers
            );
          }
          caseDoc.closureReason = reason;
        } else {
          if (caseDoc.status !== CASE_STATUSES.CLOSED) {
            await this._logBlocked(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, caseDoc, user, req, {
              reason: 'not_closed',
              blockers: [`Case must be CLOSED before archival (current: ${caseDoc.status}).`],
            });
            throw blockedError(
              'CASE_ARCHIVE_BLOCKED',
              `Case must be CLOSED before it can be archived (current status ${caseDoc.status}).`,
              [{ key: 'CASE_STATUS', reason: `Case must be CLOSED before archival (current: ${caseDoc.status}).` }]
            );
          }
          caseDoc.archiveReason = reason;
        }
      }
      const from = caseDoc.status;
      caseDoc.status = requested;
      statusChanged = true;
      changed = true;
      if (requested === CASE_STATUSES.CLOSED) {
        caseDoc.closedAt = new Date();
        caseDoc.closedBy = user.id;
        caseDoc.archivedAt = null;
      } else if (requested === CASE_STATUSES.ARCHIVED) {
        caseDoc.archivedAt = new Date();
        caseDoc.archivedBy = user.id;
      } else if (from === CASE_STATUSES.CLOSED || from === CASE_STATUSES.ARCHIVED) {
        // Reopening a closed/archived case clears the lifecycle timestamps.
        caseDoc.closedAt = null;
        caseDoc.archivedAt = null;
      }
      addTimeline(caseDoc, 'CASE_STATUS_CHANGED', `Status changed from ${from} to ${requested}`, user, { from, to: requested });
      statusTransitionFrom = from;
    }

    if (updateData.priority !== undefined && updateData.priority !== caseDoc.priority) {
      if (!hasPermission(user, PERMISSIONS.CASES_PRIORITY)) {
        throw httpError('Insufficient permissions to change case priority.', 403);
      }
      const from = caseDoc.priority;
      caseDoc.priority = updateData.priority;
      priorityChanged = true;
      changed = true;
      addTimeline(caseDoc, 'CASE_PRIORITY_CHANGED', `Priority changed from ${from} to ${caseDoc.priority}`, user, { from, to: caseDoc.priority });
    }

    if (updateData.sensitivity !== undefined && updateData.sensitivity !== caseDoc.sensitivity) {
      if (!hasPermission(user, PERMISSIONS.CASES_SENSITIVITY)) {
        throw httpError('Insufficient permissions to change case sensitivity.', 403);
      }
      if (SENSITIVITY_RANK[updateData.sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
        throw httpError('Insufficient clearance to set this sensitivity level.', 403);
      }
      const from = caseDoc.sensitivity;
      caseDoc.sensitivity = updateData.sensitivity;
      sensitivityChanged = true;
      changed = true;
      addTimeline(caseDoc, 'CASE_SENSITIVITY_CHANGED', `Sensitivity changed from ${from} to ${caseDoc.sensitivity}`, user, { from, to: caseDoc.sensitivity });
    }

    if (!changed) {
      throw httpError('No valid fields provided to update.', 400);
    }

    await caseDoc.save();

    if (statusChanged) {
      await auditService.log(
        AUDIT_EVENTS.CASE_STATUS_CHANGED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, from: statusTransitionFrom, to: caseDoc.status, status: caseDoc.status },
        req
      );
    }
    if (priorityChanged) {
      await auditService.log(
        AUDIT_EVENTS.CASE_PRIORITY_CHANGED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, priority: caseDoc.priority },
        req
      );
    }
    if (sensitivityChanged) {
      await auditService.log(
        AUDIT_EVENTS.CASE_SENSITIVITY_CHANGED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, sensitivity: caseDoc.sensitivity },
        req
      );
    }
    await auditService.log(
      AUDIT_EVENTS.CASE_UPDATED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, changed: updateData },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async _loadAssignableUsers(assignments) {
    const userIds = assignments.map((a) => a.userId);
    const users = await User.find({ _id: { $in: userIds } }).select('_id name email role isActive');
    const byId = new Map(users.map((u) => [String(u._id), u]));
    if (users.length !== new Set(userIds.map((x) => String(x))).size) {
      throw httpError('One or more assigned users do not exist.', 400);
    }
    assignments.forEach((a) => {
      const target = byId.get(String(a.userId));
      if (!target) throw httpError('Invalid user in assignment.', 400);
      if (!target.isActive) throw httpError(`Cannot assign inactive user: ${target.email}`, 400);
      if (a.role && target.role !== a.role) {
        throw httpError(`User ${target.email} has role ${target.role}, not ${a.role}. Assignment rejected.`, 400);
      }
    });
    return byId;
  }

  async assignOfficers(caseId, assignments, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_ASSIGN)) {
      throw httpError('Insufficient permissions to assign cases.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'assignment denied');
      throw httpError('You do not have access to this case.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Cannot assign officers to a closed or archived case.', 400);
    }

    await this._loadAssignableUsers(assignments);

    const existingKeys = new Set(
      caseDoc.assignedOfficers.map((o) => o.userId ? String(o.userId._id || o.userId) : null)
    );
    let wasExisting = false;

    for (const assignment of assignments) {
      const targetId = String(assignment.userId._id || assignment.userId);
      const roleType = assignment.roleType || 'ASIGNEE';

      if (roleType === 'SENIOR') {
        caseDoc.seniorOfficer = assignment.userId;
      } else if (roleType === 'SUPER') {
        caseDoc.superOfficer = assignment.userId;
      } else if (roleType === 'INVESTIGATOR') {
        if (!caseDoc.investigators.map((i) => String(i._id || i)).includes(targetId)) {
          caseDoc.investigators.push(assignment.userId);
        }
      } else if (roleType === 'TEAM') {
        if (!caseDoc.assignedTeam.map((t) => String(t._id || t)).includes(targetId)) {
          caseDoc.assignedTeam.push(assignment.userId);
        }
      } else {
        const existing = caseDoc.assignedOfficers.find((o) => o.userId && String(o.userId._id || o.userId) === targetId);
        if (existing) {
          existing.role = assignment.role || existing.role;
          existing.assignedAt = new Date();
          existing.assignedBy = user.id;
          wasExisting = true;
        } else {
          caseDoc.assignedOfficers.push({
            userId: assignment.userId,
            role: assignment.role,
            assignedAt: new Date(),
            assignedBy: user.id,
          });
        }
      }
    }

    addTimeline(caseDoc, 'CASE_ASSIGNED', 'Case personnel assigned', user, { assignments });
    await caseDoc.save();

    await auditService.log(
      wasExisting ? AUDIT_EVENTS.CASE_REASSIGNED : AUDIT_EVENTS.CASE_ASSIGNED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, assignments },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async addInvestigator(caseId, userId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_ASSIGN)) {
      throw httpError('Insufficient permissions to manage investigators.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'investigator add denied');
      throw httpError('You do not have access to this case.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Cannot modify investigators on a closed or archived case.', 400);
    }

    const target = await User.findById(userId).select('_id name email role isActive');
    if (!target) throw httpError('User not found.', 404);
    if (!target.isActive) throw httpError('Cannot add an inactive user.', 400);

    if (!caseDoc.investigators.some((i) => String(i._id || i) === String(userId))) {
      caseDoc.investigators.push(target._id);
      addTimeline(caseDoc, 'INVESTIGATOR_ADDED', `${target.name} added as investigator`, user, { userId });
      await caseDoc.save();
      await auditService.log(
        AUDIT_EVENTS.INVESTIGATOR_ADDED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, investigator: target.email },
        req
      );
    }
    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async removeInvestigator(caseId, userId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_ASSIGN)) {
      throw httpError('Insufficient permissions to manage investigators.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'investigator remove denied');
      throw httpError('You do not have access to this case.', 403);
    }

    const before = caseDoc.investigators.length;
    caseDoc.investigators = caseDoc.investigators.filter((i) => String(i._id || i) !== String(userId));
    if (caseDoc.investigators.length < before) {
      const removed = await User.findById(userId).select('name email').lean();
      addTimeline(caseDoc, 'INVESTIGATOR_REMOVED', `${removed ? removed.name : 'Investigator'} removed`, user, { userId });
      await caseDoc.save();
      await auditService.log(
        AUDIT_EVENTS.INVESTIGATOR_REMOVED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, investigator: removed ? removed.email : userId },
        req
      );
    }
    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async addNote(caseId, text, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_NOTES)) {
      throw httpError('Insufficient permissions to add case notes.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'note denied');
      throw httpError('You do not have access to this case.', 403);
    }
    if (caseDoc.status === CASE_STATUSES.ARCHIVED) {
      throw httpError('Cannot add notes to an archived case.', 400);
    }

    caseDoc.notes.push({ text, author: user.id, timestamp: new Date() });
    addTimeline(caseDoc, 'CASE_NOTE_ADDED', 'Case note added', user);
    await caseDoc.save();

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexCase(caseDoc).catch(() => {});

    await auditService.log(
      AUDIT_EVENTS.CASE_NOTE_ADDED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async upsertInvestigationReport(caseId, reportData, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canModifyCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'investigation report update denied');
      throw httpError('You do not have permission to update the investigation report for this case.', 403);
    }

    const supportingDocuments = reportData.supportingDocuments !== undefined
      ? cleanStringArray(reportData.supportingDocuments)
      : undefined;
    const supportingEvidence = reportData.supportingEvidence !== undefined
      ? cleanStringArray(reportData.supportingEvidence)
      : undefined;

    if (supportingDocuments) {
      await reportRefsBelongToCase(caseDoc._id, supportingDocuments, []);
    }
    if (supportingEvidence) {
      await reportRefsBelongToCase(caseDoc._id, [], supportingEvidence);
    }

    const previous = caseDoc.investigationReport || {};
    const next = {
      summary: reportData.summary !== undefined ? cleanString(reportData.summary) : cleanString(previous.summary),
      activities: reportData.activities !== undefined
        ? (reportData.activities || []).slice(0, 200).map((a) => ({
            description: cleanString(a && a.description),
            date: a && a.date ? new Date(a.date) : null,
            performedBy: user.id,
          }))
        : (previous.activities || []),
      findings: reportData.findings !== undefined
        ? (reportData.findings || []).slice(0, 200).map((f) => ({
            description: cleanString(f && f.description),
            severity: cleanString(f && f.severity),
          }))
        : (previous.findings || []),
      supportingDocuments: supportingDocuments !== undefined ? supportingDocuments : (previous.supportingDocuments || []),
      supportingEvidence: supportingEvidence !== undefined ? supportingEvidence : (previous.supportingEvidence || []),
      outstandingIssues: reportData.outstandingIssues !== undefined
        ? (cleanStringArray(reportData.outstandingIssues) || [])
        : (previous.outstandingIssues || []),
      recommendation: reportData.recommendation !== undefined ? cleanString(reportData.recommendation) : cleanString(previous.recommendation),
      aiAdvisoryNotes: reportData.aiAdvisoryNotes !== undefined ? cleanString(reportData.aiAdvisoryNotes) : cleanString(previous.aiAdvisoryNotes),
      version: (previous.version || 0) + 1,
      updatedBy: user.id,
      updatedAt: new Date(),
      submittedBy: previous.submittedBy || null,
      submittedAt: previous.submittedAt || null,
    };

    caseDoc.investigationReport = next;
    addTimeline(caseDoc, 'INVESTIGATION_REPORT_UPDATED', 'Investigation report updated', user, { version: next.version });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.INVESTIGATION_REPORT_UPDATED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, version: next.version, hasSummary: Boolean(next.summary) },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async submitInvestigation(caseId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canModifyCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'investigation submit denied');
      throw httpError('You do not have permission to submit the investigation for review.', 403);
    }

    const report = caseDoc.investigationReport;
    if (!report || !cleanString(report.summary)) {
      throw httpError('An investigation report with a summary is required before submitting for review.', 400);
    }

    const allowed = CASE_STATUS_TRANSITIONS[caseDoc.status] || [];
    if (!allowed.includes(CASE_STATUSES.PENDING_REVIEW)) {
      throw httpError(`Case with status ${caseDoc.status} cannot be submitted for review.`, 400);
    }

    const from = caseDoc.status;
    caseDoc.status = CASE_STATUSES.PENDING_REVIEW;
    caseDoc.investigationReport = {
      ...(caseDoc.investigationReport.toObject ? caseDoc.investigationReport.toObject() : caseDoc.investigationReport),
      submittedBy: user.id,
      submittedAt: new Date(),
    };
    // Open a fresh Senior Officer review round for this submission. Rounds are
    // append-only: a new submission after a send-back / rejection opens a new
    // round while historical decisions remain immutable on the case record.
    caseDoc.seniorReviews = caseDoc.seniorReviews || [];
    caseDoc.seniorReviews.push({
      round: caseDoc.seniorReviews.length + 1,
      status: SENIOR_REVIEW_STATUSES.PENDING,
      assignedTo: caseDoc.seniorOfficer || null,
      reportVersion: caseDoc.investigationReport.version,
      submittedBy: user.id,
      submittedAt: new Date(),
    });
    // Conditional legal review: when an officer has flagged the case and the
    // last legal round was sent back, a fresh round opens for this submission.
    // Legal review never re-opens automatically on the flag alone.
    if (caseDoc.legalReviewRequired) {
      const legalRounds = caseDoc.legalReviews || [];
      const lastLegal = legalRounds[legalRounds.length - 1];
      if (lastLegal && lastLegal.status === LEGAL_REVIEW_STATUSES.SENT_BACK) {
        caseDoc.legalReviews = legalRounds;
        caseDoc.legalReviews.push({
          round: legalRounds.length + 1,
          status: LEGAL_REVIEW_STATUSES.PENDING,
          requester: caseDoc.legalReviewRequestedBy || user.id,
          requestReason: caseDoc.legalReviewReason || null,
          requestedAt: new Date(),
        });
        addTimeline(caseDoc, 'LEGAL_REVIEW_REOPENED', 'Legal review re-opened after send-back', user, { round: legalRounds.length });
      }
    }
    // Conditional higher-command review: when superOfficerReviewRequired and the
    // last super review round was sent back, a fresh round opens for this
    // submission. Super review never re-opens automatically on the flag alone or
    // on any AI/sensitivity signal.
    if (caseDoc.superOfficerReviewRequired) {
      const superRounds = caseDoc.superReviews || [];
      const lastSuper = superRounds[superRounds.length - 1];
      if (lastSuper && lastSuper.status === SUPER_REVIEW_STATUSES.SENT_BACK) {
        caseDoc.superReviews = superRounds;
        caseDoc.superReviews.push({
          round: superRounds.length + 1,
          status: SUPER_REVIEW_STATUSES.PENDING,
          requester: caseDoc.superOfficerReviewRequestedBy || user.id,
          requestReason: caseDoc.superOfficerReviewReason || null,
          requestedAt: new Date(),
          assignedTo: caseDoc.superOfficer || null,
        });
        addTimeline(caseDoc, 'SUPER_REVIEW_REOPENED', 'Higher-command review re-opened after send-back', user, { round: superRounds.length });
      }
    }
    addTimeline(caseDoc, 'INVESTIGATION_REPORT_SUBMITTED', `Investigation submitted for review (from ${from})`, user, {
      from,
      to: CASE_STATUSES.PENDING_REVIEW,
      version: caseDoc.investigationReport.version,
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.INVESTIGATION_REPORT_SUBMITTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.PENDING_REVIEW, reportVersion: caseDoc.investigationReport.version },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async closeCase(caseId, user, req, { closureReason, closingSummary } = {}) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_CLOSE)) {
      await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, { reason: 'insufficient_permissions' });
      throw httpError('Insufficient permissions to close cases.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'close denied');
      throw httpError('You do not have access to this case.', 403);
    }

    const reason = cleanString(closureReason);
    if (reason.length < 10) {
      const blockers = [{ key: 'CLOSURE_REASON', reason: 'A closure reason (minimum 10 characters) is required.' }];
      await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, {
        reason: 'missing_reason',
        blockers: blockers.map((b) => b.reason),
      });
      throw blockedError('CASE_CLOSURE_BLOCKED', 'A closure reason is required to close this case.', blockers);
    }

    const allowed = CASE_STATUS_TRANSITIONS[caseDoc.status] || [];
    if (!allowed.includes(CASE_STATUSES.CLOSED)) {
      const blockers = [{ key: 'CASE_STATUS', reason: `Case cannot be closed from status ${caseDoc.status}.` }];
      await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, {
        reason: 'invalid_status',
        blockers: blockers.map((b) => b.reason),
      });
      throw blockedError('CASE_CLOSURE_BLOCKED', `Case cannot be closed from status ${caseDoc.status}.`, blockers);
    }

    // The final decision to close is an authorized HUMAN action. The gate below
    // verifies the investigation report, senior approval and any conditional
    // legal / super / court reviews and outstanding forensic requests are
    // satisfied. It never auto-approves anything.
    const readiness = await this._evaluateClosureReadiness(caseDoc);
    if (readiness.blocked) {
      await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, {
        reason: 'requirements_not_met',
        blockers: readiness.blockers.map((b) => b.reason),
      });
      throw blockedError(
        'CASE_CLOSURE_BLOCKED',
        `Case cannot be closed yet (${readiness.blockers.length} requirement${readiness.blockers.length === 1 ? '' : 's'} not met).`,
        readiness.blockers
      );
    }

    // Separation of duties, mirroring senior review: the officer recording the
    // final decision cannot be the case creator or the investigation submitter.
    if (user.role !== ROLES.SUPER_ADMIN) {
      const isSelf =
        String(user.id) === idRef(caseDoc.createdBy) ||
        String(user.id) === idRef(caseDoc.investigationReport && caseDoc.investigationReport.submittedBy);
      if (isSelf) {
        const blockers = [{ key: 'SOD', reason: 'You cannot close a case you created or whose investigation you submitted.' }];
        await this._logBlocked(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, caseDoc, user, req, {
          reason: 'conflict_of_interest',
          blockers: blockers.map((b) => b.reason),
        });
        throw blockedError('CASE_CLOSURE_BLOCKED', 'You cannot close a case you created or whose investigation you submitted.', blockers);
      }
    }

    const from = caseDoc.status;
    caseDoc.status = CASE_STATUSES.CLOSED;
    caseDoc.closedAt = new Date();
    caseDoc.closedBy = user.id;
    caseDoc.closureReason = reason;
    caseDoc.archivedAt = null;
    if (closingSummary) caseDoc.closingSummary = cleanString(closingSummary) || undefined;
    addTimeline(caseDoc, 'CASE_CLOSED', 'Case closed', user, { summary: cleanString(closingSummary) || null, reason });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.CASE_CLOSED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, closedAt: caseDoc.closedAt, closedBy: user.id, reason },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async archiveCase(caseId, user, req, reason) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_ARCHIVE)) {
      await this._logBlocked(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, caseDoc, user, req, { reason: 'insufficient_permissions' });
      throw httpError('Insufficient permissions to archive cases.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'archive denied');
      throw httpError('You do not have access to this case.', 403);
    }

    const cleanReason = cleanString(reason);
    if (cleanReason.length < 5) {
      const blockers = [{ key: 'ARCHIVE_REASON', reason: 'A reason (minimum 5 characters) is required.' }];
      await this._logBlocked(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, caseDoc, user, req, {
        reason: 'missing_reason',
        blockers: blockers.map((b) => b.reason),
      });
      throw blockedError('CASE_ARCHIVE_BLOCKED', 'A reason is required to archive this case.', blockers);
    }
    if (caseDoc.status === CASE_STATUSES.ARCHIVED) {
      const blockers = [{ key: 'CASE_STATUS', reason: 'Case is already archived.' }];
      await this._logBlocked(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, caseDoc, user, req, {
        reason: 'already_archived',
        blockers: blockers.map((b) => b.reason),
      });
      throw blockedError('CASE_ARCHIVE_BLOCKED', 'Case is already archived.', blockers);
    }
    if (caseDoc.status !== CASE_STATUSES.CLOSED) {
      const blockers = [{ key: 'CASE_STATUS', reason: `Case must be CLOSED before archival (current: ${caseDoc.status}).` }];
      await this._logBlocked(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, caseDoc, user, req, {
        reason: 'not_closed',
        blockers: blockers.map((b) => b.reason),
      });
      throw blockedError('CASE_ARCHIVE_BLOCKED', `Case must be CLOSED before it can be archived (current status ${caseDoc.status}).`, blockers);
    }

    const from = caseDoc.status;
    caseDoc.status = CASE_STATUSES.ARCHIVED;
    caseDoc.archivedAt = new Date();
    caseDoc.archivedBy = user.id;
    caseDoc.archiveReason = cleanReason;
    addTimeline(caseDoc, 'CASE_ARCHIVED', 'Case archived', user, { reason: cleanReason });
    await caseDoc.save();

    // Remove from search index (fire-and-forget) — archival is non-destructive:
    // records, timeline, audit and legal-hold data are all preserved.
    const searchService = require('./search.service');
    searchService.removeIndex('CASE', caseDoc._id).catch(() => {});

    await auditService.log(
      AUDIT_EVENTS.CASE_ARCHIVED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, archivedAt: caseDoc.archivedAt, archivedBy: user.id, reason: cleanReason },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async reopenCase(caseId, user, req, reason) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_STATUS)) {
      throw httpError('Insufficient permissions to reopen cases.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'reopen denied');
      throw httpError('You do not have access to this case.', 403);
    }

    const cleanReason = cleanString(reason);
    if (cleanReason.length < 5) {
      throw httpError('A reopen reason (minimum 5 characters) is required.', 400);
    }

    // Reopening reverses a final decision, so it requires the same
    // senior / command authority that can approve and close a case.
    if (![ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER].includes(user.role)) {
      throw httpError('Reopening a case requires senior officer authority or above.', 403);
    }

    if (![CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED, CASE_STATUSES.REJECTED, CASE_STATUSES.ON_HOLD].includes(caseDoc.status)) {
      throw httpError(`Case with status ${caseDoc.status} cannot be reopened.`, 400);
    }

    if (user.role !== ROLES.SUPER_ADMIN) {
      const isSelf =
        String(user.id) === idRef(caseDoc.createdBy) ||
        String(user.id) === idRef(caseDoc.investigationReport && caseDoc.investigationReport.submittedBy);
      if (isSelf) {
        throw httpError('You cannot reopen a case you created or whose investigation you submitted.', 403);
      }
    }

    const from = caseDoc.status;
    caseDoc.status = CASE_STATUSES.OPEN;
    if (from === CASE_STATUSES.ARCHIVED) {
      caseDoc.archivedAt = null;
    }
    caseDoc.closedAt = null;
    addTimeline(caseDoc, 'CASE_REOPENED', `Case reopened from ${from}`, user, { from, reason: cleanReason });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.CASE_REOPENED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, reason: cleanReason },
      req
    );

    return this.getCaseById(caseDoc._id, user, req, { auditView: false });
  }

  async softDelete(caseId, user, req, reason) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.CASES_DELETE)) {
      throw httpError('Insufficient permissions to delete cases.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'delete denied');
      throw httpError('You do not have access to this case.', 403);
    }
    if (caseDoc.deleted && caseDoc.deleted.isDeleted) {
      throw httpError('Case is already deleted.', 400);
    }
    if (caseDoc.legalHold) {
      await auditService.log(
        AUDIT_EVENTS.CASE_DELETED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, reason: 'legal_hold' },
        req,
        { result: 'FAILURE', reason: 'legal_hold', severity: SEVERITY.MEDIUM }
      );
      throw httpError('Case is under legal hold and cannot be deleted.', 403);
    }
    caseDoc.deleted = {
      isDeleted: true,
      deletedAt: new Date(),
      deletedBy: user.id,
      reason: reason || null,
    };
    addTimeline(caseDoc, 'CASE_DELETED', 'Case soft-deleted (hidden from normal access)', user, { reason: reason || null });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.CASE_DELETED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, reason: reason || null },
      req
    );

    return { _id: caseDoc._id, caseNumber: caseDoc.caseNumber, deleted: true };
  }

  async getCaseTimeline(caseId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'timeline denied');
      throw httpError('You do not have access to this case.', 403);
    }
    const populated = await caseDoc.populate('timeline.performedBy', 'name email role');
    const timeline = (populated.timeline || []).slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    return timeline;
  }

  async getCaseNotes(caseId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'notes denied');
      throw httpError('You do not have access to this case.', 403);
    }
    const populated = await caseDoc.populate('notes.author', 'name email role');
    return (populated.notes || []).slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  async getCaseTeam(caseId, user, req) {
    const caseDoc = await Case.findById(caseId)
      .populate('createdBy', 'name email role department')
      .populate('assignedOfficers.userId', 'name email role department')
      .populate('investigators', 'name email role department')
      .populate('assignedTeam', 'name email role department')
      .populate('seniorOfficer', 'name email role department')
      .populate('superOfficer', 'name email role department');
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, caseId, req, 'team denied');
      throw httpError('You do not have access to this case.', 403);
    }
    return {
      createdBy: caseDoc.createdBy,
      assignedOfficers: caseDoc.assignedOfficers,
      investigators: caseDoc.investigators,
      assignedTeam: caseDoc.assignedTeam,
      seniorOfficer: caseDoc.seniorOfficer,
      superOfficer: caseDoc.superOfficer,
    };
  }

  async placeLegalHold(caseId, user, reason, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Only SUPER_ADMIN can place a legal hold.', 403);
    }

    caseDoc.legalHold = true;
    caseDoc.legalHoldReason = reason || 'Court / legal hold';
    caseDoc.legalHoldPlacedBy = user.id;
    caseDoc.legalHoldPlacedAt = new Date();
    caseDoc.retentionUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    caseDoc.retentionPolicy = 'legal_hold';
    await caseDoc.save();

    await Document.updateMany(
      { caseId: caseDoc._id },
      {
        $set: {
          legalHold: true,
          legalHoldReason: caseDoc.legalHoldReason,
          legalHoldPlacedBy: user.id,
          legalHoldPlacedAt: new Date(),
          retentionUntil: caseDoc.retentionUntil,
          retentionPolicy: 'legal_hold',
        },
      }
    ).exec();

    await Evidence.updateMany(
      { caseId: caseDoc._id },
      {
        $set: {
          legalHold: true,
          legalHoldReason: caseDoc.legalHoldReason,
          legalHoldPlacedBy: user.id,
          legalHoldPlacedAt: new Date(),
          retentionUntil: caseDoc.retentionUntil,
          retentionPolicy: 'legal_hold',
        },
      }
    ).exec();

    await auditService.log(
      SECURITY_EVENTS.LEGAL_HOLD_PLACED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, reason: caseDoc.legalHoldReason },
      req,
      { severity: SEVERITY.HIGH }
    );

    return { _id: caseDoc._id, caseNumber: caseDoc.caseNumber, legalHold: true };
  }

  async removeLegalHold(caseId, user, req) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Only SUPER_ADMIN can remove a legal hold.', 403);
    }

    caseDoc.legalHold = false;
    caseDoc.legalHoldReason = null;
    caseDoc.legalHoldPlacedBy = null;
    caseDoc.legalHoldPlacedAt = null;
    await caseDoc.save();

    await Document.updateMany(
      { caseId: caseDoc._id },
      {
        $set: {
          legalHold: false,
          legalHoldReason: null,
          legalHoldPlacedBy: null,
          legalHoldPlacedAt: null,
        },
      }
    ).exec();

    await Evidence.updateMany(
      { caseId: caseDoc._id },
      {
        $set: {
          legalHold: false,
          legalHoldReason: null,
          legalHoldPlacedBy: null,
          legalHoldPlacedAt: null,
        },
      }
    ).exec();

    await auditService.log(
      SECURITY_EVENTS.LEGAL_HOLD_REMOVED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber },
      req,
      { severity: SEVERITY.HIGH }
    );

    return { _id: caseDoc._id, caseNumber: caseDoc.caseNumber, legalHold: false };
  }
}

module.exports = new CaseService();