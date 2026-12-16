/**
 * Conditional Court-Side Review Service
 *
 * Court review is CONDITIONAL: a court-side review round exists ONLY when an
 * authorized officer (LEGAL_OFFICER, SUPER_OFFICER, SENIOR_OFFICER, or an
 * authorized INVESTIGATION_OFFICER — COURT_REVIEW_REQUEST) flags the case with
 * `courtReviewRequired: true` and a meaningful reason reflecting an actual
 * court-related requirement. The flag alone never routes work by itself — it
 * opens ONE court-side round that follows a linear, audited, read-only
 * lifecycle:
 *
 *   REQUESTED -> ASSIGNED -> ACCESSED -> RESPONSE_RECORDED -> COMPLETED
 *
 * COURT_USER is a CONTROLLED court-side access/review role:
 *   - only the assigned, active court reviewer sees the case (case access for
 *     COURT_USER is assignment-scoped to an active round on a court-ready
 *     case — never a browse-all of approved/closed/archived cases),
 *   - court-side personnel hold no investigation workflow permission, no
 *     forensic permission, and no evidence/custody modification permission,
 *   - every court-side view and action is audited, and completing a round
 *     revokes the court user's access to the case.
 *
 * The court side NEVER:
 *   - closes or archives the case (a COMPLETED court-side review leaves
 *     case.status untouched — completion is not a court order and does not
 *     declare a verdict or guilt),
 *   - approves/rejects the investigation, modifies documents, evidence, or the
 *     chain of custody — document hashes, evidence hashes, and custody events
 *     are never written here,
 *   - ingests external court records (no fake court integration) — the surface
 *     is the sealed package: case record, documents, workflow state, forensic
 *     findings, AI advisory signals, all read-only.
 *
 * Every round is append-only on the case, every transition is audited, and
 * separation of duties is preserved (SUPER_ADMIN may act for any role, matching
 * senior/legal/super semantics).
 */
const Case = require('../models/Case');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const ForensicExaminationRequest = require('../models/ForensicExaminationRequest');
const User = require('../models/User');
const auditService = require('./audit.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  COURT_REVIEW_STATUSES,
  COURT_REVIEW_STATUS_TRANSITIONS,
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

class CourtReviewService {
  async _assertViewableAndPermitted(user, caseDoc, req, permission) {
    if (!hasPermission(user, permission)) {
      await auditService.log(
        AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: permission },
        req
      );
      throw httpError('You do not have permission to perform court review actions.', 403);
    }
    if (!canViewCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, denyReason: 'no case access' },
        req
      );
      throw httpError('You do not have access to this case.', 403);
    }
  }

  _assertReviewActive(caseDoc) {
    if (caseDoc.courtReviewRequired !== true) {
      throw httpError('Court-side review has not been requested for this case.', 400);
    }
    const latestRound = this._latestRound(caseDoc);
    if (!latestRound || latestRound.status === COURT_REVIEW_STATUSES.COMPLETED) {
      throw httpError('There is no active court review round for this case.', 400);
    }
  }

  _assertRequestedRound(round) {
    if (!round || round.status !== COURT_REVIEW_STATUSES.REQUESTED) {
      throw httpError('There is no requested (unassigned) court review round for this case.', 400);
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
    const rounds = (caseDoc.courtReviews || []).slice().sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt));
    return rounds[0] || null;
  }

  _latestRoundOf(rounds) {
    const list = (rounds || []).slice().sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0));
    return list[0] || null;
  }

  _assertAssignedCourtUser(user, round, action) {
    if (user.role === ROLES.SUPER_ADMIN) return;
    const assignedId = round && round.assignedTo ? idRef(round.assignedTo) : null;
    if (!assignedId || String(assignedId) !== String(idRef(user.id))) {
      throw httpError(`Only the assigned court reviewer can ${action} this case.`, 403);
    }
  }

  _isAssignedActiveReviewer(user, caseDoc) {
    if (!user) return false;
    const round = this._latestRound(caseDoc);
    if (!round || round.status === COURT_REVIEW_STATUSES.COMPLETED) return false;
    const assignedId = round.assignedTo ? idRef(round.assignedTo) : null;
    return !!assignedId && String(assignedId) === String(idRef(user.id));
  }

  /**
   * Read-only package summary for the court-side surface. Never writes to any
   * referenced model. AI signals are advisory information only — they never
   * auto-route a court review and never produce a court finding.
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
    const superRound = this._latestRoundOf(caseDoc.superReviews);
    return {
      _id: caseDoc._id,
      caseNumber: caseDoc.caseNumber,
      title: caseDoc.title,
      type: caseDoc.type,
      sensitivity: caseDoc.sensitivity,
      status: caseDoc.status,
      courtReviewRequired: caseDoc.courtReviewRequired === true,
      courtReviewReason: caseDoc.courtReviewReason || null,
      courtReviewRequestedBy: caseDoc.courtReviewRequestedBy || null,
      courtReviews: (caseDoc.courtReviews || [])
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
      // Legal (Part 6) / Super (Part 7) review outcomes are surfaced for the
      // court-side reviewer; they are never re-evaluated here.
      seniorReview: seniorRound
        ? { round: seniorRound.round, status: seniorRound.status, reviewer: seniorRound.reviewer || null, reviewedAt: seniorRound.reviewedAt || null, comment: seniorRound.comment || null }
        : null,
      legalReview: legalRound
        ? { round: legalRound.round, status: legalRound.status, reviewer: legalRound.reviewer || null, reviewedAt: legalRound.reviewedAt || null, comment: legalRound.comment || null, legalReviewRequired: caseDoc.legalReviewRequired === true }
        : null,
      superReview: superRound
        ? { round: superRound.round, status: superRound.status, reviewer: superRound.reviewer || null, reviewedAt: superRound.reviewedAt || null, comment: superRound.comment || null, superOfficerReviewRequired: caseDoc.superOfficerReviewRequired === true }
        : null,
      packageSummary,
      canView: canViewCase(user, caseDoc),
      // Accept-on-request is gated in the service (no second active round); the
      // flag surfaces only when a NEW request is currently possible.
      canRequest: hasPermission(user, PERMISSIONS.COURT_REVIEW_REQUEST)
        && canModifyCase(user, caseDoc)
        && (!latestRound || latestRound.status === COURT_REVIEW_STATUSES.COMPLETED),
      canAssign: hasPermission(user, PERMISSIONS.COURT_REVIEW_ASSIGN)
        && canModifyCase(user, caseDoc)
        && latestRound && latestRound.status === COURT_REVIEW_STATUSES.REQUESTED,
      // Response is assignment-scoped: only the assigned, active court reviewer
      // can record a response. SUPER_ADMIN retains the server-side override.
      canRespond: hasPermission(user, PERMISSIONS.COURT_REVIEW_RESPOND)
        && canViewCase(user, caseDoc)
        && this._isAssignedActiveReviewer(user, caseDoc),
    };
  }

  /**
   * Court review queue. For officers (court.review.view) this lists every case
   * flagged for court-side review with an active round they can access. For the
   * COURT_USER, case access scoping means only cases assigned to them appear.
   */
  async getCourtReviewQueue(user, req) {
    const query = buildCaseAccessQuery(user, { courtReviewRequired: true });
    const cases = await Case.find(query)
      .populate('courtReviewRequestedBy', 'name email role')
      .lean()
      .catch(() => {
        throw httpError('Failed to load court review queue.', 500);
      });

    const items = [];
    for (const caseDoc of cases) {
      const latestRound = this._latestRound(caseDoc);
      const active = !latestRound || latestRound.status !== COURT_REVIEW_STATUSES.COMPLETED;
      if (!active || isClosedOrArchived(caseDoc)) continue;
      const seniorRound = this._latestRoundOf(caseDoc.seniorReviews);
      const legalRound = this._latestRoundOf(caseDoc.legalReviews);
      const superRound = this._latestRoundOf(caseDoc.superReviews);
      items.push({
        _id: caseDoc._id,
        caseNumber: caseDoc.caseNumber,
        title: caseDoc.title,
        sensitivity: caseDoc.sensitivity,
        status: caseDoc.status,
        courtReviewReason: caseDoc.courtReviewReason || null,
        courtReviewRequestedBy: caseDoc.courtReviewRequestedBy || null,
        seniorReviewStatus: seniorRound ? seniorRound.status : null,
        legalReviewStatus: legalRound ? legalRound.status : null,
        superReviewStatus: superRound ? superRound.status : null,
        legalReviewRequired: caseDoc.legalReviewRequired === true,
        superOfficerReviewRequired: caseDoc.superOfficerReviewRequired === true,
        requestedAt: latestRound ? latestRound.requestedAt : caseDoc.updatedAt || null,
        round: latestRound ? latestRound.round : 1,
        roundStatus: latestRound ? latestRound.status : COURT_REVIEW_STATUSES.REQUESTED,
        assignedTo: latestRound ? latestRound.assignedTo || null : null,
        canRespond: latestRound
          ? hasPermission(user, PERMISSIONS.COURT_REVIEW_RESPOND) && String(latestRound.assignedTo ? idRef(latestRound.assignedTo) : '') === String(user.id)
          : false,
        isOnCase: isOnCase(user, caseDoc),
      });
    }

    items.sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));

    return { items, total: items.length };
  }

  /**
   * Full court review context for a single case. Read-oriented: the reviewer
   * sees the request, the round lifecycle, the investigation report, senior /
   * legal / super outcomes, package counts, forensic findings, and AI advisory
   * signals — all read-only. When the assigned court user opens the context on
   * an ASSIGNED round, the round advances to ACCESSED and the access is audited
   * (the controlled, scoped, audited court-side access step).
   */
  async getCourtReviewContext(caseId, user, req) {
    const caseDoc = await Case.findById(caseId)
      .populate('courtReviewRequestedBy', 'name email role');
    if (!caseDoc) throw httpError('Case not found.', 404);
    await this._assertViewableAndPermitted(user, caseDoc, req, PERMISSIONS.COURT_REVIEW_VIEW);

    const latestRound = this._latestRound(caseDoc);
    // The access step: when the assigned court reviewer (or SUPER_ADMIN acting
    // for any role) opens a freshly ASSIGNED round, the round advances to
    // ACCESSED and the access is audited. This is the controlled, scoped,
    // audited court-side access step.
    const isAssignedCourtUser = latestRound
      && latestRound.status === COURT_REVIEW_STATUSES.ASSIGNED
      && (user.role === ROLES.SUPER_ADMIN || String(idRef(latestRound.assignedTo)) === String(idRef(user.id)));

    if (isAssignedCourtUser) {
      latestRound.status = COURT_REVIEW_STATUSES.ACCESSED;
      latestRound.accessedAt = new Date();
      if (!caseDoc.timeline) caseDoc.timeline = [];
      caseDoc.timeline.push({
        type: 'COURT_REVIEW_ACCESSED',
        message: `Court-side review accessed by assigned court reviewer (round ${latestRound.round})`,
        performedBy: user.id,
        timestamp: new Date(),
        meta: { round: latestRound.round },
      });
      await caseDoc.save();
      await auditService.log(
        AUDIT_EVENTS.COURT_REVIEW_ACCESSED,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, round: latestRound.round },
        req
      );
    }

    const packageSummary = await this._buildPackageSummary(caseDoc);
    return this._serializeContext(caseDoc, user, packageSummary);
  }

  /**
   * Explicit, audited request for a conditional court-side review. Sets
   * courtReviewRequired with a required reason and opens round N+1 (or the
   * first round) at REQUESTED. Never automatic — the flag must be set by an
   * authorized officer for an actual court-related requirement.
   */
  async requestCourtReview(caseId, user, req, { reason } = {}) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!hasPermission(user, PERMISSIONS.COURT_REVIEW_REQUEST)) {
      await auditService.log(
        AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT,
        user.id,
        'Case',
        caseDoc._id,
        { caseNumber: caseDoc.caseNumber, deniedAction: PERMISSIONS.COURT_REVIEW_REQUEST },
        req
      );
      throw httpError('You do not have permission to request court review.', 403);
    }
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('Court review cannot be requested on a closed or archived case.', 400);
    }
    if (!canModifyCase(user, caseDoc)) {
      await auditService.log(
        AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT,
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
      'A meaningful reason (10-3000 characters) is required when requesting court review.'
    );

    const latestRound = this._latestRound(caseDoc);
    if (caseDoc.courtReviewRequired === true && latestRound && latestRound.status !== COURT_REVIEW_STATUSES.COMPLETED) {
      throw httpError('A court review round is already active for this case.', 400);
    }

    caseDoc.courtReviewRequired = true;
    caseDoc.courtReviewReason = note;
    caseDoc.courtReviewRequestedBy = user.id;
    caseDoc.courtReviews = caseDoc.courtReviews || [];
    caseDoc.courtReviews.push({
      round: latestRound ? latestRound.round + 1 : 1,
      status: COURT_REVIEW_STATUSES.REQUESTED,
      requester: user.id,
      requestedAt: new Date(),
      requestReason: note,
    });
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'COURT_REVIEW_REQUESTED',
      message: `Court-side review requested (round ${caseDoc.courtReviews[caseDoc.courtReviews.length - 1].round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { reason: note },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.COURT_REVIEW_REQUESTED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, reason: note, round: caseDoc.courtReviews[caseDoc.courtReviews.length - 1].round },
      req
    );

    return this.getCourtReviewContext(caseDoc._id, user, req);
  }

  /**
   * Assign a requested court review round to a COURT_USER. The assignee must
   * hold the COURT_USER role. Assignment is the control gate that scopes
   * court-side case access; completing the round later revokes it.
   */
  async assignCourtReview(caseId, user, req, { assignedTo } = {}) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    await this._assertViewableAndPermitted(user, caseDoc, req, PERMISSIONS.COURT_REVIEW_ASSIGN);
    this._assertReviewActive(caseDoc);
    const round = this._latestRound(caseDoc);
    this._assertRequestedRound(round);
    if (isClosedOrArchived(caseDoc)) {
      throw httpError('A closed or archived case cannot be assigned for court review.', 400);
    }

    if (!assignedTo) throw httpError('A court user to assign the review to is required.', 400);
    const assignee = await User.findById(assignedTo).catch(() => null);
    if (!assignee) throw httpError('The assigned court user was not found.', 404);
    if (String(assignee.role) !== ROLES.COURT_USER) {
      throw httpError('Court review can only be assigned to a COURT_USER.', 400);
    }

    round.assignedTo = assignee._id;
    round.assignedAt = new Date();
    round.assignedBy = user.id;
    round.status = COURT_REVIEW_STATUSES.ASSIGNED;
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'COURT_REVIEW_ASSIGNED',
      message: `Court-side review assigned (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { round: round.round, assignedTo: String(assignee._id) },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.COURT_REVIEW_ASSIGNED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, round: round.round, assignedTo: String(assignee._id) },
      req
    );

    // Serialize directly (no access-step side effect): assignment alone must not
    // advance the round to ACCESSED — the controlled access step fires only when
    // the assigned reviewer (or admin override) explicitly opens the context.
    const fresh = await Case.findById(caseDoc._id);
    const packageSummary = await this._buildPackageSummary(fresh);
    return this._serializeContext(fresh, user, packageSummary);
  }

  async _loadAssignedRoundCase(caseId, user, req, expectedStatus, noun) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) throw httpError('Case not found.', 404);
    this._assertReviewActive(caseDoc);
    const round = this._latestRound(caseDoc);
    if (user.role !== ROLES.SUPER_ADMIN) {
      const assignedId = round && round.assignedTo ? idRef(round.assignedTo) : null;
      if (!assignedId) {
        throw httpError(`There is no assigned court reviewer to ${noun} this case.`, 400);
      }
      try {
        this._assertAssignedCourtUser(user, round, noun);
      } catch (error) {
        await auditService.log(
          AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT,
          user.id,
          'Case',
          caseDoc._id,
          { caseNumber: caseDoc.caseNumber, denyReason: 'not the assigned court reviewer' },
          req
        );
        throw error;
      }
    }
    if (!round || round.status !== expectedStatus) {
      throw httpError(`A court review round in ${expectedStatus} state is required to ${noun}.`, 400);
    }
    await this._assertViewableAndPermitted(user, caseDoc, req, PERMISSIONS.COURT_REVIEW_RESPOND);
    return { caseDoc, round };
  }

  /**
   * Record the court-side response. The assigned court reviewer records their
   * response on the reviewed package (ACCESSED -> RESPONSE_RECORDED). This is a
   * court-side response record only — it does not close or archive the case and
   * does not declare guilt/verdict.
   */
  async respondCourtReview(caseId, user, req, { response } = {}) {
    const { caseDoc, round } = await this._loadAssignedRoundCase(caseId, user, req, COURT_REVIEW_STATUSES.ACCESSED, 'respond to');
    const note = this._requireMeaningfulText(
      response,
      'A meaningful response (10-3000 characters) is required when recording a court review response.'
    );

    const nextTransitions = COURT_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(COURT_REVIEW_STATUSES.RESPONSE_RECORDED)) {
      throw httpError(`Court review round ${round.round} cannot record a response from its current state.`, 400);
    }

    round.status = COURT_REVIEW_STATUSES.RESPONSE_RECORDED;
    round.response = note;
    round.respondedBy = user.id;
    round.respondedAt = new Date();
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'COURT_REVIEW_RESPONSE_RECORDED',
      message: `Court-side response recorded (round ${round.round})`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.COURT_REVIEW_RESPONSE_RECORDED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, round: round.round },
      req
    );

    return this.getCourtReviewContext(caseDoc._id, user, req);
  }

  /**
   * Complete the court-side review round (RESPONSE_RECORDED -> COMPLETED).
   * Completion records that the court-side review concluded. It NEVER closes or
   * archives the case and never makes a guilt/verdict or investigation finding.
   * After completion the court user's scoped access to the case is revoked.
   */
  async completeCourtReview(caseId, user, req) {
    const { caseDoc, round } = await this._loadAssignedRoundCase(caseId, user, req, COURT_REVIEW_STATUSES.RESPONSE_RECORDED, 'complete');

    const nextTransitions = COURT_REVIEW_STATUS_TRANSITIONS[round.status] || [];
    if (!nextTransitions.includes(COURT_REVIEW_STATUSES.COMPLETED)) {
      throw httpError(`Court review round ${round.round} cannot be completed from its current state.`, 400);
    }

    round.status = COURT_REVIEW_STATUSES.COMPLETED;
    round.completedBy = user.id;
    round.completedAt = new Date();
    if (!caseDoc.timeline) caseDoc.timeline = [];
    caseDoc.timeline.push({
      type: 'COURT_REVIEW_COMPLETED',
      message: `Court-side review completed (round ${round.round}). Completion of court-side review does not close or archive the case and is not a guilt/verdict determination.`,
      performedBy: user.id,
      timestamp: new Date(),
      meta: { round: round.round },
    });
    await caseDoc.save();

    await auditService.log(
      AUDIT_EVENTS.COURT_REVIEW_COMPLETED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, round: round.round, from: COURT_REVIEW_STATUSES.RESPONSE_RECORDED, to: COURT_REVIEW_STATUSES.COMPLETED },
      req
    );

    // Completion revokes the assigned court user's scoped access, so the final
    // context is serialized directly (canView correctly reports false) instead
    // of re-entering getCourtReviewContext, whose view gate would now reject
    // the very court user who just completed the round.
    const fresh = await Case.findById(caseDoc._id);
    const packageSummary = await this._buildPackageSummary(fresh);
    return this._serializeContext(fresh, user, packageSummary);
  }
}

module.exports = new CourtReviewService();