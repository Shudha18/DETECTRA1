/**
 * Senior Review Service
 *
 * Supervisory approval of submitted investigation reports. When an investigator
 * submits an investigation report the case enters PENDING_REVIEW and a review
 * round is opened (case.service.submitInvestigation). A Senior / Super Officer
 * may then:
 *   - approve  -> case.status = APPROVED (supervisory approval of the package
 *     only — never closes, archives, or makes a legal/guilt determination),
 *   - send back -> case.status = UNDER_INVESTIGATION for correction,
 *   - reject   -> case.status = REJECTED (submission declined; reopenable).
 *
 * Every round is append-only on the case and every decision is audited.
 * Separation of duties: a reviewer can never review a submission they authored
 * or a case they created (SUPER_ADMIN is exempt from that self-review rule,
 * matching workflow.service semantics).
 */
const Case = require('../models/Case');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  SENIOR_REVIEW_STATUSES,
  SENIOR_REVIEW_STATUS_TRANSITIONS,
  CASE_STATUSES,
} = require('../utils/constants');
const {
  hasPermission,
  canViewCase,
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

class SeniorReviewService {
  /**
   * Supervisory approval of a submission (case -> APPROVED). Never closes or
   * archives the case.
   */
  async _assertAuthorizedAndViewable(user, caseDoc, req, permission) {
    if (!hasPermission(user, permission)) {
      await auditService.log(
        AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: permission },
        req
      );
      throw httpError('You do not have permission to perform senior review actions.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }
  }

  _assertPendingStatus(caseDoc, noun) {
    if (caseDoc.status !== CASE_STATUSES.PENDING_REVIEW) {
      throw httpError(`Case with status ${caseDoc.status} cannot be ${noun}. Only PENDING_REVIEW cases are reviewable.`, 400);
    }
  }

  _assertNoSelfReview(user, caseDoc, round) {
    // Separation of duties: never review your own submission or your own case.
    // SUPER_ADMIN is exempt (they are the system's highest oversight authority).
    if (user.role === ROLES.SUPER_ADMIN) return;
    const reviewerId = idRef(user.id);
    const submittedBy = round && round.submittedBy ? idRef(round.submittedBy) : null;
    const createdBy = caseDoc.createdBy ? idRef(caseDoc.createdBy) : null;
    if (submittedBy && String(submittedBy) === String(reviewerId)) {
      throw httpError('You cannot review an investigation you submitted.', 403);
    }
    if (createdBy && String(createdBy) === String(reviewerId)) {
      throw httpError('You cannot review an investigation you created.', 403);
    }
  }

  _requireMeaningfulText(value, message) {
    const text = cleanString(value);
    if (text.length < 10) {
      throw httpError(message, 400);
    }
    return text;
  }

  /**
   * Lazy-created pending round. Covers cases that reached PENDING_REVIEW through
   * the direct updateCase path (which never opened a round). The first review
   * decision then opens and decides round #1; a later re-submission opens #2, etc.
   */
  _ensurePendingRound(caseDoc) {
    caseDoc.seniorReviews = caseDoc.seniorReviews || [];
    let pending = caseDoc.seniorReviews.find(
      (r) => r.status === SENIOR_REVIEW_STATUSES.PENDING
    );
    if (!pending) {
      const latest = caseDoc.seniorReviews[caseDoc.seniorReviews.length - 1];
      pending = {
        round: latest ? latest.round + 1 : 1,
        status: SENIOR_REVIEW_STATUSES.PENDING,
        assignedTo: caseDoc.seniorOfficer || null,
        reportVersion:
          caseDoc.investigationReport && caseDoc.investigationReport.version
            ? caseDoc.investigationReport.version
            : 1,
        submittedBy:
          (caseDoc.investigationReport && caseDoc.investigationReport.submittedBy) ||
          caseDoc.createdBy ||
          null,
        submittedAt: new Date(),
      };
      caseDoc.seniorReviews.push(pending);
    }
    return pending;
  }

  _canDecide(user) {
    return (
      hasPermission(user, PERMISSIONS.SENIOR_REVIEW_APPROVE) &&
      hasPermission(user, PERMISSIONS.SENIOR_REVIEW_SEND_BACK) &&
      hasPermission(user, PERMISSIONS.SENIOR_REVIEW_REJECT)
    );
  }

  _eligible(user, caseDoc, report) {
    if (user.role === ROLES.SUPER_ADMIN) return true;
    const reviewerId = idRef(user.id);
    const submittedBy = report && report.submittedBy ? idRef(report.submittedBy) : null;
    const createdBy = caseDoc.createdBy ? idRef(caseDoc.createdBy) : null;
    return !(
      (submittedBy && String(submittedBy) === String(reviewerId)) ||
      (createdBy && String(createdBy) === String(reviewerId))
    );
  }

  _latestRound(caseDoc) {
    const rounds = (caseDoc.seniorReviews || []).slice().sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    return rounds[0] || null;
  }

  _serializeContext(caseDoc, user) {
    const report = caseDoc.investigationReport || null;
    const latestRound = this._latestRound(caseDoc);
    return {
      _id: caseDoc._id,
      caseNumber: caseDoc.caseNumber,
      title: caseDoc.title,
      type: caseDoc.type,
      sensitivity: caseDoc.sensitivity,
      status: caseDoc.status,
      seniorOfficer: caseDoc.seniorOfficer || null,
      investigationReport: report
        ? {
            version: report.version || 1,
            summary: report.summary || '',
            submittedBy: report.submittedBy || null,
            submittedAt: report.submittedAt || null,
          }
        : null,
      seniorReviews: (caseDoc.seniorReviews || [])
        .slice()
        .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)),
      latestRound,
      canDecide: this._canDecide(user) && this._eligible(user, caseDoc, report),
      canView: canViewCase(user, caseDoc),
    };
  }

  /**
   * Review queue: every PENDING_REVIEW case the caller can access. Sorted oldest
   * submission first so oversight follows FIFO. A case is eligible when it was
   * not self-authored (SoD); items include the live pending round state.
   */
  async getSeniorReviewQueue(user, req) {
    const query = buildCaseAccessQuery(user, { status: CASE_STATUSES.PENDING_REVIEW });
    const cases = await Case.find(query)
      .populate('seniorOfficer', 'name email role')
      .populate('investigationReport.submittedBy', 'name email role')
      .sort({ 'investigationReport.submittedAt': 1, createdAt: 1 })
      .lean()
      .catch(() => {
        throw httpError('Failed to load senior review queue.', 500);
      });

    const items = [];
    for (const caseDoc of cases) {
      const report = caseDoc.investigationReport || {};
      const latestRound = (caseDoc.seniorReviews || []).slice().sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))[0];
      items.push({
        _id: caseDoc._id,
        caseNumber: caseDoc.caseNumber,
        title: caseDoc.title,
        sensitivity: caseDoc.sensitivity,
        status: caseDoc.status,
        seniorOfficer: caseDoc.seniorOfficer || null,
        reportVersion: report.version || 1,
        submittedBy: report.submittedBy || null,
        submittedAt: report.submittedAt || caseDoc.updatedAt || null,
        roundStatus: latestRound ? latestRound.status : SENIOR_REVIEW_STATUSES.PENDING,
        round: latestRound ? latestRound.round : 1,
        eligible: this._eligible(user, caseDoc, report),
        isOnCase: isOnCase(user, caseDoc),
      });
    }

    return {
      items,
      total: items.length,
      status: CASE_STATUSES.PENDING_REVIEW,
    };
  }

  /**
   * Full review context for a single case (Idempotent read — opens an audit
   * record the first time a decision-maker views the review surface).
   */
  async getSeniorReviewContext(caseId, user, req) {
    const query = Case.findById(caseId);
    if (!query) throw httpError('Case not found.', 404);
    const caseDoc = await query
      .populate('seniorOfficer', 'name email role')
      .populate('investigationReport.submittedBy', 'name email role');
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.SENIOR_REVIEW_VIEW)) {
      await auditService.log(
        AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: 'view' },
        req
      );
      throw httpError('You do not have permission to view senior review data.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }

    await auditService.log(
      AUDIT_EVENTS.SENIOR_REVIEW_OPENED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, status: caseDoc.status },
      req
    );

    return this._serializeContext(caseDoc, user);
  }

  async _loadPendingReviewCase(caseId, user, req, noun, permission) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    await this._assertAuthorizedAndViewable(user, caseDoc, req, permission);
    this._assertPendingStatus(caseDoc, noun);
    const round = this._ensurePendingRound(caseDoc);
    this._assertNoSelfReview(user, caseDoc, round);
    return { caseDoc, round };
  }

  _decide(caseDoc, round, decision, reviewerId, note, submittedBy, submittedAt) {
    round.status = decision;
    round.reviewer = reviewerId;
    round.reviewedAt = new Date();
    round.comment = note;
    round.submittedBy = round.submittedBy || submittedBy || null;
    round.submittedAt = round.submittedAt || submittedAt || new Date();
  }

  async approveSeniorReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'approved', PERMISSIONS.SENIOR_REVIEW_APPROVE);
    const note = comment ? cleanString(comment) : '';

    const nextTransitions = SENIOR_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SENIOR_REVIEW_STATUSES.APPROVED)) {
      throw httpError(`Review round ${round.round} cannot be approved from its current state.`, 400);
    }
    if (note.length > 3000) throw httpError('Comment must be at most 3000 characters.', 400);

    const from = caseDoc.status;
    this._decide(caseDoc, round, SENIOR_REVIEW_STATUSES.APPROVED, user.id, note || null, round.submittedBy, round.submittedAt);
    caseDoc.status = CASE_STATUSES.APPROVED;
    caseDoc.approvedAt = new Date();
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SENIOR_REVIEW_APPROVED',
      message: `Investigation approved by Senior Officer review (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.APPROVED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SENIOR_REVIEW_APPROVED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.APPROVED, round: round.round, reportVersion: round.reportVersion },
      req
    );

    return this.getSeniorReviewContext(caseDoc._id, user, req);
  }

  async sendBackSeniorReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'sent back', PERMISSIONS.SENIOR_REVIEW_SEND_BACK);
    const note = this._requireMeaningfulText(
      comment,
      'A meaningful comment (10-3000 characters) is required when sending an investigation back for correction.'
    );

    const nextTransitions = SENIOR_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SENIOR_REVIEW_STATUSES.SENT_BACK)) {
      throw httpError(`Review round ${round.round} cannot be sent back from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, SENIOR_REVIEW_STATUSES.SENT_BACK, user.id, note, round.submittedBy, round.submittedAt);
    caseDoc.status = CASE_STATUSES.UNDER_INVESTIGATION;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SENIOR_REVIEW_SENT_BACK',
      message: `Investigation sent back for correction (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SENIOR_REVIEW_SENT_BACK,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round, reportVersion: round.reportVersion },
      req
    );

    return this.getSeniorReviewContext(caseDoc._id, user, req);
  }

  async rejectSeniorReview(caseId, user, req, reason) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'rejected', PERMISSIONS.SENIOR_REVIEW_REJECT);
    const note = this._requireMeaningfulText(
      reason,
      'A meaningful reason (10-3000 characters) is required when rejecting a review.'
    );

    const nextTransitions = SENIOR_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(SENIOR_REVIEW_STATUSES.REJECTED)) {
      throw httpError(`Review round ${round.round} cannot be rejected from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, SENIOR_REVIEW_STATUSES.REJECTED, user.id, note, round.submittedBy, round.submittedAt);
    caseDoc.status = CASE_STATUSES.REJECTED;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'SENIOR_REVIEW_REJECTED',
      message: `Investigation submission rejected by Senior Officer review (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.REJECTED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.SENIOR_REVIEW_REJECTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.REJECTED, round: round.round, reportVersion: round.reportVersion },
      req
    );

    return this.getSeniorReviewContext(caseDoc._id, user, req);
  }
}

module.exports = new SeniorReviewService();