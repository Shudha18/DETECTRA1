/**
 * Forensic Examination Request Service
 *
 * Conditional forensic review: an authorized investigator requests forensic
 * examination only when the investigation actually requires it. AI signals are
 * advisory and NEVER auto-create a request. Completion means "forensic
 * examination completed" — it never closes the case and never confers legal
 * meaning on the outcome.
 *
 * Authorization is enforced server-side for every operation:
 *  - INVESTIGATION_OFFICER / SENIOR_OFFICER / SUPER_OFFICER can create/assign
 *    requests on cases they may modify (canModifyCase).
 *  - FORENSIC_OFFICER can view requests on cases they are authorized to view,
 *    and can only WORK a request explicitly assigned to them.
 *  - Evidence/document references are case-scoped (cross-case refs rejected).
 *  - SUPER_ADMIN retains the existing administrative override.
 */
const ForensicExaminationRequest = require('../models/ForensicExaminationRequest');
const ForensicRequestCounter = require('../models/ForensicRequestCounter');
const Case = require('../models/Case');
const User = require('../models/User');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  FORENSIC_REQUEST_STATUSES,
  FORENSIC_REQUEST_STATUS_TRANSITIONS,
} = require('../utils/constants');
const {
  hasPermission,
  canViewCase,
  canModifyCase,
  idRef,
} = require('../utils/caseAccess');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v).trim()).filter(Boolean).slice(0, 200);
}

function dedupeIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .filter((v) => v != null && String(v).trim() !== '')
      .map((v) => String(v).trim())
  )];
}

/**
 * Verify every evidence / document reference selected for a forensic request
 * belongs to the same case. Cross-case references are rejected so a request on
 * case X can never cite material from case Y (mirrors the investigation-report
 * case-scoping rule).
 */
async function refsBelongToCase(caseId, evidenceIds, documentIds) {
  if (evidenceIds && evidenceIds.length) {
    const unique = new Set(evidenceIds.map((v) => String(v)));
    const found = await Evidence.find({ _id: { $in: [...unique] }, caseId }).select('_id').lean();
    if (found.length !== unique.size) {
      throw httpError('One or more evidence items do not belong to this case.', 400);
    }
  }
  if (documentIds && documentIds.length) {
    const unique = new Set(documentIds.map((v) => String(v)));
    const found = await Document.find({ _id: { $in: [...unique] }, caseId }).select('_id').lean();
    if (found.length !== unique.size) {
      throw httpError('One or more documents do not belong to this case.', 400);
    }
  }
}

async function logForensicDenied(user, requestId, caseId, req, detail) {
  try {
    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_UNAUTHORIZED_ATTEMPT,
      user ? user.id : null,
      'ForensicExaminationRequest',
      requestId || null,
      { reason: detail || 'unauthorized attempt', email: user && user.email, caseId: caseId || null },
      req
    );
  } catch (e) {
    // audit failures never block the request path
  }
}

class ForensicService {
  async generateRequestNumber() {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const counter = await ForensicRequestCounter.findOneAndUpdate(
        { year },
        { $inc: { seq: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      const candidate = `FOR-${year}-${String(counter.seq).padStart(6, '0')}`;
      const exists = await ForensicExaminationRequest.findOne({ requestNumber: candidate }).select('_id');
      if (!exists) return candidate;
    }
    throw httpError('Could not generate a unique forensic request number. Please retry.', 500);
  }

  async _resolveRequest(requestId) {
    const request = await ForensicExaminationRequest.findById(requestId)
      .populate('requestedBy', 'name email role')
      .populate('assignedTo', 'name email role department')
      .populate('assignedBy', 'name email role')
      .populate('completedBy', 'name email role')
      .populate('requestedEvidence', 'title evidenceNumber evidenceType sensitivity status')
      .populate('requestedDocuments', 'title documentNumber documentType sensitivity status')
      .populate('artifacts', 'title documentNumber documentType status');
    if (!request) throw httpError('Forensic examination request not found.', 404);
    return request;
  }

  async _loadCaseById(caseId, user, req, action) {
    const caseDoc = await Case.findById(caseId)
      .select('caseNumber title sensitivity status createdBy assignedOfficers investigators assignedTeam seniorOfficer superOfficer deleted');
    if (!caseDoc) throw httpError('Case not found.', 404);
    return caseDoc;
  }

  async _assertCaseView(user, caseDoc, req, action, request) {
    if (!canViewCase(user, caseDoc)) {
      await logForensicDenied(user, request, caseDoc._id, req, `${action} denied`);
      throw httpError('You do not have access to the case for this forensic request.', 403);
    }
  }

  async _assertAssignee(request, user, req, action) {
    if (user.role === ROLES.SUPER_ADMIN) return;
    if (user.role !== ROLES.FORENSIC_OFFICER || idRef(request.assignedTo) !== String(user.id)) {
      await logForensicDenied(user, request._id, request.caseId, req, `${action} denied: not the assigned forensic officer`);
      throw httpError('Only the forensic officer assigned to this request can perform that action.', 403);
    }
  }

  _serialize(request) {
    return {
      _id: request._id,
      forensicRequestId: request.forensicRequestId,
      requestNumber: request.requestNumber,
      caseId: request.caseId ? (request.caseId._id || request.caseId) : null,
      caseNumber: request.caseId && request.caseId.caseNumber,
      requestedBy: request.requestedBy,
      requestedAt: request.requestedAt,
      assignedTo: request.assignedTo,
      assignedAt: request.assignedAt,
      assignedBy: request.assignedBy,
      requestedEvidence: request.requestedEvidence || [],
      requestedDocuments: request.requestedDocuments || [],
      reason: request.reason,
      examinationScope: request.examinationScope,
      status: request.status,
      findings: request.findings || [],
      limitations: request.limitations || [],
      conclusion: request.conclusion,
      artifacts: request.artifacts || [],
      completedAt: request.completedAt,
      completedBy: request.completedBy,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
    };
  }

  _serializeListItem(request) {
    return {
      _id: request._id,
      requestNumber: request.requestNumber,
      caseId: request.caseId ? (request.caseId._id || request.caseId) : null,
      caseNumber: request.caseNumber,
      status: request.status,
      reason: request.reason,
      examinationScope: request.examinationScope,
      requestedBy: request.requestedBy,
      assignedTo: request.assignedTo,
      evidenceCount: Array.isArray(request.requestedEvidence) ? request.requestedEvidence.length : (request.requestedEvidenceIds || 0),
      documentCount: Array.isArray(request.requestedDocuments) ? request.requestedDocuments.length : (request.requestedDocumentIds || 0),
      findingCount: Array.isArray(request.findings) ? request.findings.length : 0,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      completedAt: request.completedAt,
    };
  }

  async listForensicRequests(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_VIEW)) {
      throw httpError('Insufficient permissions to view forensic requests.', 403);
    }

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const { buildCaseAccessQuery } = require('../utils/caseAccess');
    const allowedCases = await Case.find(buildCaseAccessQuery(user)).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id).filter(Boolean);

    const query = { isActive: true, caseId: { $in: allowedCaseIds } };

    if (filters.caseId) {
      query.caseId = { $in: allowedCaseIds.filter((id) => String(id) === String(filters.caseId)) };
      if (query.caseId.$in.length === 0) query.caseId = { $in: [] };
    }
    if (filters.status) query.status = filters.status;
    if (filters.requestedBy) query.requestedBy = filters.requestedBy;
    if (filters.assignedTo) query.assignedTo = filters.assignedTo;

    const [requests, total] = await Promise.all([
      ForensicExaminationRequest.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('caseId', 'caseNumber title sensitivity status')
        .populate('requestedBy', 'name email role')
        .populate('assignedTo', 'name email role')
        .lean(),
      ForensicExaminationRequest.countDocuments(query),
    ]);

    return {
      requests: requests.map((r) => this._serializeListItem(r)),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async createForensicRequest(caseId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_CREATE)) {
      throw httpError('Insufficient permissions to request forensic review.', 403);
    }

    const caseDoc = await this._loadCaseById(caseId, user, req, 'request creation');
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canModifyCase(user, caseDoc) || !canViewCase(user, caseDoc)) {
      await logForensicDenied(user, null, caseId, req, 'request creation denied');
      throw httpError('You are not authorized to request forensic review on this case.', 403);
    }

    const reason = cleanString(data.reason);
    if (!reason) {
      throw httpError('A reason for the forensic examination request is required.', 400);
    }

    const requestedEvidence = dedupeIds(data.requestedEvidence);
    const requestedDocuments = dedupeIds(data.requestedDocuments);
    if (requestedEvidence.length || requestedDocuments.length) {
      await refsBelongToCase(caseDoc._id, requestedEvidence, requestedDocuments);
    }

    const requestNumber = await this.generateRequestNumber();

    const request = await ForensicExaminationRequest.create({
      requestNumber,
      caseId: caseDoc._id,
      requestedBy: user.id,
      requestedAt: new Date(),
      requestedEvidence,
      requestedDocuments,
      reason,
      examinationScope: cleanString(data.examinationScope) || null,
      status: FORENSIC_REQUEST_STATUSES.REQUESTED,
      createdBy: user.id,
      lastUpdatedBy: user.id,
    });

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_CREATED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
        reason,
      },
      req
    );

    return this._serialize(request);
  }

  async getForensicRequest(requestId, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_VIEW)) {
      throw httpError('Insufficient permissions to view forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'view');
    await this._assertCaseView(user, caseDoc, req, 'view', request._id);
    return this._serialize(request);
  }

  async assignForensicRequest(requestId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_ASSIGN)) {
      throw httpError('Insufficient permissions to assign forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'assign');
    await this._assertCaseView(user, caseDoc, req, 'assign', request._id);

    if ([FORENSIC_REQUEST_STATUSES.COMPLETED].includes(request.status)) {
      throw httpError('A completed forensic request cannot be reassigned.', 400);
    }
    if (![FORENSIC_REQUEST_STATUSES.REQUESTED, FORENSIC_REQUEST_STATUSES.ASSIGNED].includes(request.status)) {
      throw httpError(`Forensic request with status ${request.status} cannot be assigned.`, 400);
    }

    const assigneeId = idRef(data.assignedTo);
    if (!assigneeId) throw httpError('An assignedTo user is required.', 400);

    const assignee = await User.findById(assigneeId).select('_id name email role isActive').lean();
    if (!assignee || assignee.isActive === false) {
      throw httpError('The selected forensic officer could not be found or is inactive.', 400);
    }
    if (![ROLES.FORENSIC_OFFICER, ROLES.SUPER_ADMIN].includes(assignee.role)) {
      throw httpError('Forensic requests can only be assigned to a FORENSIC_OFFICER.', 400);
    }
    if (!canViewCase({ id: String(assignee._id), email: assignee.email, role: assignee.role, permissions: [] }, caseDoc)) {
      throw httpError('The selected forensic officer is not authorized to access this case.', 400);
    }
    if (String(assignee._id) === String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('You cannot assign a forensic request to yourself.', 400);
    }

    request.assignedTo = assignee._id;
    request.assignedAt = new Date();
    request.assignedBy = user.id;
    request.lastUpdatedBy = user.id;
    request.status = FORENSIC_REQUEST_STATUSES.ASSIGNED;
    await request.save();

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_ASSIGNED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
        assignedTo: String(assignee._id),
      },
      req
    );

    return this._serialize(request);
  }

  async acceptForensicRequest(requestId, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_WORK)) {
      throw httpError('Insufficient permissions to work forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'accept');
    await this._assertCaseView(user, caseDoc, req, 'accept', request._id);

    if (request.status !== FORENSIC_REQUEST_STATUSES.REQUESTED) {
      throw httpError(`Forensic request with status ${request.status} cannot be accepted.`, 400);
    }
    if (request.assignedTo && idRef(request.assignedTo) !== String(user.id)) {
      throw httpError('This forensic request is already assigned to another officer.', 403);
    }

    request.assignedTo = user.id;
    request.assignedAt = new Date();
    request.assignedBy = user.id;
    request.lastUpdatedBy = user.id;
    request.status = FORENSIC_REQUEST_STATUSES.ASSIGNED;
    await request.save();

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_ACCEPTED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
      },
      req
    );

    return this._serialize(request);
  }

  async startForensicExamination(requestId, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_WORK)) {
      throw httpError('Insufficient permissions to work forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'start examination');
    await this._assertCaseView(user, caseDoc, req, 'start examination', request._id);
    await this._assertAssignee(request, user, req, 'start examination');

    const allowed = FORENSIC_REQUEST_STATUS_TRANSITIONS[request.status] || [];
    if (!allowed.includes(FORENSIC_REQUEST_STATUSES.IN_EXAMINATION)) {
      throw httpError(`Forensic request with status ${request.status} cannot start examination.`, 400);
    }

    request.status = FORENSIC_REQUEST_STATUSES.IN_EXAMINATION;
    request.lastUpdatedBy = user.id;
    await request.save();

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_EXAMINATION_STARTED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
      },
      req
    );

    return this._serialize(request);
  }

  async recordForensicFindings(requestId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_WORK)) {
      throw httpError('Insufficient permissions to work forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'record findings');
    await this._assertCaseView(user, caseDoc, req, 'record findings', request._id);
    await this._assertAssignee(request, user, req, 'record findings');

    if (![FORENSIC_REQUEST_STATUSES.IN_EXAMINATION, FORENSIC_REQUEST_STATUSES.FINDINGS_RECORDED].includes(request.status)) {
      throw httpError(`Forensic request with status ${request.status} cannot record findings.`, 400);
    }

    let findings = request.findings || [];
    if (data.findings !== undefined) {
      const incoming = Array.isArray(data.findings) ? data.findings.slice(0, 200) : [];
      const evidenceIds = dedupeIds(incoming.map((f) => f && f.evidenceId));
      const documentIds = dedupeIds(incoming.map((f) => f && f.documentId));
      await refsBelongToCase(caseDoc._id, evidenceIds, documentIds);

      findings = incoming.filter((f) => f && cleanString(f.description)).map((f) => ({
        description: cleanString(f.description),
        evidenceId: f.evidenceId ? String(f.evidenceId) : null,
        documentId: f.documentId ? String(f.documentId) : null,
        toolOrMethod: cleanString(f.toolOrMethod) || null,
        recordedBy: user.id,
        recordedAt: new Date(),
      }));
    }

    const limitations = data.limitations !== undefined
      ? cleanStringArray(data.limitations)
      : (request.limitations || []);

    let artifacts = request.artifacts || [];
    if (data.artifacts !== undefined) {
      artifacts = dedupeIds(data.artifacts);
      if (artifacts.length) {
        await refsBelongToCase(caseDoc._id, [], artifacts);
      }
    }

    request.findings = findings;
    request.limitations = limitations;
    request.artifacts = artifacts;
    if (data.conclusion !== undefined) request.conclusion = cleanString(data.conclusion) || null;
    request.lastUpdatedBy = user.id;
    request.status = FORENSIC_REQUEST_STATUSES.FINDINGS_RECORDED;
    await request.save();

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_FINDINGS_UPDATED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
        findingCount: findings.length,
      },
      req
    );

    return this._serialize(request);
  }

  async completeForensicReview(requestId, user, req) {
    if (!hasPermission(user, PERMISSIONS.FORENSIC_REQUEST_WORK)) {
      throw httpError('Insufficient permissions to work forensic requests.', 403);
    }
    const request = await this._resolveRequest(requestId);
    const caseDoc = await this._loadCaseById(request.caseId, user, req, 'complete');
    await this._assertCaseView(user, caseDoc, req, 'complete', request._id);
    await this._assertAssignee(request, user, req, 'complete');

    const allowed = FORENSIC_REQUEST_STATUS_TRANSITIONS[request.status] || [];
    if (!allowed.includes(FORENSIC_REQUEST_STATUSES.COMPLETED)) {
      throw httpError(`Forensic request with status ${request.status} cannot be completed.`, 400);
    }
    if (!(request.findings && request.findings.length) && !cleanString(request.conclusion)) {
      throw httpError('Forensic findings must be recorded before the review can be completed.', 400);
    }

    request.status = FORENSIC_REQUEST_STATUSES.COMPLETED;
    request.completedAt = new Date();
    request.completedBy = user.id;
    request.lastUpdatedBy = user.id;
    await request.save();

    await auditService.log(
      AUDIT_EVENTS.FORENSIC_REQUEST_COMPLETED,
      user.id,
      'ForensicExaminationRequest',
      request._id,
      {
        requestNumber: request.requestNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
      },
      req
    );

    return this._serialize(request);
  }
}

module.exports = new ForensicService();