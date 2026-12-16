/**
 * Super Officer (Higher-Command) Review Service
 *
 * CONDITIONAL higher-command oversight: a SUPER_OFFICER evaluates the package
 * ONLY after higher-command review was explicitly required by a documented
 * business rule — a SENIOR_OFFICER escalation after approval, case complexity,
 * case type, a policy-defined threshold, or a higher-command request. A
 * requester (SENIOR_OFFICER or SUPER_OFFICER, SUPER_REVIEW_REQUEST) flags the
 * case with `superOfficerReviewRequired: true` and a reason. The flag alone
 * never routes work — it opens/pends one super review round that the
 * SUPER_OFFICER then:
 *   - approves  -> round APPROVED; case.status = APPROVED. This is
 *     supervisory/command approval of the package only — it NEVER closes or
 *     archives the case, NEVER makes a legal or guilt finding, and is not a
 *     court decision (a clean handoff to the next stage is left for a future
 *     pipeline without implementing it),
 *   - sends back -> round SENT_BACK; case.status = UNDER_INVESTIGATION for
 *     correction (a fresh round re-opens on a later re-request),
 *   - rejects   -> round REJECTED; case.status = REJECTED (declined package).
 *
 * Super review is NEVER triggered automatically by sensitivity, document type,
 * or AI signals (see engine.js: requiresSuperReview is derived only from
 * caseDoc.superOfficerReviewRequired).
 *
 * The review surface is read / review oriented: this service never writes to
 * Document, Evidence, or ChainOfCustody records — document hashes, evidence
 * hashes, and the chain of custody are never modified here. Forensic findings
 * and AI advisory signals are surfaced as read-only information for the
 * decision-maker.
 *
 * Every round is append-only on the case and every decision is audited.
 * Separation of duties: the officer who requested the review can never decide
 * it (SUPER_ADMIN is exempt from that rule, matching senior/legal semantics).
 */
const Case = require('../models/Case');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const ForensicExaminationRequest = require('../models/ForensicExaminationRequest');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  SUPER_REVIEW_STATUSES,
  SUPER_REVIEW_STATUS_TRANSITIONS,
  CASE_STATUSES,
} = require('../utils/constants');
const {
  hasPermission,
  canViewCase,
  canModifyCase,
  isClosedOrArchived,
  buildCaseAccessQuery,
  isOnCase,
} = require('../utils/caseAccess');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function cleanString(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function idRef(value) {
  if (value == null) return null;
  return typeof value === 'object' && value._id ? String(value._id) : String(value);
}

class SuperReviewService {
  async _assertViewableAndPermitted(user, caseDoc, req, permission) {
    if (!hasPermission(user, permission)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: permission },
        req
      );
      throw httpError('You do not have permission to perform super officer review actions.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }
  }

  _assertReviewable(caseDoc, noun) {
    if (caseDoc.superOfficerReviewRequired !== true) {
      throw httpError('Higher-command (super officer) review has not been requested for this case.', 400);
    }
    const latestRound = this._latestRound(caseDoc);
    if (!latestRound || latestRound.status !== SUPER_REVIEW_STATUSES.PENDING) {
      throw httpError('There is no pending super officer review round for this case.', 400);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('A closed or archived case cannot be reviewed for higher-command approval.', 400);
    }
  }

  _assertNoSelfDecision(user, round) {
    // Separation of duties: never decide a super review you requested.
    if (user.role === ROLES.SUPER_ADMIN) return;
    const requesterId = round && round.requester ? idRef(round.requester) : null;
    if (requesterId && String(requesterId) === String(idRef(user.id))) {
      throw httpError('You cannot decide a super officer review you requested.', 403);
    }
  }

  _requireMeaningfulText(value, message) {
    const text = cleanString(value);
    if (text.length < 10) {
      throw httpError(message, 400);
    }
    return text;
  }

  _latestRound(caseDoc) {
    const rounds = (caseDoc.superReviews || []).slice().sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt));
    return rounds[0] || null;
  }

  _canDecide(user) {
    return (
      hasPermission(user, PERMISSIONS.SUPER_REVIEW_APPROVE) &&
      hasPermission(user, PERMISSIONS.SUPER_REVIEW_SEND_BACK) &&
      hasPermission(user, PERMISSIONS.SUPER_REVIEW_REJECT)
    );
  }

  _eligible(user, latestRound) {
    if (user.role === ROLES.SUPER_ADMIN) return true;
    const requesterId = latestRound && latestRound.requester ? idRef(latestRound.requester) : null;
    return !(requesterId && String(requesterId) === String(idRef(user.id)));
  }

  _latestRoundOf(rounds) {
    const list = (rounds || []).slice().sort((a, b) => new Date(b.submittedAt || b.requestedAt || 0) - new Date(a.submittedAt || a.requestedAt || 0));
    return list[0] || null;
  }

  /**
   * Read-only package summary used by the higher-command decision surface.
   * Never writes to any referenced model.
   */
  async _buildPackageSummary(caseDoc) {
    const caseId = caseDoc._id;
    const [documentCount, evidenceCount, forensicRequests] = await Promise.all([
      Document.countDocuments({ caseId }).catch(() => 0),
      Evidence.countDocuments({ caseId }).catch(() => 0),
      ForensicExaminationRequest.find({ caseId })
        .select('requestNumber status findings conclusion completedAt')
        .lean()
        .catch(() => []),
    ]);

    const completed = forensicRequests.filter(
      (f) => f && String(f.status).toUpperCase() === 'COMPLETED'
    );
    const aiAdvisory = await Document.countDocuments({
      caseId,
      'aiResults.verification.overallRisk': 'HIGH',
    }).catch(() => 0);
    const anomalyAdvisory = await Document.countDocuments({
      caseId,
      'aiResults.anomaly.indicators.0': { $exists: true },
    }).catch(() => 0);

    return {
      documentCount,
      evidenceCount,
      forensic: {
        totalRequests: forensicRequests.length,
        completedRequests: completed.length,
        items: forensicRequests,
      },
      // AI signals are advisory information only — they never auto-route or
      // approve a super review.
      aiAdvisory: {
        highRiskDocuments: aiAdvisory,
        documentsWithAnomalies: anomalyAdvisory,
      },
    };
  }

  async _serializeContext(caseDoc, user, packageSummary = null) {
    const latestRound = this._latestRound(caseDoc);
    const seniorRound = this._latestRoundOf(caseDoc.seniorReviews);
    const legalRound = this._latestRoundOf(caseDoc.legalReviews);
    return {
      _id: caseDoc._id,
      caseNumber: caseDoc.caseNumber,
      title: caseDoc.title,
      type: caseDoc.type,
      sensitivity: caseDoc.sensitivity,
      status: caseDoc.status,
      superOfficer: caseDoc.superOfficer || null,
      superOfficerReviewRequired: caseDoc.superOfficerReviewRequired === true,
      superOfficerReviewReason: caseDoc.superOfficerReviewReason || null,
      superOfficerReviewRequestedBy: caseDoc.superOfficerReviewRequestedBy || null,
      superReviews: (caseDoc.superReviews || [])
        .slice()
        .sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)),
      latestRound,
      investigationReport: caseDoc.investigationReport
        ? {
            version: caseDoc.investigationReport.version || 1,
            summary: caseDoc.investigationReport.summary || '',
            submittedBy: caseDoc.investigationReport.submittedBy || null,
            submittedAt: caseDoc.investigationReport.submittedAt || null,
          }
        : null,
      // Read-only integration: mandatory Senior review (Part 5) and conditional
      // Legal review (Part 6) outcomes are shown to the decision-maker.
      seniorReview: seniorRound
        ? { round: seniorRound.round, status: seniorRound.status, reviewer: seniorRound.reviewer || null, reviewedAt: seniorRound.reviewedAt || null, comment: seniorRound.comment || null }
        : null,
      legalReview: legalRound
        ? { round: legalRound.round, status: legalRound.status, reviewer: legalRound.reviewer || null, reviewedAt: legalRound.reviewedAt || null, comment: legalRound.comment || null, legalReviewRequired: caseDoc.legalReviewRequired === true }
        : null,
      packageSummary,
      canView: canViewCase(user, caseDoc),
      canRequest: hasPermission(user, PERMISSIONS.SUPER_REVIEW_REQUEST) && canModifyCase(user, caseDoc),
      canDecide: this._canDecide(user) && this._eligible(user, latestRound),
    };
  }

  /**
   * Higher-command review queue: every case flagged superOfficerReviewRequired
   * with a pending super round that the caller can access. Sorted oldest
   * request first (FIFO) so the workload is processed in escalation order.
   */
  async getSuperReviewQueue(user, req) {
    const query = buildCaseAccessQuery(user, { superOfficerReviewRequired: true });
    const cases = await Case.find(query)
      .populate('superOfficerReviewRequestedBy', 'name email role')
      .populate('superOfficer', 'name email role')
      .lean()
      .catch(() => {
        throw httpError('Failed to load super officer review queue.', 500);
      });

    const items = [];
    for (const caseDoc of cases) {
      if (isClosedOrArchived(caseDoc)) continue;
      const latestRound = (caseDoc.superReviews || []).slice().sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt))[0];
      const pending = !latestRound || latestRound.status === SUPER_REVIEW_STATUSES.PENDING;
      if (!pending) continue;
      const seniorRound = (caseDoc.seniorReviews || []).slice().sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0))[0];
      const legalRound = (caseDoc.legalReviews || []).slice().sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0))[0];
      items.push({
        _id: caseDoc._id,
        caseNumber: caseDoc.caseNumber,
        title: caseDoc.title,
        sensitivity: caseDoc.sensitivity,
        status: caseDoc.status,
        superOfficerReviewReason: caseDoc.superOfficerReviewReason || null,
        superOfficerReviewRequestedBy: caseDoc.superOfficerReviewRequestedBy || null,
        seniorOfficer: caseDoc.seniorOfficer || null,
        seniorReviewStatus: seniorRound ? seniorRound.status : null,
        legalReviewStatus: legalRound ? legalRound.status : null,
        legalReviewRequired: caseDoc.legalReviewRequired === true,
        requestedAt: latestRound ? latestRound.requestedAt : caseDoc.updatedAt || null,
        round: latestRound ? latestRound.round : 1,
        roundStatus: SUPER_REVIEW_STATUSES.PENDING,
        eligible: this._eligible(user, latestRound),
        isOnCase: isOnCase(user, caseDoc),
      });
    }

    items.sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));

    return {
      items,
      total: items.length,
      status: SUPER_REVIEW_STATUSES.PENDING,
    };
  }

  /**
   * Full higher-command review context for a single case (read-oriented: the
   * decision-maker sees the escalation, the investigation report, the senior /
   * legal review results, forensic findings, package counts, and AI advisory
   * signals. The open is audited each time the surface is viewed).
   */
  async getSuperReviewContext(caseId, user, req) {
    const query = Case.findById(caseId);
    if (!query) throw httpError('Case not found.', 404);
    const caseDoc = await query
      .populate('superOfficer', 'name email role')
      .populate('superOfficerReviewRequestedBy', 'name email role')
      .populate('investigationReport.submittedBy', 'name email role');
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.SUPER_REVIEW_VIEW)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: 'view' },
        req
      );
      throw httpError('You do not have permission to view super officer review data.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }

    await auditService.log(
      AUDIT_EVENTS.SUPER_REVIEW_OPENED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, status: caseDoc.status, superOfficerReviewRequired: caseDoc.superOfficerReviewRequired === true },
      req
    );

    const packageSummary = await this._buildPackageSummary(caseDoc);
    return this._serializeContext(caseDoc, user, packageSummary);
  }

  /**
   * Explicit, audited request for higher-command review. Sets
   * superOfficerReviewRequired with a required reason and opens round (or
   * re-pends if an earlier round was decided and no fresh round exists yet).
   * Never automatic — the flag must be set by an authorized officer.
   */
  async requestSuperReview(caseId, user, req, { reason } = {}) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.SUPER_REVIEW_REQUEST)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: PERMISSIONS.SUPER_REVIEW_REQUEST },
        req
      );
      throw httpError('You do not have permission to request super officer review.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Super officer review cannot be requested on a closed or archived case.', 400);
    }
    if (!canModifyCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case modify access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }
    const note = this._requireMeaningfulText(
      reason,
      'A meaningful reason (10-3000 characters) is required when requesting super officer review.'
    );

    if (caseDoc.superOfficerReviewRequired === true) {
      const latestRound = this._latestRound(caseDoc);
      if (latestRound && latestRound.status === SUPER_REVIEW_STATUSES.PENDING) {
        throw httpError('A super officer review is already pending for this case.', 400);
      }
    }

    caseDoc.superOfficerReviewRequired = true;
    caseDoc.superOfficerReviewReason = note;
    caseDoc.superOfficerReviewRequestedBy = user.id;
    caseDoc.superReviews = caseDoc.superReviews || [];
    const latest = caseDoc.superReviews[caseDoc.superReviews.length - 1];
    caseDoc.superReviews.push({
      round: latest ? latest.round + 1 : 1,
      status: SUPER_REVIEW_STATUSES.PENDING,
      requester: user.id,
      requestedAt: new Date(),
      requestReason: note,
      assignedTo: caseDoc.superOfficer || null,
    });
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SUPER_REVIEW_REQUESTED',
      message: `Higher-command (super officer) review requested (round ${caseDoc.superReviews[caseDoc.superReviews.length - 1].round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { reason: note },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SUPER_REVIEW_REQUESTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, reason: note, round: caseDoc.superReviews[caseDoc.superReviews.length - 1].round },
      req
    );

    return this.getSuperReviewContext(caseDoc._id, user, req);
  }

  async _loadPendingReviewCase(caseId, user, req, noun, permission) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    await this._assertViewableAndPermitted(user, caseDoc, req, permission);
    await this._assertReviewable(caseDoc, noun);
    const round = this._latestRound(caseDoc);
    this._assertNoSelfDecision(user, round);
    return { caseDoc, round };
  }

  _decide(caseDoc, round, decision, reviewerId, note) {
    round.status = decision;
    round.reviewer = reviewerId;
    round.reviewedAt = new Date();
    round.comment = note;
  }

  async approveSuperReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'approved', PERMISSIONS.SUPER_REVIEW_APPROVE);
    const note = comment ? cleanString(comment) : '';

    const nextTransitions = SUPER_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SUPER_REVIEW_STATUSES.APPROVED)) {
      throw httpError(`Super review round ${round.round} cannot be approved from its current state.`, 400);
    }
    if (note.length > 3000) throw httpError('Comment must be at most 3000 characters.', 400);

    const from = caseDoc.status;
    this._decide(caseDoc, round, SUPER_REVIEW_STATUSES.APPROVED, user.id, note || null);
    caseDoc.status = CASE_STATUSES.APPROVED;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SUPER_REVIEW_APPROVED',
      message: `Higher-command review approved by Super Officer (round ${round.round}). Supervisory/command approval only — not a legal or guilt determination, and does not close the case.`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.APPROVED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SUPER_REVIEW_APPROVED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.APPROVED, round: round.round },
      req
    );

    return this.getSuperReviewContext(caseDoc._id, user, req);
  }

  async sendBackSuperReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'sent back', PERMISSIONS.SUPER_REVIEW_SEND_BACK);
    const note = this._requireMeaningfulText(
      comment,
      'A meaningful comment (10-3000 characters) is required when sending a package back for correction.'
    );

    const nextTransitions = SUPER_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SUPER_REVIEW_STATUSES.SENT_BACK)) {
      throw httpError(`Super review round ${round.round} cannot be sent back from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, SUPER_REVIEW_STATUSES.SENT_BACK, user.id, note);
    caseDoc.status = CASE_STATUSES.UNDER_INVESTIGATION;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SUPER_REVIEW_SENT_BACK',
      message: `Package sent back for correction by Super Officer review (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SUPER_REVIEW_SENT_BACK,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round },
      req
    );

    return this.getSuperReviewContext(caseDoc._id, user, req);
  }

  async rejectSuperReview(caseId, user, req, reason) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'rejected', PERMISSIONS.SUPER_REVIEW_REJECT);
    const note = this._requireMeaningfulText(
      reason,
      'A meaningful reason (10-3000 characters) is required when rejecting a super officer review.'
    );

    const nextTransitions = SUPER_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SUPER_REVIEW_STATUSES.REJECTED)) {
      throw httpError(`Super review round ${round.round} cannot be rejected from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, SUPER_REVIEW_STATUSES.REJECTED, user.id, note);
    caseDoc.status = CASE_STATUSES.REJECTED;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SUPER_REVIEW_REJECTED',
      message: `Package rejected by Super Officer review (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.REJECTED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SUPER_REVIEW_REJECTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.REJECTED, round: round.round },
      req
    );

    return this.getSuperReviewContext(caseDoc._id, user, req);
  }
}

module.exports = new SuperReviewService();