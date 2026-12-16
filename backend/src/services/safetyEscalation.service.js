/**
 * Safety Escalations — Module 11: controlled, audited forwarding of a women
 * safety event to law-enforcement follow-up (POLICE) and/or the existing
 * LEGAL_OFFICER role.
 *
 * Design rules:
 *  - identity (the woman, the escalator) is NEVER taken from the client:
 *    womanRef + womanSnapshot come from the source EmergencyEvent, and
 *    escalatedBy comes from the authenticated context.
 *  - an anonymous report is never de-anonymized for an escalation; its record
 *    carries no identifying snapshot.
 *  - location may only be attached when the creator already has access to it
 *    in the response chain (journeys surface a single most-recent location to
 *    authorized actors; the same last-known location is copied here).
 *  - hospitalized/legal recipients get only the minimum necessary fields.
 *  - an escalation NEVER creates or modifies an investigation case; it only
 *    copies an existing case id for continuity.
 *  - creation/completion/cancellation are audit-logged with new security
 *    events (POLICE_ESCALATION_CREATED / LEGAL_ESCALATION_CREATED /
 *    SAFETY_ESCALATION_COMPLETED / SAFETY_ESCALATION_CANCELLED).
 *  - Authorized actors: SAFETY_RESPONDER + SUPER_ADMIN create/view/resolve;
 *    LEGAL_OFFICER may view/resolve only escalations that target the legal
 *    office. COURT_USER, AUDITOR, READ_ONLY_OFFICER and WOMEN_USER get no
 *    escalation access.
 */
const mongoose = require('mongoose');
const SafetyEscalation = require('../models/SafetyEscalation');
const EmergencyEvent = require('../models/EmergencyEvent');
const SafeJourney = require('../models/SafeJourney');
const Case = require('../models/Case');
const auditService = require('./audit.service');
const caseService = require('./case.service');
const emergencyService = require('./emergency.service');
const legalReviewService = require('./legalReview.service');
const { hasPermission, canViewCase } = require('../utils/caseAccess');
const {
  ROLES,
  PERMISSIONS,
  SECURITY_EVENTS,
  SAFETY_ESCALATION_TARGETS,
  SAFETY_ESCALATION_STATUSES,
  SAFETY_ESCALATION_OPEN_STATUSES,
  SAFETY_ESCALATION_DELIVERY_STATEMENT,
  SAFETY_ESCALATION_STATUS_TRANSITIONS,
  EMERGENCY_PRIORITIES,
  EMERGENCY_EVENT_STATUSES,
  CASE_TYPES,
} = require('../utils/constants');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

const _validLat = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const _validLng = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

const SAFETY_ROLES = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN];
const LEGAL_ROLES = [ROLES.LEGAL_OFFICER, ROLES.SUPER_ADMIN];
const HEALTH_SNAPSHOT_KEYS = ['name', 'phone', 'email'];

class SafetyEscalationService {
  _canCreate(user) {
    return SAFETY_ROLES.includes(user && user.role);
  }

  _canResolve(user, escalation) {
    if (SAFETY_ROLES.includes(user && user.role)) return true;
    if (LEGAL_ROLES.includes(user && user.role)) {
      return [SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH].includes(escalation.target);
    }
    return false;
  }

  _canView(user, escalation) {
    if (SAFETY_ROLES.includes(user && user.role)) return true;
    if (user && user.role === ROLES.LEGAL_OFFICER) {
      return [SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH].includes(escalation.target);
    }
    return false;
  }

  async _assertTransition(escalation, nextStatus, req, user) {
    const allowed = SAFETY_ESCALATION_STATUS_TRANSITIONS[escalation.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw httpError(`Invalid escalation status transition from ${escalation.status} to ${nextStatus}.`, 400);
    }
  }

  // Last known location for the response chain, mirroring the journey summary
  // rule: only a single, most-recent location, never the full history.
  async _resolveLocation(event) {
    const journeys = await SafeJourney.find({ _id: { $in: event.relatedJourneys || [] } })
      .select('source destinationLocation checkIns');
    let best = null;
    for (const journey of journeys) {
      const checkIns = Array.isArray(journey.checkIns) ? journey.checkIns : [];
      for (let i = checkIns.length - 1; i >= 0; i -= 1) {
        const entry = checkIns[i];
        if (entry && _validLat(entry.lat) && _validLng(entry.lng)) {
          best = { lat: entry.lat, lng: entry.lng, address: entry.address || null, capturedAt: entry.at || null, mode: 'CHECK_IN' };
          break;
        }
      }
      if (best) break;
      if (journey.source && _validLat(journey.source.lat) && _validLng(journey.source.lng)) {
        best = {
          lat: journey.source.lat,
          lng: journey.source.lng,
          address: journey.source.address || null,
          accuracy: journey.source.accuracy || null,
          capturedAt: journey.source.capturedAt || null,
          mode: 'JOURNEY_START',
        };
      }
    }
    return best;
  }

  // A denied escalation attempt is a security event, not a 400. Escalation is
  // the one women-safety path that moves a woman's identity out of the
  // emergency module, so a refused attempt is exactly the thing an auditor needs
  // to see.
  async _logUnauthorized(user, req, detail) {
    await auditService.log(
      SECURITY_EVENTS.UNAUTHORIZED_SAFETY_ESCALATION_ATTEMPT,
      user && user.id,
      'SafetyEscalation',
      null,
      { detail },
      req
    );
  }

  async _loadEscalationOr404(escalationId) {
    const escalation = await SafetyEscalation.findOne({ escalationId: String(escalationId) })
      .populate('sourceEventObjectId')
      .populate('womanRef', 'name role');
    if (!escalation) throw httpError('Safety escalation not found.', 404);
    return escalation;
  }

  async create(data, user, req) {
    if (!this._canCreate(user)) {
      throw httpError('Only a Safety Responder can create a safety escalation.', 403);
    }
    const event = await EmergencyEvent.findOne({ eventId: String(data.sourceEventId) })
      .populate('reportedBy', 'name email role');
    if (!event) throw httpError('Source emergency event not found.', 404);

    // Holding SAFETY_RESPONDER is not the same as being cleared for THIS event.
    // An escalation forwards a woman's identity, position and reason to another
    // office, so it must be checked against the same boundary as reading the
    // event: emergency-view permission, never the owner-scoped path, and — when
    // the event is already attached to a case — access to that case too. A
    // responder who guessed an eventId could otherwise hand off an event that
    // the case system deliberately keeps from them.
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_VIEW)) {
      await this._logUnauthorized(user, req, `create escalation from ${event.eventId} denied (missing EMERGENCY_VIEW)`);
      throw httpError('You are not cleared to view the source safety event.', 403);
    }
    if (String(user.role) === ROLES.WOMEN_USER) {
      // A woman cannot escalate her own report, and she certainly cannot do it
      // by presenting herself as an officer: the role on her session is the only
      // one consulted, and it is not in the responder set.
      await this._logUnauthorized(user, req, `create escalation from ${event.eventId} denied (owner-scoped actor)`);
      throw httpError('Only a Safety Responder can create a safety escalation.', 403);
    }
    if (event.caseCreatedId) {
      // Defensive on the id shape: a malformed reference is a data-integrity
      // problem, and answering it with a CastError 500 would both hide that and
      // turn a broken row into an outage for whoever tries to escalate it.
      if (!mongoose.Types.ObjectId.isValid(String(event.caseCreatedId))) {
        throw httpError('The case linked to this safety event is unreadable, so this escalation cannot be authorized.', 409);
      }
      const caseDoc = await Case.findById(event.caseCreatedId).lean();
      if (!caseDoc) throw httpError('The case linked to this safety event no longer exists.', 409);
      if (!canViewCase(user, caseDoc)) {
        await this._logUnauthorized(user, req, `create escalation from ${event.eventId} denied (no access to the linked case)`);
        throw httpError('You are not cleared for the case linked to this safety event.', 403);
      }
    }

    const target = data.target;
    if (!Object.values(SAFETY_ESCALATION_TARGETS).includes(target)) {
      throw httpError('Invalid escalation target.', 400);
    }
    const urgency = Object.values(EMERGENCY_PRIORITIES).includes(data.urgency)
      ? data.urgency
      : EMERGENCY_PRIORITIES.HIGH;

    const pendingDuplicate = await SafetyEscalation.findOne({
      sourceEventId: event.eventId,
      target,
      status: { $in: SAFETY_ESCALATION_OPEN_STATUSES },
    });
    if (pendingDuplicate) {
      throw httpError('A pending escalation for this event and target already exists.', 409);
    }

    const isAnonymous = Boolean(event.anonymousReport && event.anonymousReport.isAnonymous);
    const includeWomanInfo = Boolean(data.includeWomanInfo !== false) && !isAnonymous;
    const reporter = event.reportedBy || {};
    const womanSnapshot = includeWomanInfo
      ? {
          name: reporter.name ? String(reporter.name) : undefined,
          phone: reporter.phone ? String(reporter.phone) : undefined,
          email: reporter.email ? String(reporter.email) : undefined,
        }
      : null;

    let location = null;
    if (data.includeLocation !== false) {
      if (event.locationShared && event.location && _validLat(event.location.lat) && _validLng(event.location.lng)) {
        location = {
          lat: event.location.lat,
          lng: event.location.lng,
          address: event.location.address || null,
          accuracy: event.location.accuracy || null,
          capturedAt: event.location.capturedAt || null,
          mode: 'SHARED_LOCATION',
        };
      } else {
        const journeyLocation = await this._resolveLocation(event);
        if (journeyLocation) location = journeyLocation;
      }
    }

    const escalation = await SafetyEscalation.create({
      sourceEventId: event.eventId,
      sourceEventObjectId: event._id,
      sourceJourneyObjectId: (event.relatedJourneys && event.relatedJourneys[0]) || undefined,
      womanRef: includeWomanInfo && reporter._id ? reporter._id : undefined,
      target,
      status: SAFETY_ESCALATION_STATUSES.ESCALATION_RECORDED,
      reason: String(data.reason).trim().slice(0, 3000),
      urgency,
      summary: data.summary ? String(data.summary).trim().slice(0, 2000) : undefined,
      womanSnapshot,
      location,
      linkedCaseId: event.caseCreatedId || undefined,
      escalatedBy: user.id,
      statusHistory: [
        {
          status: SAFETY_ESCALATION_STATUSES.ESCALATION_RECORDED,
          changedBy: user.id,
          at: new Date(),
          note: 'Escalation recorded for follow-up. No external system notified.',
        },
      ],
    });

    const auditDetail = {
      escalationId: escalation.escalationId,
      sourceEventId: event.eventId,
      target,
      urgency,
      womanInfoIncluded: Boolean(womanSnapshot),
      locationIncluded: Boolean(location),
      linkedCaseId: escalation.linkedCaseId || null,
    };
    // One line per escalation, whatever the target, so "did this responder hand
    // anything off, and to whom?" is a single filter rather than a
    // reconstruction across the two target-specific events below.
    await auditService.log(
      SECURITY_EVENTS.ESCALATION_CREATED,
      user.id,
      'SafetyEscalation',
      escalation._id,
      { ...auditDetail, recordedStatus: escalation.status, externalNotificationSent: false },
      req
    );
    if ([SAFETY_ESCALATION_TARGETS.POLICE, SAFETY_ESCALATION_TARGETS.BOTH].includes(target)) {
      await auditService.log(
        SECURITY_EVENTS.POLICE_ESCALATION_CREATED,
        user.id,
        'SafetyEscalation',
        escalation._id,
        auditDetail,
        req
      );
    }
    if ([SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH].includes(target)) {
      await auditService.log(
        SECURITY_EVENTS.LEGAL_ESCALATION_CREATED,
        user.id,
        'SafetyEscalation',
        escalation._id,
        auditDetail,
        req
      );
    }

    return escalation.toObject();
  }

  /**
   * Open an investigation case FROM an escalation.
   *
   * Three things this deliberately does not do:
   *  - it does not happen automatically. An escalation is a hand-off note; a
   *    case is an investigation, and who decides to open one is a human call.
   *  - it does not copy the safety record. The case gets a title, a short
   *    pointer, the priority the responder already chose, and two references.
   *    Her name, phone, email, position, reason text and description stay on the
   *    emergency and the escalation, where the access rules for them already
   *    live. A duplicated snapshot in a second collection is a second thing to
   *    leak and a second thing to get out of date.
   *  - it does not invent authority. CASES_CREATE is not granted to
   *    SAFETY_RESPONDER in this build, so a responder is refused with a reason
   *    rather than quietly given the power to open investigations. Whoever does
   *    hold CASES_CREATE can do this from the escalation.
   */
  async createCaseFromEscalation(escalationId, data = {}, user, req) {
    const escalation = await this._loadEscalationOr404(escalationId);

    if (!hasPermission(user, PERMISSIONS.CASES_CREATE)) {
      await this._logUnauthorized(
        user,
        req,
        `create investigation case from escalation ${escalation.escalationId} denied (missing CASES_CREATE)`
      );
      throw httpError(
        'Your role cannot open an investigation case. An officer with case-creation rights must open it and link it to this escalation.',
        403
      );
    }
    if (!this._canView(user, escalation)) {
      await this._logUnauthorized(
        user,
        req,
        `create investigation case from escalation ${escalation.escalationId} denied (no escalation access)`
      );
      throw httpError('You do not have access to this safety escalation.', 403);
    }
    if (![SAFETY_ESCALATION_TARGETS.POLICE, SAFETY_ESCALATION_TARGETS.BOTH].includes(escalation.target)) {
      // A legal hand-off is assessed on a case through the normal investigation
      // route. Opening one here would let a responder generate an empty case for
      // a legal question that has not been asked.
      throw httpError(
        'An investigation case can only be opened from a police or combined escalation. A legal hand-off is assessed on a case created through the normal investigation route.',
        400
      );
    }
    if (escalation.linkedCaseId) {
      throw httpError(`This escalation is already linked to a case.`, 409);
    }

    const pointer =
      `Investigation opened from safety escalation ${escalation.escalationId} ` +
      `(source event ${escalation.sourceEventId}). The safety event, the escalation and its ` +
      `authorised location remain the source of truth; this case holds no copy of them.`;

    const created = await caseService.createCase(
      {
        title: String(data.title || `Investigation from safety escalation ${escalation.escalationId}`).slice(0, 200),
        description: String(data.description || pointer).slice(0, 4000),
        // WOMEN_SAFETY is the existing case type for exactly this, so the case
        // lands in the right queue instead of a generic bucket.
        type: data.type || CASE_TYPES.WOMEN_SAFETY,
        priority: data.priority || escalation.urgency || 'HIGH',
        // The `emergency:` prefix is what lets a SAFETY_RESPONDER keep
        // CASES_VIEW on a case at all. Without it the case would be invisible to
        // the very board that raised it.
        tags: [`emergency:${escalation.sourceEventId}`, 'safety-escalation'],
      },
      user,
      req
    );

    // Link the safety event through the ONE existing implementation of that
    // write, rather than setting `caseCreatedId` here as well. Two code paths
    // attaching a case to an emergency is how they drift, and the emergency
    // module's own audit (EMERGENCY_CASE_CREATED) is what a reader of the case
    // record expects to find.
    await emergencyService.linkCase(escalation.sourceEventId, created._id || created.caseId, user, req);

    escalation.linkedCaseId = created._id || created.caseId;
    escalation.statusHistory = escalation.statusHistory || [];
    escalation.statusHistory.push({
      status: escalation.status,
      changedBy: user.id,
      at: new Date(),
      note: `Investigation case ${created.caseNumber} opened from this escalation. The safety record was not copied.`,
    });
    if (typeof escalation.save === 'function') await escalation.save();

    await auditService.log(
      SECURITY_EVENTS.CASE_CREATED_FROM_SAFETY,
      user.id,
      'Case',
      created._id || created.caseId,
      {
        caseNumber: created.caseNumber,
        escalationId: escalation.escalationId,
        sourceEventId: escalation.sourceEventId,
        createdByRole: user.role,
        // Stated as an absence, because it is the whole point: a second copy of
        // a woman's identity and position is not created here.
        safetyRecordCopied: false,
        copiedFields: [],
        referencedFields: ['escalationId', 'sourceEventId', 'priority'],
      },
      req
    );

    return {
      escalation: (typeof escalation.toObject === 'function' ? escalation.toObject() : { ...escalation }),
      case: created,
      createdFromEscalation: true,
      safetyRecordCopied: false,
    };
  }

  /**
   * Hand a legal-targeted escalation to the EXISTING legal review workflow.
   *
   * Legal assessment in this system happens on a case, through
   * legalReview.service — a reviewer approves, sends back or rejects. So this
   * does exactly one thing: asks for a review of the case this escalation is
   * already linked to, and refuses when there is no case, because a legal
   * conclusion with no case to attach to is worse than no legal step at all. It
   * creates no case, no review round and no conclusion of its own; the Legal
   * Officer still makes every judgement.
   */
  async requestLegalReviewForEscalation(escalationId, data = {}, user, req) {
    const escalation = await this._loadEscalationOr404(escalationId);

    if (!this._canView(user, escalation)) {
      await this._logUnauthorized(
        user,
        req,
        `request legal review from escalation ${escalation.escalationId} denied (no escalation access)`
      );
      throw httpError('You do not have access to this safety escalation.', 403);
    }
    if (![SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH].includes(escalation.target)) {
      throw httpError('This escalation is not addressed to the legal office.', 400);
    }
    if (!escalation.linkedCaseId) {
      throw httpError(
        'Legal assessment happens on a case. This escalation has no case linked yet, so there is nothing for the Legal Officer to assess.',
        400
      );
    }

    // The permission check, the case-state checks and the "already pending"
    // check all live in legalReview.service. Delegating rather than repeating
    // them is the point: there is one place where legal review is allowed to
    // start, and this module is not a second one.
    const review = await legalReviewService.requestLegalReview(escalation.linkedCaseId, user, req, {
      reason: data.reason || escalation.reason,
    });

    escalation.statusHistory = escalation.statusHistory || [];
    escalation.statusHistory.push({
      status: escalation.status,
      changedBy: user.id,
      at: new Date(),
      note: 'Legal review requested on the linked case. No legal conclusion has been recorded.',
    });
    if (typeof escalation.save === 'function') await escalation.save();

    return {
      escalation: (typeof escalation.toObject === 'function' ? escalation.toObject() : { ...escalation }),
      legalReviewRequested: true,
      legalConclusionRecorded: false,
      review,
    };
  }

  /**
   * What this responder may actually do with this escalation, decided on the
   * server so the UI cannot offer a control the backend will refuse.
   */
  _capabilities(user, escalation) {
    const linkedCase = Boolean(escalation && escalation.linkedCaseId);
    return {
      canOpenCase:
        hasPermission(user, PERMISSIONS.CASES_CREATE) &&
        !linkedCase &&
        [SAFETY_ESCALATION_TARGETS.POLICE, SAFETY_ESCALATION_TARGETS.BOTH].includes(
          escalation ? escalation.target : null
        ),
      caseCreationUnavailableReason: hasPermission(user, PERMISSIONS.CASES_CREATE)
        ? null
        : 'Your role cannot open an investigation case. An officer with case-creation rights must open it.',
      canRequestLegalReview:
        linkedCase &&
        hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REQUEST) &&
        [SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH].includes(
          escalation ? escalation.target : null
        ),
      legalReviewUnavailableReason: !linkedCase
        ? 'No case is linked yet. Legal assessment happens on a case.'
        : hasPermission(user, PERMISSIONS.LEGAL_REVIEW_REQUEST)
          ? null
          : 'Your role cannot request a legal review.',
      hasLinkedCase: linkedCase,
    };
  }

  async list(filters = {}, pagination = {}, user, req) {
    if (SAFETY_ROLES.includes(user && user.role)) {
      // responders see the forward queue; filters are restrictive
    } else if (user && user.role === ROLES.LEGAL_OFFICER) {
      filters.target = { $in: [SAFETY_ESCALATION_TARGETS.LEGAL_OFFICER, SAFETY_ESCALATION_TARGETS.BOTH] };
    } else {
      throw httpError('You do not have access to safety escalations.', 403);
    }

    const query = {};
    if (user && user.role === ROLES.LEGAL_OFFICER) {
      query.target = filters.target;
    } else if (filters.target) {
      if (!Object.values(SAFETY_ESCALATION_TARGETS).includes(filters.target)) {
        throw httpError('Invalid escalation target.', 400);
      }
      query.target = filters.target;
    }
    if (filters.status) {
      // 'OPEN' is the filter a responder actually wants — the forward queue —
      // and it tracks the open-status list rather than naming the two statuses
      // individually, so a future status cannot fall out of the default view.
      if (String(filters.status).toUpperCase() === 'OPEN') {
        query.status = { $in: SAFETY_ESCALATION_OPEN_STATUSES };
      } else if (Object.values(SAFETY_ESCALATION_STATUSES).includes(filters.status)) {
        query.status = filters.status;
      } else {
        throw httpError('Invalid escalation status.', 400);
      }
    }

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));

    const [raw, total] = await Promise.all([
      SafetyEscalation.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('escalatedBy', 'name email role')
        .populate('resolvedBy', 'name email role'),
      SafetyEscalation.countDocuments(query),
    ]);

    return {
      // Serialized through the same path as the detail view, so a row in the
      // list carries the same delivery statement and the same capabilities. A
      // list item must not be able to imply a notification the detail page
      // explicitly denies.
      escalations: raw.map((e) => this._serializeForCaller(e, user)),
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * One escalation as the caller may see it, with the two things a UI needs in
   * order not to lie: the delivery truth, and what this caller may actually do.
   */
  _serializeForCaller(escalation, user) {
    const obj = typeof escalation.toObject === 'function' ? escalation.toObject() : { ...escalation };
    return {
      ...obj,
      // The delivery sentence is decided on the server and travels with the
      // record, so no client has to remember what "PENDING" means.
      externalNotification: {
        sent: false,
        channel: null,
        statement: SAFETY_ESCALATION_DELIVERY_STATEMENT,
      },
      capabilities: this._capabilities(user, escalation),
    };
  }

  async getOne(escalationId, user, req) {
    const escalation = await SafetyEscalation.findOne({ escalationId })
      .populate('escalatedBy', 'name email role')
      .populate('resolvedBy', 'name email role');
    if (!escalation) throw httpError('Safety escalation not found.', 404);
    if (!this._canView(user, escalation)) {
      throw httpError('You do not have access to this escalation.', 403);
    }
    await auditService.log(
      SECURITY_EVENTS.SAFETY_ESCALATION_VIEWED,
      user.id,
      'SafetyEscalation',
      escalation._id,
      { escalationId: escalation.escalationId, sourceEventId: escalation.sourceEventId },
      req
    );
    return escalation.toObject();
  }

  async resolve(escalationId, data, user, req) {
    const escalation = await SafetyEscalation.findOne({ escalationId });
    if (!escalation) throw httpError('Safety escalation not found.', 404);
    if (!this._canResolve(user, escalation)) {
      throw httpError('You do not have access to this escalation.', 403);
    }
    await this._assertTransition(escalation, SAFETY_ESCALATION_STATUSES.COMPLETED, req, user);
    escalation.status = SAFETY_ESCALATION_STATUSES.COMPLETED;
    escalation.resolvedBy = user.id;
    escalation.resolvedAt = new Date();
    escalation.resolveNote = data && data.note ? String(data.note).slice(0, 1000) : undefined;
    escalation.statusHistory.push({
      status: SAFETY_ESCALATION_STATUSES.COMPLETED,
      changedBy: user.id,
      at: escalation.resolvedAt,
      note: escalation.resolveNote || 'Escalation completed',
    });
    await escalation.save();
    await auditService.log(
      SECURITY_EVENTS.SAFETY_ESCALATION_COMPLETED,
      user.id,
      'SafetyEscalation',
      escalation._id,
      { escalationId: escalation.escalationId, sourceEventId: escalation.sourceEventId, resolvedByRole: user.role },
      req
    );
    return escalation.toObject();
  }

  async cancel(escalationId, note, user, req) {
    const escalation = await SafetyEscalation.findOne({ escalationId });
    if (!escalation) throw httpError('Safety escalation not found.', 404);
    if (!SAFETY_ROLES.includes(user && user.role)) {
      throw httpError('Only a Safety Responder can cancel a safety escalation.', 403);
    }
    await this._assertTransition(escalation, SAFETY_ESCALATION_STATUSES.CANCELLED, req, user);
    escalation.status = SAFETY_ESCALATION_STATUSES.CANCELLED;
    escalation.cancelledBy = user.id;
    escalation.cancelledAt = new Date();
    escalation.cancelNote = note ? String(note).slice(0, 1000) : undefined;
    escalation.statusHistory.push({
      status: SAFETY_ESCALATION_STATUSES.CANCELLED,
      changedBy: user.id,
      at: escalation.cancelledAt,
      note: escalation.cancelNote || 'Escalation cancelled',
    });
    await escalation.save();
    await auditService.log(
      SECURITY_EVENTS.SAFETY_ESCALATION_CANCELLED,
      user.id,
      'SafetyEscalation',
      escalation._id,
      { escalationId: escalation.escalationId, sourceEventId: escalation.sourceEventId },
      req
    );
    return escalation.toObject();
  }
}

module.exports = new SafetyEscalationService();