/**
 * Legal Review Service
 *
 * CONDITIONAL legal review: a legal officer evaluates a package ONLY after an
 * explicit, audited human request. An INVESTIGATION_OFFICER, SENIOR_OFFICER, or
 * SUPER_OFFICER (LEGAL_REVIEW_REQUEST) flags the case with
 * `legalReviewRequired: true` and a reason. The flag alone never routes work —
 * it opens/pends one legal round that the legal officer then:
 *   - approves  -> round APPROVED; case.status = APPROVED (an evaluation of the
 *     package only — never closes, archives, or makes a guilt finding),
 *   - sends back -> round SENT_BACK; case.status = UNDER_INVESTIGATION for
 *     correction (a fresh round re-opens on the next submission),
 *   - rejects   -> round REJECTED; case.status = REJECTED (declined package).
 *
 * Legal review is NEVER triggered automatically by sensitivity, document type,
 * or AI doc-type signals (see engine.js: requiresLegalReview is derived only
 * from caseDoc.legalReviewRequired).
 *
 * Every round is append-only on the case and every decision is audited.
 * Separation of duties: the officer who requested the review can never decide
 * it (SUPER_ADMIN is exempt from that rule, matching senior review semantics).
 */
const Case = require('../models/Case');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  LEGAL_REVIEW_STATUSES,
  LEGAL_REVIEW_STATUS_TRANSITIONS,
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

class LegalReviewService {
  async _assertViewableAndPermitted(user, caseDoc, req, permission) {
    if (!hasPermission(user, permission)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: permission },
        req
      );
      throw httpError('You do not have permission to perform legal review actions.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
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
    if (caseDoc.legalReviewRequired !== true) {
      throw httpError('Legal review has not been requested for this case.', 400);
    }
    const latestRound = this._latestRound(caseDoc);
    if (!latestRound || latestRound.status !== LEGAL_REVIEW_STATUSES.PENDING) {
      throw httpError('There is no pending legal review round for this case.', 400);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('A closed or archived case cannot be reviewed for legal approval.', 400);
    }
  }

  _assertNoSelfDecision(user, round) {
    // Separation of duties: never decide a legal review you requested.
    if (user.role === ROLES.SUPER_ADMIN) return;
    const requesterId = round && round.requester ? idRef(round.requester) : null;
    if (requesterId && String(requesterId) === String(idRef(user.id))) {
      throw httpError('You cannot decide a legal review you requested.', 403);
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
    const rounds = (caseDoc.legalReviews || []).slice().sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt));
    return rounds[0] || null;
  }

  _canDecide(user) {
    return (
      hasPermission(user, PERMISSIONS.LEGAL_REVIEW_APPROVE) &&
      hasPermission(user, PERMISSIONS.LEGAL_REVIEW_SEND_BACK) &&
      hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REJECT)
    );
  }

  _eligible(user, latestRound) {
    if (user.role === ROLES.SUPER_ADMIN) return true;
    const requesterId = latestRound && latestRound.requester ? idRef(latestRound.requester) : null;
    return !(requesterId && String(requesterId) === String(idRef(user.id)));
  }

  _serializeContext(caseDoc, user) {
    const latestRound = this._latestRound(caseDoc);
    return {
      _id: caseDoc._id,
      caseNumber: caseDoc.caseNumber,
      title: caseDoc.title,
      type: caseDoc.type,
      sensitivity: caseDoc.sensitivity,
      status: caseDoc.status,
      legalReviewRequired: caseDoc.legalReviewRequired === true,
      legalReviewReason: caseDoc.legalReviewReason || null,
      legalReviewRequestedBy: caseDoc.legalReviewRequestedBy || null,
      legalReviews: (caseDoc.legalReviews || [])
        .slice()
        .sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt)),
      latestRound,
      canView: canViewCase(user, caseDoc),
      canRequest: hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REQUEST) && canModifyCase(user, caseDoc),
      canDecide: this._canDecide(user) && this._eligible(user, latestRound),
    };
  }

  /**
   * Legal review queue: every case flagged legalReviewRequired with a pending
   * legal round that the caller can access. Sorted oldest request first (FIFO)
   * so the workload is processed in request order.
   */
  async getLegalReviewQueue(user, req) {
    const query = buildCaseAccessQuery(user, { legalReviewRequired: true });
    const cases = await Case.find(query)
      .populate('legalReviewRequestedBy', 'name email role')
      .lean()
      .catch(() => {
        throw httpError('Failed to load legal review queue.', 500);
      });

    const items = [];
    for (const caseDoc of cases) {
      if (isClosedOrArchived(caseDoc)) continue;
      const latestRound = (caseDoc.legalReviews || []).slice().sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt))[0];
      const pending = !latestRound || latestRound.status === LEGAL_REVIEW_STATUSES.PENDING;
      if (!pending) continue;
      items.push({
        _id: caseDoc._id,
        caseNumber: caseDoc.caseNumber,
        title: caseDoc.title,
        sensitivity: caseDoc.sensitivity,
        status: caseDoc.status,
        legalReviewReason: caseDoc.legalReviewReason || null,
        legalReviewRequestedBy: caseDoc.legalReviewRequestedBy || null,
        requestedAt: latestRound ? latestRound.requestedAt : caseDoc.updatedAt || null,
        round: latestRound ? latestRound.round : 1,
        roundStatus: LEGAL_REVIEW_STATUSES.PENDING,
        eligible: this._eligible(user, latestRound),
        isOnCase: isOnCase(user, caseDoc),
      });
    }

    items.sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));

    return {
      items,
      total: items.length,
      status: LEGAL_REVIEW_STATUSES.PENDING,
    };
  }

  /**
   * Full legal review context for a single case (idempotent read — opened for
   * any viewer each time; the decision itself is separately audited).
   */
  async getLegalReviewContext(caseId, user, req) {
    const query = Case.findById(caseId);
    if (!query) throw httpError('Case not found.', 404);
    const caseDoc = await query
      .populate('legalReviewRequestedBy', 'name email role');
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.LEGAL_REVIEW_VIEW)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: 'view' },
        req
      );
      throw httpError('You do not have permission to view legal review data.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }

    await auditService.log(
      AUDIT_EVENTS.LEGAL_REVIEW_OPENED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, status: caseDoc.status, legalReviewRequired: caseDoc.legalReviewRequired === true },
      req
    );

    return this._serializeContext(caseDoc, user);
  }

  /**
   * Explicit, audited request for legal review. Sets legalReviewRequired with a
   * required reason and opens round (or re-pends if an earlier round was
   * decided and no fresh round exists yet). Never automatic.
   */
  async requestLegalReview(caseId, user, req, { reason } = {}) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REQUEST)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: PERMISSIONS.LEGAL_REVIEW_REQUEST },
        req
      );
      throw httpError('You do not have permission to request legal review.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Legal review cannot be requested on a closed or archived case.', 400);
    }
    if (!canModifyCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case modify access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Legal review cannot be requested on a closed or archived case.', 400);
    }
    const note = this._requireMeaningfulText(
      reason,
      'A meaningful reason (10-3000 characters) is required when requesting legal review.'
    );

    if (caseDoc.legalReviewRequired === true) {
      const latestRound = this._latestRound(caseDoc);
      if (latestRound && latestRound.status === LEGAL_REVIEW_STATUSES.PENDING) {
        throw httpError('A legal review is already pending for this case.', 400);
      }
    }

    caseDoc.legalReviewRequired = true;
    caseDoc.legalReviewReason = note;
    caseDoc.legalReviewRequestedBy = user.id;
    caseDoc.legalReviews = caseDoc.legalReviews || [];
    const latest = caseDoc.legalReviews[caseDoc.legalReviews.length - 1];
    caseDoc.legalReviews.push({
      round: latest ? latest.round + 1 : 1,
      status: LEGAL_REVIEW_STATUSES.PENDING,
      requester: user.id,
      requestedAt: new Date(),
      requestReason: note,
    });
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'LEGAL_REVIEW_REQUESTED',
      message: `Legal review requested (round ${caseDoc.legalReviews[caseDoc.legalReviews.length - 1].round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { reason: note },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.LEGAL_REVIEW_REQUESTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, reason: note, round: caseDoc.legalReviews[caseDoc.legalReviews.length - 1].round },
      req
    );

    return this.getLegalReviewContext(caseDoc._id, user, req);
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

  async approveLegalReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'approved', PERMISSIONS.LEGAL_REVIEW_APPROVE);
    const note = comment ? cleanString(comment) : '';

    const nextTransitions = LEGAL_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(LEGAL_REVIEW_STATUSES.APPROVED)) {
      throw httpError(`Legal review round ${round.round} cannot be approved from its current state.`, 400);
    }
    if (note.length > 3000) throw httpError('Comment must be at most 3000 characters.', 400);

    const from = caseDoc.status;
    this._decide(caseDoc, round, LEGAL_REVIEW_STATUSES.APPROVED, user.id, note || null);
    caseDoc.status = CASE_STATUSES.APPROVED;
    caseDoc.approvedAt = new Date();
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'LEGAL_REVIEW_APPROVED',
      message: `Legal review approved by Legal Officer (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.APPROVED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.LEGAL_REVIEW_APPROVED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.APPROVED, round: round.round },
      req
    );

    return this.getLegalReviewContext(caseDoc._id, user, req);
  }

  async sendBackLegalReview(caseId, user, req, comment) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'sent back', PERMISSIONS.LEGAL_REVIEW_SEND_BACK);
    const note = this._requireMeaningfulText(
      comment,
      'A meaningful comment (10-3000 characters) is required when sending a package back for correction.'
    );

    const nextTransitions = LEGAL_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(LEGAL_REVIEW_STATUSES.SENT_BACK)) {
      throw httpError(`Legal review round ${round.round} cannot be sent back from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, LEGAL_REVIEW_STATUSES.SENT_BACK, user.id, note);
    caseDoc.status = CASE_STATUSES.UNDER_INVESTIGATION;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'LEGAL_REVIEW_SENT_BACK',
      message: `Legal package sent back for correction (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.LEGAL_REVIEW_SENT_BACK,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.UNDER_INVESTIGATION, round: round.round },
      req
    );

    return this.getLegalReviewContext(caseDoc._id, user, req);
  }

  async rejectLegalReview(caseId, user, req, reason) {
    const { caseDoc, round } = await this._loadPendingReviewCase(caseId, user, req, 'rejected', PERMISSIONS.LEGAL_REVIEW_REJECT);
    const note = this._requireMeaningfulText(
      reason,
      'A meaningful reason (10-3000 characters) is required when rejecting a legal review.'
    );

    const nextTransitions = LEGAL_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(LEGAL_REVIEW_STATUSES.REJECTED)) {
      throw httpError(`Legal review round ${round.round} cannot be rejected from its current state.`, 400);
    }

    const from = caseDoc.status;
    this._decide(caseDoc, round, LEGAL_REVIEW_STATUSES.REJECTED, user.id, note);
    caseDoc.status = CASE_STATUSES.REJECTED;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'LEGAL_REVIEW_REJECTED',
      message: `Legal package rejected by Legal Officer (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { from, to: CASE_STATUSES.REJECTED, round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.LEGAL_REVIEW_REJECTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, from, to: CASE_STATUSES.REJECTED, round: round.round },
      req
    );

    return this.getLegalReviewContext(caseDoc._id, user, req);
  }
}

module.exports = new LegalReviewService();