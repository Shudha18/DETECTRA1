/**
 * Module 9 — Women Safety & Emergency Response System (backend).
 *
 * Design rules enforced here (server-side ONLY):
 *  - identity (reporter, responder, priority) is NEVER taken from the client:
 *    `reportedBy` always comes from the authenticated context, `priority` is
 *    derived server-side (AI advisory or supervisor override), and any
 *    `responderId` is validated against real active users with responder role.
 *  - status transitions follow EMERGENCY_STATUS_TRANSITIONS.
 *  - location is only shared while the survivor opts in, and only surfaced to
 *    authorized actors (owner / assigned responder / manage clearance); every
 *    non-owner read of a shared location is audited LOCATION_ACCESSED.
 *  - anonymous/confidential reports keep the reporter's identity out of every
 *    API response (and out of generated case titles); audit references the
 *    eventId, never the person.
 *  - AI output is advisory only, phrased as possibilities ("Potential
 *    indicator", "Possible risk signal", "Requires human review"), never a
 *    claim of guilt; a human override is recorded via SAFETY_OVERRIDE.
 *  - No uncontrolled background processes: timers/check-ins are evaluated
 *    lazily on request (owner-scoped reads + explicit manage-level evaluate).
 *  - No global cleanups; test/smoke workloads are scoped to their own users.
 *  - Break-glass stays OUTSIDE this module: emergency data falls back to the
 *    normal permission model; supervisors use the Module 8 break-glass flow
 *    which already audits every grant (BREAK_GLASS_*).
 */
const mongoose = require('mongoose');
const EmergencyEvent = require('../models/EmergencyEvent');
const EmergencyContact = require('../models/EmergencyContact');
const SafeJourney = require('../models/SafeJourney');
const SafetyEscalation = require('../models/SafetyEscalation');
const Case = require('../models/Case');
const User = require('../models/User');
const Evidence = require('../models/Evidence');
const auditService = require('./audit.service');
const evidenceService = require('./evidence.service');
const {
  ROLES,
  PERMISSIONS,
  SECURITY_EVENTS,
  EMERGENCY_EVENT_TYPES,
  EMERGENCY_EVENT_STATUSES,
  EMERGENCY_STATUS_TRANSITIONS,
  EMERGENCY_PRIORITIES,
  SAFE_JOURNEY_STATUSES,
  SAFETY_ESCALATION_OPEN_STATUSES,
  SAFE_JOURNEY_ATTENTION_LEVELS,
  SAFE_JOURNEY_LOCATION_MODES,
  VEHICLE_TYPES,
  SAFE_JOURNEY_VEHICLE_OPTIONS,
  VEHICLE_NUMBER_APPLICABLE,
  VEHICLE_NUMBER_PATTERN,
  LIVE_LOCATION_MAX_AGE_MS,
  FEEL_UNSAFE_REASONS,
  SENSITIVITY_LEVELS,
} = require('../utils/constants');
const { hasPermission, canViewCase } = require('../utils/caseAccess');

// The two roles the women-safety operational dashboard exists for. This is NOT
// a new role: SAFETY_RESPONDER is the existing role, unchanged.
const SAFETY_RESPONDER_ROLES = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN];

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

// Coordinate rules are finite numbers in geographic range. NaN / Infinity and
// out-of-range values must never reach storage (enforced at the validator for
// HTTP, and again here for the service boundary used by direct callers).
const _validLat = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const _validLng = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

/**
 * A fix she sent with an alert, accepted only if it can honestly be called her
 * CURRENT position.
 *
 * ISO validation alone is not enough: a phone with a stale fix, a queued
 * request replayed late, or a hand-crafted body can all carry valid
 * coordinates that are hours old. Presenting one of those as where she is now
 * would send a responder to the wrong place while looking authoritative, which
 * is worse than admitting the position is unknown. An implausibly old or
 * future-dated fix is therefore not treated as a live position.
 */
const _isCurrentFix = (capturedAt, now) => {
  if (!capturedAt) return false;
  const t = new Date(capturedAt).getTime();
  if (Number.isNaN(t)) return false;
  const age = now.getTime() - t;
  return age <= LIVE_LOCATION_MAX_AGE_MS && age >= -LIVE_LOCATION_MAX_AGE_MS;
};

const _cleanGeo = (geo) => {
  if (!geo || typeof geo !== 'object') return undefined;
  const lat = _validLat(geo.lat) ? geo.lat : undefined;
  const lng = _validLng(geo.lng) ? geo.lng : undefined;
  const address = geo.address ? String(geo.address).slice(0, 300) : undefined;
  if (lat === undefined && lng === undefined && !address) return undefined;
  const mode = Object.values(SAFE_JOURNEY_LOCATION_MODES).includes(geo.mode) ? geo.mode : undefined;
  const accuracy = typeof geo.accuracy === 'number' && Number.isFinite(geo.accuracy) && geo.accuracy >= 0
    ? Math.min(geo.accuracy, 100000)
    : undefined;
  const capturedAt = geo.capturedAt && !Number.isNaN(new Date(geo.capturedAt).getTime())
    ? new Date(geo.capturedAt)
    : undefined;
  return {
    lat,
    lng,
    address,
    ...(mode ? { mode } : {}),
    ...(accuracy !== undefined ? { accuracy } : {}),
    ...(capturedAt ? { capturedAt } : {}),
  };
};

// Stable internal system actor used ONLY for audited, deterministic
// orchestration (auto case opening + workflow submission). It never
// impersonates a person; every action is fully audit-logged.
const SYSTEM_ACTOR_ID = '000000000000000000000001';
const systemActor = () => ({ id: SYSTEM_ACTOR_ID, role: ROLES.SUPER_ADMIN, permissions: [] });

const ACTIVE_EVENT_STATUSES = [
  EMERGENCY_EVENT_STATUSES.TRIGGERED,
  EMERGENCY_EVENT_STATUSES.CONFIRMED,
  EMERGENCY_EVENT_STATUSES.ACKNOWLEDGED,
  EMERGENCY_EVENT_STATUSES.RESPONDING,
  EMERGENCY_EVENT_STATUSES.ESCALATED,
];

// Statuses the expired-timer sweep may escalate. Already-ESCALATED events are
// final for the timer path and must never be re-escalated (idempotent guard).
const TIMER_ESCALABLE_STATUSES = ACTIVE_EVENT_STATUSES.filter(
  (status) => status !== EMERGENCY_EVENT_STATUSES.ESCALATED
);

const SOS_TYPES = [
  EMERGENCY_EVENT_TYPES.SOS,
  EMERGENCY_EVENT_TYPES.SILENT_SOS,
  EMERGENCY_EVENT_TYPES.VOICE_SOS,
];

const TRIGGER_AUDIT_EVENT = {
  [EMERGENCY_EVENT_TYPES.SOS]: SECURITY_EVENTS.SOS_TRIGGERED,
  [EMERGENCY_EVENT_TYPES.SILENT_SOS]: SECURITY_EVENTS.SILENT_SOS_TRIGGERED,
  [EMERGENCY_EVENT_TYPES.VOICE_SOS]: SECURITY_EVENTS.VOICE_SOS_TRIGGERED,
};

class EmergencyService {
  /* ------------------------------------------------------------------ *
   *  Access helpers
   * ---------------------------------------------------------------- */

  isManageUser(user) {
    return hasPermission(user, PERMISSIONS.EMERGENCY_MANAGE);
  }

  isResponseUser(user) {
    return hasPermission(user, PERMISSIONS.EMERGENCY_RESPOND);
  }

  // Survivor accounts are owner-scoped: they see only their own reports. Every
  // other EMERGENCY_VIEW actor (responders, seniors, investigators, auditors)
  // is treated as part of the response/oversight chain.
  _isOwnerScoped(user) {
    return user && String(user.role) === ROLES.WOMEN_USER;
  }

  isOwner(user, event) {
    const reporter = event.reportedBy;
    const reporterId = reporter && reporter._id ? String(reporter._id) : String(reporter || '');
    return reporterId === String(user && user.id);
  }

  _maySeeLocation(user, event) {
    if (this.isOwner(user, event)) return true;
    if (user && user.role === ROLES.SUPER_ADMIN) return true;
    if (String(event.assignedResponder || '') === String(user && user.id)) return true;
    return this.isManageUser(user);
  }

  async _assertCanViewEvent(user, event, req, { needLocation = false } = {}) {
    if (!user || !user.id) throw httpError('Authentication required.', 401);
    if (this.isOwner(user, event)) return { canView: true, locationGranted: true };
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_VIEW)) {
      this._logUnauthorized(user, req, `view emergency ${String(event.eventId || event._id || '')} denied (missing EMERGENCY_VIEW)`);
      throw httpError('Insufficient permissions to view emergency reports.', 403);
    }
    if (this._isOwnerScoped(user)) {
      this._logUnauthorized(user, req, `view emergency ${String(event.eventId || event._id || '')} denied (owner-scoped actor)`);
      throw httpError('You can only view your own emergency reports.', 403);
    }
    const locationGranted = needLocation ? this._maySeeLocation(user, event) : false;
    if (needLocation && !locationGranted) {
      this._logUnauthorized(user, req, `view location of emergency ${String(event.eventId || event._id || '')} denied (not assigned/owner)`);
      throw httpError('You do not have access to the location of this emergency report.', 403);
    }
    return { canView: true, locationGranted };
  }

  async _getEventOr404(eventId) {
    const event = await EmergencyEvent.findOne({ eventId }).populate('reportedBy', 'name email role');
    if (!event) throw httpError('Emergency event not found.', 404);
    return event;
  }

  // Owner-scoped counterpart of _getEventOr404, for a caller who holds no
  // EMERGENCY_VIEW. Ownership is part of the query rather than a check that
  // happens after the record has already been read, so an id belonging to
  // somebody else is indistinguishable from one that does not exist.
  //
  // The caller gets 404 rather than 403, so a refused attempt cannot be used to
  // discover which event ids are real, but the attempt is still audited, because
  // a woman repeatedly reaching for other women's events is exactly the pattern
  // an access log exists to show.
  async _getOwnEventOr404(eventId, user, req) {
    if (!user || !user.id) throw httpError('Authentication required.', 401);
    const event = await EmergencyEvent.findOne({ eventId, reportedBy: user.id })
      .populate('reportedBy', 'name email role');
    if (!event) {
      this._logUnauthorized(user, req, `view emergency ${String(eventId)} denied (not the owner)`);
      throw httpError('Emergency event not found.', 404);
    }
    // Defence in depth: the query is already owner-scoped, so this should be
    // unreachable. It stays because the whole point of this endpoint is that the
    // answer must not depend on the query filter alone being honoured.
    if (!this.isOwner(user, event)) {
      this._logUnauthorized(user, req, `view emergency ${String(eventId)} denied (not the owner)`);
      throw httpError('Emergency event not found.', 404);
    }
    return event;
  }

  _assertTransition(current, next, req, user, reason) {
    const allowed = EMERGENCY_STATUS_TRANSITIONS[current] || [];
    if (!allowed.includes(next)) {
      throw httpError(`Invalid emergency status transition from ${current} to ${next}.`, 400);
    }
  }

  // Cap a comma-separated enum filter to known values. A single scalar still
  // works (leaf-compatible with the Emergency Feed), a list maps to $in, and a
  // filter containing an unknown token is rejected instead of silently widening.
  _coerceEnumList(value, allowedValues, label) {
    if (value === undefined || value === null || value === '') return undefined;
    const raw = Array.isArray(value) ? value : String(value).split(',').map((s) => s.trim()).filter(Boolean);
    if (raw.length === 0) return undefined;
    const normalized = raw.filter((token) => allowedValues.includes(token));
    if (normalized.length !== raw.length) {
      throw httpError(`Invalid ${label} filter value.`, 400);
    }
    return { $in: normalized };
  }

  // Responder-oriented journey summary for an event the caller can already
  // view. Deliberately minimal: no userId, no check-in history, no start
  // coordinates and no emergency refs — only the operational fields a responder
  // needs for the current safety workflow, of which the single most recent
  // known location (never the full history).
  /**
   * The journey facts a responder needs to act on an alert.
   *
   * Everything here is scoped to what the event already authorises: this is
   * reached only through an event the viewer is allowed to see, and it never
   * includes the journey owner id, the full check-in history, or the journey's
   * starting coordinates. The vehicle registration number is included only for
   * a viewer who is already cleared to see the event's location.
   */
  // The most recent check-in that actually carries a position. One rule, used by
  // every caller, so "last known position" can never mean two different things.
  _lastCheckInPosition(checkIns) {
    const list = Array.isArray(checkIns) ? checkIns : [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const entry = list[i];
      if (entry && _validLat(entry.lat) && _validLng(entry.lng)) {
        return {
          lat: entry.lat,
          lng: entry.lng,
          // Carried through so a reader can see the fix was coarse rather than
          // being handed a rounded-looking precise point.
          accuracy: entry.accuracy !== undefined && entry.accuracy !== null ? entry.accuracy : null,
          address: entry.address || null,
          capturedAt: entry.capturedAt || entry.at || null,
          recordedAt: entry.at || null,
        };
      }
    }
    return null;
  }

  _serializeJourney(journey, opts = {}) {
    if (!journey) return null;
    const now = opts.now || new Date();
    const attention = this._journeyAttention(journey, now);
    const checkIns = Array.isArray(journey.checkIns) ? journey.checkIns : [];
    const lastLocation = this._lastCheckInPosition(checkIns);
    return {
      journeyId: journey.journeyId,
      status: journey.status,
      destination: journey.destination || null,
      vehicleType: journey.vehicleType || null,
      // Withheld unless the viewer may already see the alert's location.
      vehicleNumber: opts.revealVehicleNumber ? journey.vehicleNumber || null : null,
      locationMode: journey.locationMode || null,
      destinationMode: journey.destinationLocation && journey.destinationLocation.mode
        ? journey.destinationLocation.mode
        : null,
      unsafeReasonCategory: journey.unsafeReasonCategory || null,
      unsafeReason: journey.unsafeReason || null,
      unsafeDetails: journey.unsafeDetails || null,
      unsafeAt: journey.unsafeAt || null,
      expectedArrivalAt: journey.expectedArrivalAt || null,
      startedAt: journey.startedAt || null,
      completedAt: journey.completedAt || null,
      delayedAt: journey.delayedAt || null,
      delayMinutes: journey.delayMinutes || null,
      abortedReason: journey.abortedReason || null,
      // Attention tier. Derived from the journey's own clock, never stored as
      // a judgement, and never an emergency classification.
      attentionLevel: attention.attentionLevel,
      isOverdue: attention.isOverdue,
      overdueMinutes: attention.overdueMinutes,
      overdueAt: journey.overdueAt || null,
      attentionReason: attention.attentionReason,
      graceEndsAt: attention.graceEndsAt,
      delayThresholdMinutes: journey.delayThresholdMinutes || 10,
      attentionAcknowledgedAt: journey.attentionAcknowledgedAt || null,
      attentionEscalatedAt: journey.attentionEscalatedAt || null,
      attentionNote: journey.attentionNote || null,
      lastCheckInAt: journey.lastCheckInAt || null,
      // A count and a time reveal nothing about where she is, so they stay.
      checkInCount: checkIns.length,
      // Her last known position is location data, so it is withheld from anyone
      // not already cleared for the alert's location — the same gate as the
      // registration number. Being allowed to READ an event is not the same
      // permission as being allowed to see where she is.
      lastLocation: opts.revealLocation ? lastLocation : null,
    };
  }

  // One batched query resolves every journey linked to a set of already-
  // authorized events. The returned map (event id -> journey summaries) is the
  // ONLY way journey data reaches a responder: via an event they are authorized
  // to view. There is no direct responder journey browse endpoint.
  async _journeySummaries(events, viewer) {
    const map = new Map();
    const ids = new Set();
    (events || []).forEach((e) => {
      if (e && Array.isArray(e.relatedJourneys)) {
        e.relatedJourneys.forEach((id) => { if (id) ids.add(String(id)); });
      }
    });
    if (ids.size === 0) return map;
    const journeys = await SafeJourney.find({ _id: { $in: Array.from(ids) } })
      // The field list has to name every field _serializeJourney reads. A field
      // that is read but not selected is silently always undefined, which is
      // how the unsafe reason category ended up reaching responders as null.
      .select('journeyId status destination vehicleType vehicleNumber locationMode destinationLocation unsafeReason unsafeReasonCategory unsafeDetails unsafeAt expectedArrivalAt estimatedDurationMin startedAt completedAt overdueAt delayedAt delayMinutes delayThresholdMinutes attentionAcknowledgedAt attentionEscalatedAt attentionNote abortedReason lastCheckInAt checkIns');
    const byId = new Map(journeys.map((j) => [String(j._id), j]));
    (events || []).forEach((e) => {
      if (e && Array.isArray(e.relatedJourneys) && e._id) {
        // A registration number and a last known position are both location
        // data: disclosed only to someone already cleared to see where she is.
        const revealLocation = this._maySeeLocation(viewer, e);
        const list = e.relatedJourneys
          .map((id) => byId.get(String(id)))
          .filter(Boolean)
          .map((j) => this._serializeJourney(j, { revealVehicleNumber: revealLocation, revealLocation }));
        map.set(String(e._id), list);
      }
    });
    return map;
  }

  // Unauthorized access attempts are audited fire-and-forget (never awaited so
  // the audit write cannot change the control flow of the denied request).
  _logUnauthorized(user, req, detail) {
    try {
      auditService.logNoWait(
        SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT,
        user && user.id ? user.id : null,
        'EmergencyEvent',
        null,
        { detail },
        req
      );
    } catch (error) {
      // Auditing must never mask the original denial.
    }
  }

  /* ------------------------------------------------------------------ *
   *  Serialization (privacy-aware)
   * ---------------------------------------------------------------- */

  _serializeEvent(event, user, { locationGranted = false, fullReporter = false, journeySummaries } = {}) {
    const reporter = event.reportedBy || {};
    const isAnonymous = Boolean(event.anonymousReport && event.anonymousReport.isAnonymous);
    const isOwner = this.isOwner(user, event);
    const revealReporter = !isAnonymous || isOwner || fullReporter;
    // A report the woman marked location-restricted keeps its coordinates on
    // the record (she may still want her own copy, and the audit trail must
    // stay truthful) but it is never disclosed to anybody else. The reporter's
    // own choice outranks responder convenience and outranks EMERGENCY_VIEW /
    // EMERGENCY_MANAGE, which is why this is applied here at the single
    // disclosure point rather than only in shareLocation().
    const locationRestricted = Boolean(event.privacy && event.privacy.locationRestricted);
    const revealLocation = isOwner || (!locationRestricted && (locationGranted || this._maySeeLocation(user, event)));

    return {
      _id: event._id,
      eventId: event.eventId,
      type: event.type,
      status: event.status,
      priority: event.priority,
      description: event.description || null,
      source: event.source || null,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      reportedBy: revealReporter ? (reporter._id ? { id: reporter._id, name: reporter.name, email: reporter.email, role: reporter.role } : reporter) : { anonymized: true },
      location: event.locationShared && revealLocation ? { lat: event.location && event.location.lat, lng: event.location && event.location.lng, accuracy: event.location && event.location.accuracy, address: event.location && event.location.address, capturedAt: event.location && event.location.capturedAt } : null,
      locationShared: Boolean(event.locationShared),
      locationSharedAt: event.locationSharedAt || null,
      timer: {
        windowMinutes: event.timerWindowMinutes,
        startedAt: event.timerStartedAt || null,
        expiresAt: event.timerExpiresAt || null,
        lastCheckInAt: event.lastCheckInAt || null,
        expectedCheckInAt: event.expectedCheckInAt || null,
      },
      responder: event.assignedResponder
        ? {
            id: event.assignedResponder,
            acknowledgedBy: event.acknowledgedBy || null,
            acknowledgedAt: event.acknowledgedAt || null,
          }
        : null,
      responderHistory: (event.responderHistory || []).map((r) => ({
        userId: r.userId,
        role: r.role,
        assignedAt: r.assignedAt,
        ackAt: r.ackAt,
      })),
      caseCreatedId: event.caseCreatedId || null,
      workflowInstanceId: event.workflowInstanceId || null,
      evidenceIds: event.evidenceIds || [],
      relatedJourneys: (event.relatedJourneys || []).map((j) => (j && j._id ? j._id : j)),
      journeys: journeySummaries ? journeySummaries.get(String(event._id)) || [] : [],
      aiAdvisory: event.aiAdvisory || null,
      aiPriorityApplied: Boolean(event.aiPriorityApplied),
      privacy: event.privacy || { locationRestricted: false },
      anonymous: isAnonymous,
      statusHistory: (event.statusHistory || []).map((h) => ({
        status: h.status,
        changedBy: h.changedBy || null,
        at: h.at,
        note: h.note || null,
      })),
      overrideHistory: (event.overrideHistory || []).map((o) => ({
        field: o.field,
        previousValue: o.previousValue,
        newValue: o.newValue,
        reason: o.reason,
        changedBy: o.changedBy || null,
        changedAt: o.changedAt,
      })),
      resolvedAt: event.resolvedAt || null,
      cancelledAt: event.cancelledAt || null,
      resolvedBy: event.resolvedBy || null,
    };
  }

  async _serializeEventFor(user, event, req) {
    const { locationGranted } = await this._assertCanViewEvent(user, event, req, { needLocation: true });
    const journeySummaries = await this._journeySummaries([event], user);
    return this._serializeEvent(event, user, { locationGranted, journeySummaries });
  }

  /* ------------------------------------------------------------------ *
   *  Orchestration: linking an investigation case (authorized only)
   * ---------------------------------------------------------------- */

  /**
   * Authorized response / oversight actors may explicitly link an existing
   * investigation case to an emergency event. This is the ONLY supported path
   * that binds a safety event to the case module — automatic creation from an
   * SOS / missed check-in is intentionally disabled (survivor-centric privacy).
   */
  async linkCase(eventId, caseId, user, req) {
    if (!this.isManageUser(user) && !this.isResponseUser(user)) {
      throw httpError('Insufficient permissions to link a case to an emergency.', 403);
    }
    const event = await this._getEventOr404(eventId);
    await this._assertCanViewEvent(user, event, req);
    if (!caseId || !mongoose.Types.ObjectId.isValid(String(caseId))) {
      throw httpError('A valid case is required.', 400);
    }
    const caseDoc = await Case.findById(caseId).lean();
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (!canViewCase(user, caseDoc)) {
      throw httpError('You do not have access to this case.', 403);
    }
    // `deleted` is a nested object ({ isDeleted, deletedAt, deletedBy, reason }),
    // so a bare truthiness test is true for EVERY case and would refuse to link
    // any case at all. Read the boolean, as caseAccess.js and workflow.service.js
    // already do.
    if (caseDoc.deleted && caseDoc.deleted.isDeleted) {
      throw httpError('Cannot link a deleted case.', 400);
    }

    event.caseCreatedId = caseDoc._id;
    await event.save();

    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CASE_CREATED,
      user.id,
      'Case',
      caseDoc._id,
      { caseNumber: caseDoc.caseNumber, emergencyEventId: event.eventId, caseType: caseDoc.type, method: 'explicit_link' },
      req
    );
    return this._serializeEvent(event, user, { locationGranted: this._maySeeLocation(user, event) });
  }

  /* ------------------------------------------------------------------ *
   *  Lazy evaluation (no background processes)
   * ---------------------------------------------------------------- */

  async _lazyEvaluateUser(user, req) {
    const changed = { journeysMissed: 0, timersEscalated: 0 };
    changed.journeysMissed += await this._evaluateMissedJourneys(user.id, req);
    changed.timersEscalated += await this._evaluateOwnerTimers(user.id, user, req);
    return changed;
  }

  async _evaluateMissedJourneys(userId, req) {
    const now = new Date();
    const overdue = await SafeJourney.find({
      userId,
      status: {
        $in: [
          SAFE_JOURNEY_STATUSES.ACTIVE,
          SAFE_JOURNEY_STATUSES.ON_TRACK,
          SAFE_JOURNEY_STATUSES.DELAYED,
          SAFE_JOURNEY_STATUSES.CHECKED_IN,
        ],
      },
      nextCheckInAt: { $ne: null, $lt: now },
      emergencyEventId: null,
    }).select('_id journeyId destination');

    for (const journey of overdue) {
      const eventDoc = await EmergencyEvent.create({
        type: EMERGENCY_EVENT_TYPES.MISSED_CHECK_IN,
        status: EMERGENCY_EVENT_STATUSES.TRIGGERED,
        priority: EMERGENCY_PRIORITIES.HIGH,
        reportedBy: userId,
        description: 'A scheduled safety check-in was missed during a tracked journey.',
        source: 'SAFE_JOURNEY',
        timerWindowMinutes: 30,
        timerStartedAt: now,
        timerExpiresAt: new Date(now.getTime() + 30 * 60 * 1000),
        expectedCheckInAt: journey.nextCheckInAt,
      });
      journey.status = SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN;
      journey.emergencyEventId = eventDoc._id;
      await journey.save();
      eventDoc.relatedJourneys = [journey._id];
      await eventDoc.save();
      await auditService.log(
        SECURITY_EVENTS.MISSED_CHECK_IN,
        userId,
        'SafeJourney',
        journey._id,
        { journeyId: journey.journeyId, emergencyEventId: eventDoc.eventId },
        req
      );
      // A missed check-in raises a HIGH-priority emergency event but is NEVER
      // auto-converted into an investigation case (survivor-centric privacy).
      // Authorized response/oversight actors can link a case via linkCase().
    }
    return overdue.length;
  }

  async _evaluateOwnerTimers(userId, user, req) {
    const now = new Date();
    const events = await EmergencyEvent.find({
      reportedBy: userId,
      type: { $in: SOS_TYPES },
      status: { $in: TIMER_ESCALABLE_STATUSES },
      timerExpiresAt: { $ne: null, $lt: now },
    });
    let escalated = 0;
    for (const eventDoc of events) {
      this._assertTransition(eventDoc.status, EMERGENCY_EVENT_STATUSES.ESCALATED, req, user, 'timer expired');
      eventDoc.status = EMERGENCY_EVENT_STATUSES.ESCALATED;
      eventDoc.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.ESCALATED, changedBy: systemActor().id, at: now, note: 'Emergency timer expired without check-in.' });
      await eventDoc.save();
      await auditService.log(
        SECURITY_EVENTS.EMERGENCY_ESCALATED,
        userId,
        'EmergencyEvent',
        eventDoc._id,
        { eventId: eventDoc.eventId, reason: 'emergency_timer_expired' },
        req
      );
      escalated += 1;
    }
    return escalated;
  }

  async evaluateTimers(user, req) {
    if (this.isManageUser(user)) {
      const now = new Date();
      const moved = [];
      const events = await EmergencyEvent.find({
        status: { $in: TIMER_ESCALABLE_STATUSES },
        timerExpiresAt: { $ne: null, $lt: now },
      }).limit(200);
      for (const eventDoc of events) {
        this._assertTransition(eventDoc.status, EMERGENCY_EVENT_STATUSES.ESCALATED, req, user, 'timer expired');
        eventDoc.status = EMERGENCY_EVENT_STATUSES.ESCALATED;
        eventDoc.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.ESCALATED, changedBy: user.id, at: now, note: 'Emergency timer expired without check-in.' });
        await eventDoc.save();
        await auditService.log(
          SECURITY_EVENTS.EMERGENCY_ESCALATED,
          user.id,
          'EmergencyEvent',
          eventDoc._id,
          { eventId: eventDoc.eventId, reason: 'emergency_timer_expired' },
          req
        );
        moved.push(eventDoc.eventId);
      }
      return { moved };
    }
    const owner = await this._evaluateOwnerTimers(user.id, user, req);
    const journeys = await this._evaluateMissedJourneys(user.id, req);
    const activeJourneys = await SafeJourney.find({
      userId: user.id,
      emergencyEventId: null,
      status: { $in: [SAFE_JOURNEY_STATUSES.ACTIVE, SAFE_JOURNEY_STATUSES.ON_TRACK, SAFE_JOURNEY_STATUSES.DELAYED, SAFE_JOURNEY_STATUSES.CHECKED_IN] },
    }).select('_id journeyId expectedArrivalAt delayThresholdMinutes status delayedAt emergencyEventId nextCheckInAt');
    let delayed = 0;
    for (const journey of activeJourneys) {
      if (await this._evaluateJourneyDelay(journey, user, req)) delayed += 1;
    }
    return { movedEvents: owner, missedJourneys: journeys, delayedJourneys: delayed };
  }

  /* ------------------------------------------------------------------ *
   *  Trigger + core lifecycle
   * ---------------------------------------------------------------- */

  async triggerEvent(data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_TRIGGER)) {
      throw httpError('Insufficient permissions to raise an emergency. Contact support at your station if this is wrong.', 403);
    }
    const type = data.type || EMERGENCY_EVENT_TYPES.SOS;
    if (!Object.values(EMERGENCY_EVENT_TYPES).filter((t) => t !== EMERGENCY_EVENT_TYPES.MISSED_CHECK_IN && t !== EMERGENCY_EVENT_TYPES.TIMER_EXPIRED).includes(type)) {
      throw httpError('Invalid emergency type.', 400);
    }

    const now = new Date();
    const windowMinutes = Math.min(120, Math.max(5, parseInt(data.timerWindowMinutes, 10) || 30));
    const locationProvided = data.location && _validLat(data.location.lat) && _validLng(data.location.lng);
    const locationRestricted = Boolean(data.locationRestricted);
    // A restricted report never advertises a shared location, even when a real
    // fix was captured and the client asked for it to be attached. Storing the
    // coordinates is fine (the woman keeps her own copy); claiming they were
    // shared would be a lie the responder UI would then render as truth.
    const shareLocation = Boolean(data.shareLocation && locationProvided && !locationRestricted);

    // Server-side duplicate protection: an authenticated survivor can only have
    // ONE open SOS-family alert at a time (TRIGGERED/CONFIRMED/ACKNOWLEDGED/
    // RESPONDING/ESCALATED). Rapid re-presses of the SOS button or scripted
    // replay must never stack duplicate active alerts. The frontend's
    // "already have an active SOS" banner is a UX hint only; the guarantee is
    // enforced here, on the server.
    if (SOS_TYPES.includes(type)) {
      const openSos = await EmergencyEvent.findOne({
        reportedBy: user.id,
        type: { $in: SOS_TYPES },
        status: { $in: ACTIVE_EVENT_STATUSES },
      });
      if (openSos) {
        throw httpError(
          `You already have an active SOS (${openSos.status}). Mark it safe or cancel it before raising another.`,
          409
        );
      }
    }

    // Optional journey association: only journeys owned by the authenticated
    // user can be linked (SafeJourney.find is filtered by userId, never by a
    // client-supplied owner). Repeated SOS clicks therefore reuse the existing
    // per-journey emergencyEventId guard rather than stacking duplicates.
    let relatedJourneys;
    if (Array.isArray(data.relatedJourneys) && data.relatedJourneys.length) {
      const requested = data.relatedJourneys.filter((id) => typeof id === 'string' && id).slice(0, 10);
      const owned = requested.length
        ? await SafeJourney.find({ userId: user.id, journeyId: { $in: requested } }).select('_id')
        : [];
      if (owned.length) relatedJourneys = owned.map((j) => j._id);
    }

    const eventDoc = await EmergencyEvent.create({
      type,
      status: EMERGENCY_EVENT_STATUSES.TRIGGERED,
      priority: EMERGENCY_PRIORITIES.MEDIUM,
      reportedBy: user.id,
      description: data.description ? String(data.description).slice(0, 5000) : undefined,
      source: data.source ? String(data.source).slice(0, 200) : undefined,
      location: locationProvided
        ? {
            lat: data.location.lat,
            lng: data.location.lng,
            accuracy: typeof data.location.accuracy === 'number' ? data.location.accuracy : undefined,
            address: data.location.address ? String(data.location.address).slice(0, 300) : undefined,
            capturedAt: now,
          }
        : undefined,
      locationShared: shareLocation,
      locationSharedAt: shareLocation ? now : undefined,
      timerStartedAt: now,
      timerExpiresAt: new Date(now.getTime() + windowMinutes * 60 * 1000),
      timerWindowMinutes: windowMinutes,
      privacy: { locationRestricted },
      anonymousReport: { isAnonymous: Boolean(data.anonymous) },
      ...(relatedJourneys ? { relatedJourneys } : {}),
    });

    eventDoc.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.TRIGGERED, changedBy: user.id, at: now, note: 'raised' });
    await eventDoc.save();

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexEmergency(eventDoc).catch(() => {});

    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CREATED,
      user.id,
      'EmergencyEvent',
      eventDoc._id,
      { eventId: eventDoc.eventId, type, locationShared: shareLocation, anonymous: Boolean(data.anonymous) },
      req
    );
    if (TRIGGER_AUDIT_EVENT[type]) {
      await auditService.log(
        TRIGGER_AUDIT_EVENT[type],
        user.id,
        'EmergencyEvent',
        eventDoc._id,
        { eventId: eventDoc.eventId, type },
        req
      );
    }
    if (shareLocation) {
      await auditService.log(
        SECURITY_EVENTS.LOCATION_SHARED,
        user.id,
        'EmergencyEvent',
        eventDoc._id,
        { eventId: eventDoc.eventId },
        req
      );
    }

    // Per the Women Safety business rules, an SOS / safety event must NEVER
    // become an investigation case automatically. Investigation cases are only
    // created or linked by an authorized process (see linkCase()).
    await this._generateAdvisory(eventDoc, user, req);
    return this._serializeEvent(eventDoc, user, { locationGranted: true });
  }

  async getEvent(eventId, user, req) {
    // Two deliberate paths, and the order matters in both directions.
    //
    // A caller WITHOUT EMERGENCY_VIEW can only ever be looking at her own event
    // (EMERGENCY_VIEW is the responder's response board, and a WOMEN_USER no
    // longer holds it). So her query is scoped to her own id at the database:
    // she can read her own SOS, which she must be able to do after raising it,
    // and she can never use this endpoint to probe whether someone else's event
    // id exists, because the query simply cannot select it. The old code ran an
    // EMERGENCY_VIEW pre-check in front of an unscoped fetch, which refused her
    // from her own SOS; simply deleting that pre-check would have been worse,
    // because it would have left the fetch unscoped and turned the endpoint into
    // an existence oracle with a database round-trip on the denied path.
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_VIEW)) {
      const own = await this._getOwnEventOr404(eventId, user, req);
      // No responder-view audits: she is not an observer of this record, and
      // viewing her own safety must not look like an access event to her.
      return this._serializeEvent(own, user, { locationGranted: true });
    }

    const event = await this._getEventOr404(eventId);
    const canViewLocation = this._maySeeLocation(user, event);
    const { locationGranted } = await this._assertCanViewEvent(user, event, req, { needLocation: canViewLocation });
    const nonOwner = !this.isOwner(user, event);
    if (nonOwner) {
      await auditService.log(
        SECURITY_EVENTS.EMERGENCY_VIEWED,
        user.id,
        'EmergencyEvent',
        event._id,
        { eventId: event.eventId },
        req
      );
    }
    if (locationGranted && event.locationShared && nonOwner) {
      await auditService.log(
        SECURITY_EVENTS.LOCATION_ACCESSED,
        user.id,
        'EmergencyEvent',
        event._id,
        { eventId: event.eventId },
        req
      );
    }
    const journeySummaries = await this._journeySummaries([event], user);
    if (nonOwner && journeySummaries.get(String(event._id))?.length) {
      await auditService.log(
        SECURITY_EVENTS.JOURNEY_VIEWED,
        user.id,
        'EmergencyEvent',
        event._id,
        { eventId: event.eventId, journeyCount: journeySummaries.get(String(event._id)).length },
        req
      );
    }
    return this._serializeEvent(event, user, { locationGranted, journeySummaries });
  }

  async listEvents(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_VIEW)) {
      this._logUnauthorized(user, req, 'list emergency events denied (missing EMERGENCY_VIEW)');
      throw httpError('Insufficient permissions to view emergency reports.', 403);
    }
    await this._lazyEvaluateUser(user, req);

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const query = {};

    const isOwner = !this.isManageUser(user) && this._isOwnerScoped(user);
    if (isOwner) query.reportedBy = user.id;

    const statusFilter = this._coerceEnumList(filters.status, Object.values(EMERGENCY_EVENT_STATUSES), 'status');
    const typeFilter = this._coerceEnumList(filters.type, Object.values(EMERGENCY_EVENT_TYPES).filter((t) => t !== EMERGENCY_EVENT_TYPES.MISSED_CHECK_IN && t !== EMERGENCY_EVENT_TYPES.TIMER_EXPIRED), 'type');
    if (statusFilter) query.status = statusFilter;
    if (typeFilter) query.type = typeFilter;

    const [raw, total] = await Promise.all([
      EmergencyEvent.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('reportedBy', 'name email role'),
      EmergencyEvent.countDocuments(query),
    ]);

    const journeySummaries = await this._journeySummaries(raw, user);
    const events = raw.map((e) => this._serializeEvent(e, user, { locationGranted: this._maySeeLocation(user, e), journeySummaries }));
    return { events, total, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  }

  /**
   * The caller's OWN emergency events, for her own history and for the "you
   * already have an open SOS" check on the SOS screen.
   *
   * This exists because the responder feed (listEvents) is deliberately closed
   * to a woman, which left the women's SOS screen calling a route that answers
   * 403 for her: the one surface that most needs to know "you already raised an
   * SOS" was the one surface that could never find out.
   *
   * Ownership is `reportedBy: user.id` in the query itself, not a filter applied
   * after the rows are read, so there is no code path in which another woman's
   * event is loaded and then discarded. A non-owner-scoped caller is refused
   * outright: this route is a personal endpoint, not a looser responder feed.
   */
  async listMyEvents(user, pagination = {}, req) {
    if (!user || !user.id) throw httpError('Authentication required.', 401);
    if (!this._isOwnerScoped(user)) {
      this._logUnauthorized(user, req, 'list own emergency events denied (not owner-scoped)');
      throw httpError('You can only view your own emergency reports.', 403);
    }

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const query = { reportedBy: user.id };

    const [raw, total] = await Promise.all([
      EmergencyEvent.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('reportedBy', 'name email role'),
      EmergencyEvent.countDocuments(query),
    ]);

    const journeySummaries = await this._journeySummaries(raw, user);
    // locationGranted is deliberately the same predicate the single-event read
    // uses: the owner sees her own position only where locationShared is true,
    // so a restricted or stopped-sharing report still discloses nothing here.
    const events = raw.map((e) => this._serializeEvent(e, user, { locationGranted: this._maySeeLocation(user, e), journeySummaries }));
    return { events, total, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  }

  async respondEvent(eventId, user, req) {
    if (!this.isResponseUser(user) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, `respond to emergency ${String(eventId)} denied (missing EMERGENCY_RESPOND)`);
      throw httpError('Insufficient permissions to start an emergency response.', 403);
    }
    const event = await this._getEventOr404(eventId);
    this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.RESPONDING, req, user, 'respond');
    event.status = EMERGENCY_EVENT_STATUSES.RESPONDING;
    if (!event.assignedResponder) event.assignedResponder = user.id;
    event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.RESPONDING, changedBy: user.id, note: 'Response started by responder' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_RESPONSE_STARTED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async acknowledgeEvent(eventId, user, req) {
    if (!this.isResponseUser(user) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, `acknowledge emergency ${String(eventId)} denied (missing EMERGENCY_RESPOND)`);
      throw httpError('Insufficient permissions to respond to emergencies.', 403);
    }
    const event = await this._getEventOr404(eventId);
    this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.ACKNOWLEDGED, req, user, 'acknowledge');
    event.status = EMERGENCY_EVENT_STATUSES.ACKNOWLEDGED;
    if (!event.assignedResponder) event.assignedResponder = user.id;
    event.acknowledgedBy = user.id;
    event.acknowledgedAt = new Date();
    event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.ACKNOWLEDGED, changedBy: user.id, note: 'Acknowledged by responder' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_ACKNOWLEDGED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async assignResponder(eventId, responderId, user, req) {
    if (!this.isManageUser(user)) {
      this._logUnauthorized(user, req, `assign responder to emergency ${String(eventId)} denied (missing EMERGENCY_MANAGE)`);
      throw httpError('Insufficient permissions to assign responders.', 403);
    }
    if (!responderId || !mongoose.Types.ObjectId.isValid(String(responderId))) {
      throw httpError('A valid responder is required.', 400);
    }
    const responder = await User.findById(responderId).select('name role isActive permissions');
    if (!responder || !responder.isActive) throw httpError('Responder not found or inactive.', 404);
    const allowedRoles = [ROLES.SAFETY_RESPONDER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER, ROLES.SUPER_ADMIN];
    if (!allowedRoles.includes(responder.role)) {
      throw httpError('Selected user is not an authorized safety responder.', 400);
    }

    const event = await this._getEventOr404(eventId);
    const previous = event.assignedResponder || null;
    event.assignedResponder = responder._id;
    event.status = ACTIVE_EVENT_STATUSES.includes(event.status) ? event.status : EMERGENCY_EVENT_STATUSES.RESPONDING;
    if (!event.responderHistory.some((r) => String(r.userId) === String(responder._id))) {
      event.responderHistory.push({ userId: responder._id, role: responder.role, assignedAt: new Date(), note: 'Assigned by supervisor' });
    }
    event.statusHistory.push({ status: event.status, changedBy: user.id, note: 'Responder assigned' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_ASSIGNED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId, responderId: responder._id, previousResponderId: previous },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async escalateEvent(eventId, reason, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isResponseUser(user) && !this.isManageUser(user) && !this.isOwner(user, event)) {
      this._logUnauthorized(user, req, `escalate emergency ${String(eventId)} denied (missing EMERGENCY_RESPOND)`);
      throw httpError('Insufficient permissions to escalate.', 403);
    }
    this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.ESCALATED, req, user, 'escalate');
    event.status = EMERGENCY_EVENT_STATUSES.ESCALATED;
    event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.ESCALATED, changedBy: user.id, note: reason || 'Escalated by responder' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_ESCALATED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId, reason: reason || null },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async markSafe(eventId, user, req) {
    return this._setStatus(eventId, EMERGENCY_EVENT_STATUSES.SAFE, user, req, 'The person confirmed they are safe.');
  }

  async resolveEvent(eventId, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isManageUser(user)) {
      this._logUnauthorized(user, req, `resolve emergency ${String(eventId)} denied (missing EMERGENCY_MANAGE)`);
      throw httpError('Insufficient permissions to resolve emergencies.', 403);
    }
    this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.RESOLVED, req, user, 'resolve');
    event.status = EMERGENCY_EVENT_STATUSES.RESOLVED;
    event.resolvedBy = user.id;
    event.resolvedAt = new Date();
    event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.RESOLVED, changedBy: user.id, note: 'Resolution complete' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_RESOLVED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async cancelEvent(eventId, reason, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isOwner(user, event) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, `cancel emergency ${String(eventId)} denied (not owner/manage)`);
      throw httpError('You do not have permission to cancel this emergency event.', 403);
    }
    this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.CANCELLED, req, user, 'cancel');
    event.status = EMERGENCY_EVENT_STATUSES.CANCELLED;
    event.cancelledAt = new Date();
    event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.CANCELLED, changedBy: user.id, note: reason || 'Cancelled' });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CANCELLED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId, reason: reason || null },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async _setStatus(eventId, nextStatus, user, req, note) {
    const event = await this._getEventOr404(eventId);
    if (!this.isOwner(user, event) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, `update emergency ${String(eventId)} status denied (not owner/manage)`);
      throw httpError('You do not have permission to update this emergency event.', 403);
    }
    this._assertTransition(event.status, nextStatus, req, user, 'status-change');
    event.status = nextStatus;
    event.statusHistory.push({ status: nextStatus, changedBy: user.id, note });
    if (nextStatus === EMERGENCY_EVENT_STATUSES.SAFE) {
      event.timerExpiresAt = null;
    }
    await event.save();
    if (nextStatus === EMERGENCY_EVENT_STATUSES.SAFE) {
      await auditService.log(
        SECURITY_EVENTS.EMERGENCY_MARKED_SAFE,
        user.id,
        'EmergencyEvent',
        event._id,
        { eventId: event.eventId },
        req
      );
    }
    return this._serializeEventFor(user, event, req);
  }

  /* ------------------------------------------------------------------ *
   *  Location
   * ---------------------------------------------------------------- */

  async shareLocation(eventId, location, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isOwner(user, event)) throw httpError('Only the reporter can share their location.', 403);
    if (event.privacy && event.privacy.locationRestricted) {
      throw httpError('Location sharing is disabled on this report for privacy reasons.', 403);
    }
    const lat = Number(location && location.lat);
    const lng = Number(location && location.lng);
    // The service boundary enforces the same finite/range rules as the HTTP
    // validator: Infinity, NaN and out-of-geographic-range values must never
    // reach storage (see _validLat/_validLng header contract).
    if (!_validLat(lat) || !_validLng(lng)) {
      throw httpError('Valid latitude and longitude are required within geographic bounds.', 400);
    }
    const prevLocation = event.location || {};
    const accuracy = location && location.accuracy !== undefined ? Number(location.accuracy) : prevLocation.accuracy;
    event.location = { lat, lng, accuracy: Number.isFinite(Number(accuracy)) ? accuracy : undefined, address: location.address ? String(location.address).slice(0, 300) : prevLocation.address, capturedAt: new Date() };
    event.locationShared = true;
    event.locationSharedAt = new Date();
    event.locationStoppedAt = null;
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.LOCATION_SHARED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async stopLocationShare(eventId, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isOwner(user, event)) throw httpError('Only the reporter can stop location sharing.', 403);
    event.locationShared = false;
    event.locationStoppedAt = new Date();
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.LOCATION_STOPPED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  /* ------------------------------------------------------------------ *
   *  "Are you safe?" check
   * ---------------------------------------------------------------- */

  async areYouSafe(eventId, response, user, req) {
    const event = await this._getEventOr404(eventId);
    if (!this.isOwner(user, event)) throw httpError('Only the reporter can answer the safety check.', 403);
    if (event.status === EMERGENCY_EVENT_STATUSES.CANCELLED || event.status === EMERGENCY_EVENT_STATUSES.RESOLVED) {
      throw httpError('This event is already closed.', 400);
    }
    if (response === 'SAFE') {
      const transitioningToSafe = event.status !== EMERGENCY_EVENT_STATUSES.SAFE;
      if (transitioningToSafe) {
        this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.SAFE, req, user, 'safe');
        event.status = EMERGENCY_EVENT_STATUSES.SAFE;
        event.timerExpiresAt = null;
        event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.SAFE, changedBy: user.id, note: 'Reporter confirmed they are safe.' });
      }
      await event.save();
      if (transitioningToSafe) {
        await auditService.log(
          SECURITY_EVENTS.EMERGENCY_MARKED_SAFE,
          user.id,
          'EmergencyEvent',
          event._id,
          { eventId: event.eventId, via: 'are_you_safe' },
          req
        );
      }
    } else if (response === 'NEED_HELP') {
      if (event.status !== EMERGENCY_EVENT_STATUSES.ESCALATED && event.status !== EMERGENCY_EVENT_STATUSES.RESPONDING) {
        this._assertTransition(event.status, EMERGENCY_EVENT_STATUSES.ESCALATED, req, user, 'need-help');
        event.status = EMERGENCY_EVENT_STATUSES.ESCALATED;
        event.statusHistory.push({ status: EMERGENCY_EVENT_STATUSES.ESCALATED, changedBy: user.id, note: 'Reporter indicated they still need help.' });
        await event.save();
        await auditService.log(
          SECURITY_EVENTS.EMERGENCY_ESCALATED,
          user.id,
          'EmergencyEvent',
          event._id,
          { eventId: event.eventId, reason: 'are_you_safe_need_help' },
          req
        );
      }
    } else {
      throw httpError('response must be SAFE or NEED_HELP.', 400);
    }
    return this._serializeEventFor(user, event, req);
  }

  /* ------------------------------------------------------------------ *
   *  AI advisory + human override
   * ---------------------------------------------------------------- */

  _generateAdvisoryText(event) {
    const text = `${event.type} ${event.description || ''} ${event.source || ''}`.toLowerCase();
    const signals = [
      { word: 'helpless', label: 'Possible risk signal — reporter states feeling helpless', weight: 0.7 },
      { word: 'scared', label: 'Possible risk signal — reporter reports fear', weight: 0.65 },
      { word: 'threatened', label: 'Possible risk signal — report of threats', weight: 0.75 },
      { word: 'harass', label: 'Potential indicator — repeated harassment reported', weight: 0.6 },
      { word: 'stalk', label: 'Potential indicator — stalking reported', weight: 0.75 },
      { word: 'kidnap', label: 'Potential indicator — abduction reported', weight: 0.9 },
      { word: 'assault', label: 'Potential indicator — assault reported', weight: 0.9 },
      { word: 'gun', label: 'Potential indicator — weapon reported', weight: 0.9 },
      { word: 'knife', label: 'Potential indicator — weapon reported', weight: 0.85 },
      { word: 'abuse', label: 'Potential indicator — abuse reported', weight: 0.65 },
      { word: 'emergency', label: 'Potential indicator — reporter uses the word "emergency"', weight: 0.5 },
      { word: 'danger', label: 'Potential indicator — reported state of danger', weight: 0.7 },
    ];
    const hits = signals.filter((s) => text.includes(s.word));
    const confidence = hits.length
      ? Math.min(0.95, (0.35 + hits.reduce((sum, h) => sum + h.weight, 0)) / (1 + hits.length))
      : 0.25;
    let recommended = EMERGENCY_PRIORITIES.MEDIUM;
    if (hits.some((h) => h.weight >= 0.85)) recommended = EMERGENCY_PRIORITIES.CRITICAL;
    else if (hits.some((h) => h.weight >= 0.7)) recommended = EMERGENCY_PRIORITIES.HIGH;

    // The analysis ALWAYS carries the cautionary board — the AI never asserts
    // guilt, only "Potential indicator"/"Possible risk signal"/"Requires human
    // review", and every recommendation stays advisory.
    const summary = hits.length
      ? `Found ${hits.length} signal(s) in the reporter's account. ${hits[0].label}. This is advisory only.`
      : "No strong risk signals detected in the reporter's account. This remains a human decision.";
    const analysis = [
      ...(hits.length ? hits.map((h) => h.label) : ["No strong risk signals detected in the reporter's account."]),
      summary,
      'Requires human review.',
      'This assessment is advisory, not investigative.',
    ].join(' ');

    return {
      model: 'EMERGENCY_ADVISORY-RULE-V1',
      confidence: Number(confidence.toFixed(2)),
      recommendedPriority: recommended,
      indicators: hits.map((h) => h.label),
      analysis,
    };
  }

  async _generateAdvisory(eventDoc, user, req) {
    const advisory = this._generateAdvisoryText(eventDoc);
    const isChanged = JSON.stringify({ model: advisory.model, confidence: advisory.confidence, recommendedPriority: advisory.recommendedPriority }) !== JSON.stringify({ model: eventDoc.aiAdvisory && eventDoc.aiAdvisory.model, confidence: eventDoc.aiAdvisory && eventDoc.aiAdvisory.confidence, recommendedPriority: eventDoc.aiAdvisory && eventDoc.aiAdvisory.recommendedPriority });
    eventDoc.aiAdvisory = { model: advisory.model, analysis: advisory.analysis, indicators: advisory.indicators, confidence: advisory.confidence, recommendedPriority: advisory.recommendedPriority, generatedAt: new Date() };
    await eventDoc.save();
    await auditService.log(
      SECURITY_EVENTS.AI_EMERGENCY_ANALYSIS,
      user.id,
      'EmergencyEvent',
      eventDoc._id,
      { eventId: eventDoc.eventId, model: advisory.model, confidence: advisory.confidence, recommendedPriority: advisory.recommendedPriority, isChanged },
      req
    );
    return advisory;
  }

  async generateAdvisory(eventId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_ANALYZE)) {
      throw httpError('Insufficient permissions to run emergency analysis.', 403);
    }
    const event = await this._getEventOr404(eventId);
    const advisory = await this._generateAdvisory(event, user, req);
    return this._serializeEventFor(user, event, req);
  }

  async applyPriorityOverride(eventId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_MANAGE)) {
      throw httpError('Insufficient permissions to override emergency priority.', 403);
    }
    const event = await this._getEventOr404(eventId);
    const requested = data.priority;
    if (!Object.values(EMERGENCY_PRIORITIES).includes(requested)) {
      throw httpError('Invalid priority.', 400);
    }
    const previous = event.priority;
    if (previous === requested) throw httpError('Priority is unchanged.', 400);
    event.priority = requested;
    if (!event.overrideHistory) event.overrideHistory = [];
    event.overrideHistory.push({ field: 'priority', previousValue: previous, newValue: requested, reason: data.reason ? String(data.reason).slice(0, 500) : null, changedBy: user.id });
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.SAFETY_OVERRIDE,
      user.id,
      'EmergencyEvent',
      event._id,
      {
        eventId: event.eventId,
        field: 'priority',
        previousValue: previous,
        newValue: requested,
        aiSuggested: event.aiAdvisory ? event.aiAdvisory.recommendedPriority : null,
        reason: data.reason || null,
      },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  /* ------------------------------------------------------------------ *
   *  Evidence (reuses the existing Evidence module + chain of custody)
   * ---------------------------------------------------------------- */

  async addEvidence(eventId, user, req, data, file) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_CREATE)) {
      throw httpError('Insufficient permissions to register evidence.', 403);
    }
    const event = await this._getEventOr404(eventId);
    await this._assertCanViewEvent(user, event, req);
    if (!event.caseCreatedId) {
      throw httpError('No linked case exists; create a case for this emergency first.', 409);
    }
    const evidence = await evidenceService.registerEvidence(
      { caseId: event.caseCreatedId, title: data.title, description: data.description, evidenceType: data.evidenceType || 'SCREENSHOT', sensitivity: data.sensitivity || SENSITIVITY_LEVELS.NORMAL, tags: ['emergency'] },
      file,
      user,
      req
    );
    const evidenceId = evidence._id || (evidence.data && evidence.data._id);
    if (!event.evidenceIds.includes(evidenceId)) event.evidenceIds.push(evidenceId);
    await event.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_EVIDENCE_CREATED,
      user.id,
      'EmergencyEvent',
      event._id,
      { eventId: event.eventId, evidenceNumber: evidence.evidenceNumber || (evidence.data && evidence.data.evidenceNumber) },
      req
    );
    return this._serializeEventFor(user, event, req);
  }

  async listEvidence(eventId, user, req) {
    const event = await this._getEventOr404(eventId);
    await this._assertCanViewEvent(user, event, req);
    const list = await Evidence.find({ _id: { $in: event.evidenceIds } }).select('evidenceNumber title evidenceType originalFileName fileSize fileHash sensitivity status').lean();
    if (list.length > 0) {
      await auditService.log(
        SECURITY_EVENTS.EMERGENCY_EVIDENCE_ACCESSED,
        user.id,
        'EmergencyEvent',
        event._id,
        { eventId: event.eventId, evidenceCount: list.length },
        req
      );
    }
    return list;
  }

  /* ------------------------------------------------------------------ *
   *  Emergency contacts
   * ---------------------------------------------------------------- */

  // Validate and normalize a contact phone number. Accepts the common
  // international formats (optional leading '+', digits separated by spaces,
  // dashes, parentheses or dots) and stores a clean E.164-style value. Rejects
  // anything that cannot be a real personal phone number.
  _normalizePhone(raw) {
    const rawStr = typeof raw === 'string' ? raw.trim() : '';
    if (!rawStr || rawStr.length > 40) return null;
    if (!/^[0-9+\s()\-.]+$/.test(rawStr)) return null;
    const normalized = rawStr.replace(/[\s()\-.]+/g, '');
    if (!/^\+?\d{7,15}$/.test(normalized)) return null;
    return normalized;
  }

  async listContacts(user, req) {
    const contacts = await EmergencyContact.find({ userId: user.id }).sort({ isPrimary: -1, createdAt: -1 });
    return contacts.map((c) => c.toObject());
  }

  async createContact(data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_CONTACTS_MANAGE)) {
      throw httpError('Insufficient permissions to manage emergency contacts.', 403);
    }
    const name = String(data.name || '').trim();
    const phone = this._normalizePhone(data.phone);
    if (!name || !phone) throw httpError('A valid name and phone number are required.', 400);
    if (data.isPrimary) await EmergencyContact.updateMany({ userId: user.id, isPrimary: true }, { $set: { isPrimary: false } });
    const contact = await EmergencyContact.create({
      userId: user.id,
      name,
      phone,
      relationship: data.relationship ? String(data.relationship).slice(0, 100) : undefined,
      email: data.email ? String(data.email).slice(0, 254) : undefined,
      isPrimary: Boolean(data.isPrimary),
      consentToShareInEmergency: Boolean(data.consentToShareInEmergency),
    });
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CONTACT_ADDED,
      user.id,
      'EmergencyContact',
      contact._id,
      { contactId: contact.contactId, name },
      req
    );
    return contact.toObject();
  }

  async updateContact(contactId, data, user, req) {
    const contact = await EmergencyContact.findOne({ contactId });
    if (!contact) throw httpError('Contact not found.', 404);
    if (String(contact.userId) !== String(user.id)) throw httpError('You do not have access to this contact.', 403);
    const previousName = contact.name;
    if (data.isPrimary) await EmergencyContact.updateMany({ userId: user.id, isPrimary: true, _id: { $ne: contact._id } }, { $set: { isPrimary: false } });
    if (data.name !== undefined) contact.name = String(data.name).trim();
    if (data.phone !== undefined) {
      const phone = this._normalizePhone(data.phone);
      if (!phone) throw httpError('A valid phone number is required.', 400);
      contact.phone = phone;
    }
    if (data.relationship !== undefined) contact.relationship = String(data.relationship).slice(0, 100);
    if (data.email !== undefined) contact.email = String(data.email).slice(0, 254);
    if (data.isPrimary !== undefined) contact.isPrimary = Boolean(data.isPrimary);
    if (data.consentToShareInEmergency !== undefined) contact.consentToShareInEmergency = Boolean(data.consentToShareInEmergency);
    await contact.save();
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CONTACT_UPDATED,
      user.id,
      'EmergencyContact',
      contact._id,
      { contactId: contact.contactId, previousName },
      req
    );
    return contact.toObject();
  }

  async removeContact(contactId, user, req) {
    const contact = await EmergencyContact.findOne({ contactId });
    if (!contact) throw httpError('Contact not found.', 404);
    if (String(contact.userId) !== String(user.id)) throw httpError('You do not have access to this contact.', 403);
    const name = contact.name;
    await EmergencyContact.deleteOne({ _id: contact._id });
    await auditService.log(
      SECURITY_EVENTS.EMERGENCY_CONTACT_REMOVED,
      user.id,
      'EmergencyContact',
      contact._id,
      { contactId, name },
      req
    );
    return { removed: true };
  }

  /* ------------------------------------------------------------------ *
   *  Safe journeys
   * ---------------------------------------------------------------- */

  /**
   * The vehicle choices a traveler is offered, with the rules about them.
   *
   * Presentation only, and served from the server so the client cannot drift
   * from the enum the validator accepts. It also tells the client which
   * vehicles invite a registration number, so that business rule lives in one
   * place instead of being duplicated in the UI.
   */
  journeyOptions() {
    return {
      vehicleTypes: SAFE_JOURNEY_VEHICLE_OPTIONS.map((o) => ({
        ...o,
        // Offered, never required.
        vehicleNumberApplicable: VEHICLE_NUMBER_APPLICABLE.includes(o.value),
      })),
      // The client must be able to show this honestly instead of pretending a
      // routed destination selector is available. The journey map shows her
      // location, but place autocomplete and tap-to-pick are not provided.
      destinationSearch: {
        provider: 'NONE',
        configured: false,
        reason:
          'Place autocomplete and tap-to-select are not available. Enter the destination as text.',
      },
      locationModes: Object.values(SAFE_JOURNEY_LOCATION_MODES),
      liveLocationMaxAgeMinutes: Math.round(LIVE_LOCATION_MAX_AGE_MS / 60000),
    };
  }

  async startJourney(data, user, req) {
    if (!hasPermission(user, PERMISSIONS.JOURNEY_TRACK)) {
      throw httpError('Insufficient permissions to start a safe journey.', 403);
    }

    // One monitored trip at a time. A second concurrent journey would double
    // the missed-check-in pressure on her contacts and make "the" current
    // journey ambiguous, so it is refused rather than silently allowed. She is
    // told which journey already exists so she can go back to it.
    const existingActive = await SafeJourney.findOne({
      userId: user.id,
      status: {
        $in: [
          SAFE_JOURNEY_STATUSES.ACTIVE,
          SAFE_JOURNEY_STATUSES.ON_TRACK,
          SAFE_JOURNEY_STATUSES.CHECKED_IN,
          SAFE_JOURNEY_STATUSES.DELAYED,
          SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE,
        ],
      },
    });
    if (existingActive) {
      throw httpError(
        'You already have a journey in progress. Finish or check in on it first.',
        409
      );
    }

    const intervalMinutes = Math.min(120, Math.max(5, parseInt(data.checkInIntervalMinutes, 10) || 15));
    // The authoritative start time is the SERVER clock, not the client's. The
    // expected arrival is derived from it below, so a device with a wrong clock
    // cannot skew the monitoring window.
    const now = new Date();

    // The STARTING location of a safe journey is always the traveler's live
    // device location. A typed/manual "starting point" is intentionally not
    // allowed: the frontend captures browser geolocation and sends its
    // coordinates, and the server stamps the mode LIVE_LOCATION so the mode is
    // never forged at the boundary. Manual input is only ever a destination.
    const sourceGeo = _cleanGeo(data.source);
    if (!sourceGeo || !_validLat(sourceGeo.lat) || !_validLng(sourceGeo.lng)) {
      throw httpError(
        'A live starting location captured from your device is required to start a safe journey. Manual starting locations are not supported.',
        400
      );
    }
    sourceGeo.mode = SAFE_JOURNEY_LOCATION_MODES.LIVE_LOCATION;

    // A position is only allowed to claim to be "live" if it actually is one.
    // The mode is stamped by the server, but without a freshness check a
    // client could replay a position captured days ago (or one from its own
    // saved profile) and it would be stored and displayed as a live fix. A
    // capturedAt that is missing is fine — the server stamps it — but one that
    // is present must be recent and not in the future.
    if (sourceGeo.capturedAt) {
      const age = now.getTime() - sourceGeo.capturedAt.getTime();
      if (age > LIVE_LOCATION_MAX_AGE_MS) {
        throw httpError(
          'That starting position is not current. Allow location access and try again so the journey starts from where you are now.',
          400
        );
      }
      // A small amount of clock skew is normal; a large future offset is not.
      if (age < -LIVE_LOCATION_MAX_AGE_MS) {
        throw httpError(
          'Your device clock is too far from the server clock to record a live location. Check the date and time on this device and try again.',
          400
        );
      }
    } else {
      sourceGeo.capturedAt = now;
    }

    // The destination may be LIVE (captured from the device at the destination)
    // or MANUAL (typed address / selected point). The mode the user chose is
    // stored verbatim so the UI can always tell the two apart. When the client
    // did not send a mode, coordinates without an address imply a live capture
    // point and an address implies a manually typed destination.
    let destinationGeo = _cleanGeo(data.destinationLocation);
    if (destinationGeo && !destinationGeo.mode) {
      destinationGeo.mode = (_validLat(destinationGeo.lat) && _validLng(destinationGeo.lng) && !destinationGeo.address)
        ? SAFE_JOURNEY_LOCATION_MODES.LIVE_LOCATION
        : SAFE_JOURNEY_LOCATION_MODES.MANUAL_LOCATION;
    }
    if (destinationGeo && destinationGeo.mode === SAFE_JOURNEY_LOCATION_MODES.LIVE_LOCATION && !destinationGeo.capturedAt) {
      destinationGeo.capturedAt = now;
    }

    const locationMode = SAFE_JOURNEY_LOCATION_MODES.LIVE_LOCATION;
    const vehicleType = Object.values(VEHICLE_TYPES).includes(data.vehicleType)
      ? data.vehicleType
      : VEHICLE_TYPES.OTHER;

    // Optional registration number. Offered, never required, and ignored for a
    // vehicle it could not possibly apply to (walking, a train seat) so the
    // record cannot end up carrying a plate that does not belong to the trip.
    let vehicleNumber;
    if (VEHICLE_NUMBER_APPLICABLE.includes(vehicleType) && data.vehicleNumber) {
      const cleaned = String(data.vehicleNumber).trim().toUpperCase().replace(/\s+/g, ' ');
      if (cleaned.length > 20) {
        throw httpError('Vehicle number must be 20 characters or fewer.', 400);
      }
      if (!VEHICLE_NUMBER_PATTERN.test(cleaned)) {
        throw httpError(
          'Enter the vehicle number like PB-XX-1234 (letters and numbers only).',
          400
        );
      }
      vehicleNumber = cleaned;
    }

    // Free-text route notes. Explicitly NOT a calculated route: nothing here
    // computes directions, so it is stored as exactly what the woman typed.
    const routeDetails = data.routeDetails ? String(data.routeDetails).trim().slice(0, 300) : undefined;

    // The expected arrival is AUTHORITATIVE and computed here, on the server
    // clock, from the journey's own start time. A client-supplied
    // expectedArrivalAt is only honoured when she gave a specific time; when
    // she instead said "about 20 minutes", that duration is applied to the
    // server's start time so a device with a wrong clock cannot skew the
    // monitoring window.
    const parsedDurationMin = parseInt(data.estimatedDurationMin, 10);
    const clientArrival = data.expectedArrivalAt ? new Date(data.expectedArrivalAt) : undefined;
    const hasValidClientArrival = clientArrival && !Number.isNaN(clientArrival.getTime());

    const estimatedDurationMin =
      parsedDurationMin && !Number.isNaN(parsedDurationMin)
        ? Math.min(1440, Math.max(1, parsedDurationMin))
        : hasValidClientArrival
          ? Math.max(1, Math.round((clientArrival.getTime() - now.getTime()) / 60000))
          : undefined;

    const expectedArrivalAt =
      hasValidClientArrival && !parsedDurationMin
        ? clientArrival
        : estimatedDurationMin
          ? new Date(now.getTime() + estimatedDurationMin * 60 * 1000)
          : undefined;

    const journey = await SafeJourney.create({
      userId: user.id,
      locationMode,
      // Server clock, stated explicitly rather than left to the schema default,
      // because expectedArrivalAt below is derived from this exact value.
      startedAt: now,
      source: sourceGeo,
      destinationLocation: destinationGeo,
      destination: data.destination ? String(data.destination).slice(0, 300) : undefined,
      vehicleType,
      vehicleNumber,
      routeDetails,
      transportMode: data.transportMode ? String(data.transportMode).slice(0, 100) : undefined,
      expectedArrivalAt,
      estimatedDurationMin,
      delayThresholdMinutes: Math.min(120, Math.max(1, parseInt(data.delayThresholdMinutes, 10) || 10)),
      checkInIntervalMinutes: intervalMinutes,
      nextCheckInAt: new Date(now.getTime() + intervalMinutes * 60 * 1000),
    });
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_STARTED,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        intervalMinutes,
        locationMode,
        destinationMode: destinationGeo ? destinationGeo.mode : null,
        sourceMode: journey.source && journey.source.mode,
        accuracy: journey.source && journey.source.accuracy,
        vehicleType: journey.vehicleType,
        // The plate is operationally useful in an audit trail, so it is
        // recorded; the free-text route notes are not, they carry no
        // accountability value and only add noise.
        vehicleNumber: journey.vehicleNumber || undefined,
        estimatedDurationMin: journey.estimatedDurationMin,
        expectedArrivalAt: journey.expectedArrivalAt,
      },
      req
    );
    return journey.toObject();
  }

  async checkInJourney(journeyId, data, user, req) {
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if (String(journey.userId) !== String(user.id)) throw httpError('You do not have access to this journey.', 403);
    if (journey.status === SAFE_JOURNEY_STATUSES.COMPLETED || journey.status === SAFE_JOURNEY_STATUSES.ABORTED || journey.status === SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN) {
      throw httpError(`This journey is already ${journey.status.toLowerCase().replace('_', ' ')}.`, 400);
    }
    const now = new Date();
    const lat = data && _validLat(data.lat) ? data.lat : undefined;
    const lng = data && _validLng(data.lng) ? data.lng : undefined;
    const accuracy = data && typeof data.accuracy === 'number' && Number.isFinite(data.accuracy) && data.accuracy >= 0
      ? Math.min(data.accuracy, 100000)
      : undefined;
    // The device's own capture time, when it sent one. Kept distinct from `at`
    // (server accept time) so a delayed or replayed position is visible rather
    // than looking as fresh as a check-in recorded right now.
    const capturedAt = data && data.capturedAt && !Number.isNaN(new Date(data.capturedAt).getTime())
      ? new Date(data.capturedAt)
      : undefined;
    const address = data && data.address ? String(data.address).slice(0, 300) : undefined;
    journey.checkIns.push({
      at: now,
      ...(lat !== undefined ? { lat } : {}),
      ...(lng !== undefined ? { lng } : {}),
      ...(accuracy !== undefined ? { accuracy } : {}),
      ...(capturedAt ? { capturedAt } : {}),
      ...(address !== undefined ? { address } : {}),
      method: data && data.automatic ? 'AUTOMATIC' : 'MANUAL',
    });
    // NOTE: `source` is deliberately NOT updated here. It is the journey's
    // starting point and an audit record of where the trip set off. A live
    // check-in advances the "last known position", which is derived from
    // checkIns for responders, so the origin stays intact.
    journey.lastCheckInAt = now;
    journey.nextCheckInAt = new Date(now.getTime() + journey.checkInIntervalMinutes * 60 * 1000);
    if (journey.status === SAFE_JOURNEY_STATUSES.DELAYED || journey.status === SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE) {
      journey.delayedAt = undefined;
      journey.delayMinutes = undefined;
    }
    journey.status = SAFE_JOURNEY_STATUSES.ON_TRACK;
    await journey.save();
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_CHECKED_IN,
      user.id,
      'SafeJourney',
      journey._id,
      { journeyId: journey.journeyId, checkInCount: journey.checkIns.length },
      req
    );
    return journey.toObject();
  }

  /**
   * Attention tier for a journey, derived from its own timings.
   *
   * This is deliberately the ONLY place the concept exists, so the woman's
   * screen, the responder queue and the audit can never disagree about whether
   * a journey is late.
   *
   * Tiers, in order:
   *   ON_TIME  — the expected arrival has not passed.
   *   OVERDUE  — it has passed. Attention, nothing more.
   *   DELAYED  — it passed more than `delayThresholdMinutes` ago. Higher
   *              attention, still NOT an emergency.
   *
   * A journey that has concluded, or that she has reported unsafe, is never
   * described as merely late: an open safety alert outranks a running-late
   * condition, and flattening the two would understate the more serious one.
   */
  /**
   * Public, read-only view of a journey's attention tier.
   *
   * Exists so the personal safety service asks the SAME code whether a journey
   * is late, instead of re-deciding "attention" from the stored status field.
   * That duplication was a live defect: the home headline read only
   * `journey.status`, so a journey past its expected arrival whose status was
   * still ACTIVE was presented as the calm "JOURNEY_ACTIVE" state while the
   * journey list, which calls `_journeyAttention`, showed it as overdue. Two
   * screens on the same deployment disagreed about whether she was late.
   *
   * Returns the derived tier only. It never mutates the journey and never
   * creates an emergency, a case or a contact: a late journey is attention, not
   * danger.
   */
  describeJourneyAttention(journey, now = new Date()) {
    return this._journeyAttention(journey, now);
  }

  _journeyAttention(journey, now = new Date()) {
    if (!journey || !journey.expectedArrivalAt) {
      return {
        attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.ON_TIME,
        isOverdue: false,
        overdueMinutes: 0,
        attentionReason: null,
        graceEndsAt: null,
      };
    }
    const concluded = [
      SAFE_JOURNEY_STATUSES.COMPLETED,
      SAFE_JOURNEY_STATUSES.ABORTED,
      SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN,
      SAFE_JOURNEY_STATUSES.EXPIRED,
    ];
    if (concluded.includes(journey.status)) {
      // A finished journey is not late any more. Its history is kept in
      // `overdueAt`/`delayedAt`; the live tier is simply not OVERDUE.
      return {
        attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.ON_TIME,
        isOverdue: false,
        overdueMinutes: 0,
        attentionReason: null,
        graceEndsAt: null,
      };
    }
    if (journey.status === SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE) {
      return {
        attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.DELAYED,
        isOverdue: journey.overdueAt ? true : false,
        overdueMinutes: journey.overdueAt ? Math.max(0, Math.round((now - new Date(journey.overdueAt)) / 60000)) : 0,
        attentionReason: 'The woman reported feeling unsafe during this journey.',
        graceEndsAt: null,
      };
    }

    const graceMinutes = journey.delayThresholdMinutes || 10;
    const overdueMs = now.getTime() - new Date(journey.expectedArrivalAt).getTime();
    if (overdueMs <= 0) {
      return {
        attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.ON_TIME,
        isOverdue: false,
        overdueMinutes: 0,
        attentionReason: null,
        graceEndsAt: new Date(new Date(journey.expectedArrivalAt).getTime() + graceMinutes * 60 * 1000),
      };
    }
    const overdueMinutes = Math.max(0, Math.round(overdueMs / 60000));
    const pastGrace = overdueMs > graceMinutes * 60 * 1000;
    return {
      attentionLevel: pastGrace
        ? SAFE_JOURNEY_ATTENTION_LEVELS.DELAYED
        : SAFE_JOURNEY_ATTENTION_LEVELS.OVERDUE,
      isOverdue: true,
      overdueMinutes,
      // Fixed wording, and it describes a fact about a clock. It never says she
      // is in danger, because nothing here knows that.
      attentionReason: 'Expected arrival time has passed.',
      graceEndsAt: new Date(new Date(journey.expectedArrivalAt).getTime() + graceMinutes * 60 * 1000),
    };
  }

  /**
   * Records the moment a journey is first found to be past its expected
   * arrival, then the later DELAYED tier.
   *
   * OVERDUE IS NOT AN EMERGENCY. This writes attention state onto the journey
   * and an audit line, and does nothing else: no emergency event, no case, no
   * notification, no contact with anyone. Deciding whether a late journey
   * matters is a Safety Responder's job, and it happens on the responder side.
   */
  async _evaluateJourneyDelay(journey, user, req) {
    // Only the expected arrival matters for lateness. A journey with no
    // scheduled check-in is still overdue when its arrival time passes, so
    // `nextCheckInAt` is deliberately not required here.
    if (!journey.expectedArrivalAt) return false;
    if (journey.delayedAt) return false;
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) return false;
    // A journey she has already reported unsafe is never downgraded to
    // "delayed". Running late is a background condition; an open safety alert
    // is not, and overwriting the status would erase the fact that she asked
    // for help from her own screen and from the responder queue at the exact
    // moment it matters.
    if (journey.status === SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE) return false;
    const thresholdMs = (journey.delayThresholdMinutes || 10) * 60 * 1000;
    const now = new Date();
    const overdueMs = now.getTime() - new Date(journey.expectedArrivalAt).getTime();
    if (overdueMs <= 0) return false;

    // Tier 1: overdue, inside the grace period. Recorded durably so the moment
    // she went overdue is auditable rather than inferred at read time.
    const firstOverdue = !journey.overdueAt;
    if (firstOverdue) journey.overdueAt = now;

    // Tier 2: past the configured grace period. Higher attention, still not an
    // emergency.
    const nowDelayed = overdueMs > thresholdMs;
    if (nowDelayed) {
      journey.status = SAFE_JOURNEY_STATUSES.DELAYED;
      journey.delayedAt = now;
      journey.delayMinutes = Math.max(0, Math.round(overdueMs / 60000));
    }
    // Persist before auditing, so the audit can never claim a state that was
    // not actually written.
    await journey.save();

    const actor = (user && user.id) || journey.userId;
    if (firstOverdue) {
      await auditService.log(
        SECURITY_EVENTS.JOURNEY_OVERDUE,
        actor,
        'SafeJourney',
        journey._id,
        {
          journeyId: journey.journeyId,
          expectedArrivalAt: journey.expectedArrivalAt,
          graceMinutes: journey.delayThresholdMinutes || 10,
          attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.OVERDUE,
          // Stated explicitly so this line can never be misread later as an
          // incident: nothing was escalated and nobody was contacted.
          emergencyCreated: false,
          notificationSent: false,
        },
        req
      );
    }
    if (nowDelayed) {
      await auditService.log(
        SECURITY_EVENTS.JOURNEY_DELAYED,
        actor,
        'SafeJourney',
        journey._id,
        {
          journeyId: journey.journeyId,
          delayMinutes: journey.delayMinutes,
          graceMinutes: journey.delayThresholdMinutes || 10,
          attentionLevel: SAFE_JOURNEY_ATTENTION_LEVELS.DELAYED,
          emergencyEventId: journey.emergencyEventId,
          emergencyCreated: false,
        },
        req
      );
    }
    return true;
  }

  async reportUnsafe(journeyId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.JOURNEY_TRACK)) {
      throw httpError('Insufficient permissions to report an unsafe journey.', 403);
    }
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if (String(journey.userId) !== String(user.id)) throw httpError('You do not have access to this journey.', 403);
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError('This journey has already concluded.', 400);
    }
    const now = new Date();
    const reasonCategory = data && data.reasonCategory && Object.values(FEEL_UNSAFE_REASONS).includes(data.reasonCategory)
      ? data.reasonCategory
      : FEEL_UNSAFE_REASONS.UNSPECIFIED;
    const categoryLabel = String(reasonCategory).toLowerCase().replace(/_/g, ' ');
    const shortReason = data && data.reason ? String(data.reason).trim().slice(0, 500) : undefined;
    const details = data && data.details ? String(data.details).trim().slice(0, 2000) : undefined;

    // Where she was WHEN SHE RAISED THE ALERT. This is the whole point of the
    // alert: a responder must be sent to where she is now, not to where the
    // journey began.
    //
    // Precedence, and nothing is invented at any step:
    //   1. the live fix she supplied with this alert;
    //   2. otherwise the most recent check-in that actually has coordinates
    //      (a genuine last-known position, not a guess);
    //   3. otherwise NO location at all.
    //
    // The journey's `source` is deliberately not used as a fallback: it is the
    // starting point, and reporting it as her current position would send a
    // responder to the wrong place while looking authoritative.
    const liveLat = data && _validLat(data.lat) ? data.lat : undefined;
    const liveLng = data && _validLng(data.lng) ? data.lng : undefined;
    const suppliedCapturedAt = data && data.capturedAt && !Number.isNaN(new Date(data.capturedAt).getTime())
      ? new Date(data.capturedAt)
      : undefined;
    // An explicitly implausible timestamp (hours old, or in the future) means
    // we cannot call this her current position, so it is discarded and the
    // last-known fallback below takes over.
    const fixWasStale = suppliedCapturedAt && !_isCurrentFix(suppliedCapturedAt, now);
    // A fix with no timestamp at all is still accepted: the request reached the
    // server just now, so arrival is the best evidence of recency there is.
    // Rejecting it would strip the position from a real emergency alert, and a
    // slightly-less-certain position beats no position.
    const liveIsUsable = liveLat !== undefined && liveLng !== undefined && !fixWasStale;
    let alertLocation;
    let locationProvenance = 'none';
    if (liveIsUsable) {
      const liveAccuracy = data && typeof data.accuracy === 'number' && Number.isFinite(data.accuracy) && data.accuracy >= 0
        ? Math.min(data.accuracy, 100000)
        : undefined;
      alertLocation = {
        lat: liveLat,
        lng: liveLng,
        ...(liveAccuracy !== undefined ? { accuracy: liveAccuracy } : {}),
        capturedAt: suppliedCapturedAt || now,
      };
      // Provenance distinguishes a device-verified fix from one whose age the
      // client did not state, so the audit never overstates certainty.
      locationProvenance = suppliedCapturedAt ? 'live' : 'live_untimed';
    } else {
      const checkIns = Array.isArray(journey.checkIns) ? journey.checkIns : [];
      for (let i = checkIns.length - 1; i >= 0; i -= 1) {
        const entry = checkIns[i];
        if (entry && _validLat(entry.lat) && _validLng(entry.lng)) {
          alertLocation = {
            lat: entry.lat,
            lng: entry.lng,
            ...(entry.accuracy !== undefined && entry.accuracy !== null ? { accuracy: entry.accuracy } : {}),
            ...(entry.address ? { address: String(entry.address).slice(0, 300) } : {}),
            capturedAt: entry.capturedAt || entry.at || now,
          };
          locationProvenance = 'last_check_in';
          break;
        }
      }
    }

    // She is actively asking for help by pressing this button, so a real
    // position is disclosed to authorized responders. It stays withheld when
    // there is no genuine position to disclose — we never place one that does
    // not exist.
    const locationShared = Boolean(alertLocation);

    const descriptionParts = [
      `The traveler reported feeling unsafe during a tracked journey (category: ${categoryLabel}).`,
    ];
    if (shortReason) descriptionParts.push(`Reason: ${shortReason}`);
    if (details) descriptionParts.push(`Details: ${details}`);
    const description = descriptionParts.join(' ').slice(0, 5000);

    let eventDoc = null;
    if (!journey.emergencyEventId) {
      eventDoc = await EmergencyEvent.create({
        type: EMERGENCY_EVENT_TYPES.THREAT_REPORT,
        status: EMERGENCY_EVENT_STATUSES.TRIGGERED,
        priority: EMERGENCY_PRIORITIES.HIGH,
        reportedBy: user.id,
        description,
        source: 'SAFE_JOURNEY',
        location: alertLocation,
        locationShared,
        ...(locationShared ? { locationSharedAt: now } : {}),
        timerWindowMinutes: 30,
        timerStartedAt: now,
        timerExpiresAt: new Date(now.getTime() + 30 * 60 * 1000),
      });
      eventDoc.relatedJourneys = [journey._id];
      await eventDoc.save();
      journey.emergencyEventId = eventDoc._id;
    } else {
      // She pressed the button again, so the SAME alert is reused rather than a
      // second one created. It is loaded even when there is no new position, so
      // the audit trail and the response still name the real event instead of
      // reporting a null event id.
      const existingEvent = await EmergencyEvent.findById(journey.emergencyEventId);
      if (existingEvent) {
        eventDoc = existingEvent;
        // A newer, real fix refreshes the event's position so a responder is
        // never left with a stale one. The event identity, description and
        // status are left alone, and the refresh is audited.
        if (locationProvenance === 'live') {
          existingEvent.location = alertLocation;
          existingEvent.locationShared = true;
          existingEvent.locationSharedAt = now;
          await existingEvent.save();
        }
      }
    }
    journey.status = SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE;
    journey.unsafeReason = shortReason;
    journey.unsafeReasonCategory = reasonCategory;
    journey.unsafeDetails = details;
    // The first press fixes the time the alert was raised; later presses reuse
    // the same alert and must not move that time forward.
    if (!journey.unsafeAt) journey.unsafeAt = now;
    await journey.save();
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        emergencyEventId: eventDoc ? eventDoc.eventId : null,
        reason: journey.unsafeReason || undefined,
        reasonCategory,
        // Provenance is recorded so an auditor can tell a live fix from a
        // last-known one, without the payload carrying raw coordinates.
        locationProvenance,
        locationShared,
        // Recorded so an auditor can see a position was offered and refused
        // rather than silently missing.
        staleFixDiscarded: Boolean(fixWasStale),
        detailsRecorded: Boolean(details),
      },
      req
    );
    // Location disclosure is its own auditable act, separate from the alert.
    if (locationShared && eventDoc) {
      await auditService.log(
        SECURITY_EVENTS.LOCATION_SHARED,
        user.id,
        'EmergencyEvent',
        eventDoc._id,
        { eventId: eventDoc.eventId, locationProvenance, via: 'feel_unsafe' },
        req
      );
    }
    const serialized = journey.toObject();
    serialized.emergencyEvent = eventDoc
      ? {
        eventId: eventDoc.eventId,
        status: eventDoc.status,
        priority: eventDoc.priority,
        // Server-recorded, so the client cannot present its own clock as the
        // time the alert was raised.
        createdAt: eventDoc.createdAt || now,
        locationShared: Boolean(eventDoc.locationShared),
      }
      : undefined;
    return serialized;
  }

  /**
   * "I'm still travelling."
   *
   * She is running late and is telling us she is fine and still on her way.
   * The honest response is to believe her: record the confirmation, give her a
   * new expected arrival computed from the server clock, and clear the lateness
   * state so a responder's attention list stops carrying a resolved signal.
   *
   * What it deliberately does NOT do: treat her confirmation as proof of
   * anything, or close the journey. She is still travelling, the journey stays
   * open, and if she goes overdue again it is recorded again from scratch.
   *
   * A new expected arrival is only set when she is actually overdue. While she
   * is on time this is simply a check-in, and inventing a new ETA for a journey
   * that is running early would be noise.
   */
  async stillTravelling(journeyId, data, user, req) {
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if (String(journey.userId) !== String(user.id)) throw httpError('You do not have access to this journey.', 403);
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError('This journey has already concluded.', 400);
    }
    const now = new Date();
    const wasOverdue = this._journeyAttention(journey, now).isOverdue;
    // An open "I feel unsafe" alert is a live safety signal owned by a
    // responder, and this action makes no claim about her safety — only about
    // her schedule. Clearing the unsafe status here would let a timing tap
    // silently cancel an alert the woman raised deliberately.
    const hadUnsafeAlert = journey.status === SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE;

    // Reuse the exact same position rules as any other check-in, so a
    // "still travelling" confirmation can carry a live fix and it is recorded
    // with the same fidelity.
    const lat = data && _validLat(data.lat) ? data.lat : undefined;
    const lng = data && _validLng(data.lng) ? data.lng : undefined;
    const accuracy = data && typeof data.accuracy === 'number' && Number.isFinite(data.accuracy) && data.accuracy >= 0
      ? Math.min(data.accuracy, 100000)
      : undefined;
    const capturedAt = data && data.capturedAt && !Number.isNaN(new Date(data.capturedAt).getTime())
      ? new Date(data.capturedAt)
      : undefined;
    journey.checkIns.push({
      at: now,
      ...(lat !== undefined ? { lat } : {}),
      ...(lng !== undefined ? { lng } : {}),
      ...(accuracy !== undefined ? { accuracy } : {}),
      ...(capturedAt ? { capturedAt } : {}),
      method: 'STILL_TRAVELLING',
    });

    let newExpectedArrivalAt = null;
    const previousExpectedArrivalAt = journey.expectedArrivalAt || null;
    if (wasOverdue) {
      // The same duration she originally expected, re-based on the server
      // clock. `estimatedDurationMin` is her own estimate from the start of the
      // journey, so this is her number again and not a system guess. With no
      // duration on record, the grace period is used as a deliberately modest
      // window rather than inventing a travel time.
      const minutes = journey.estimatedDurationMin
        || Math.max(5, journey.delayThresholdMinutes || 10);
      newExpectedArrivalAt = new Date(now.getTime() + minutes * 60 * 1000);
      journey.expectedArrivalAt = newExpectedArrivalAt;
      // The lateness is resolved, not erased: `overdueAt` and `delayedAt` on
      // the previous cycle are cleared for the new one, while the history of
      // this one is preserved in the audit below and in checkIns.
      journey.overdueAt = undefined;
      journey.delayedAt = undefined;
      journey.delayMinutes = undefined;
      journey.attentionAcknowledgedAt = undefined;
      journey.attentionAcknowledgedBy = undefined;
      journey.attentionEscalatedAt = undefined;
      journey.attentionEscalatedBy = undefined;
      journey.attentionNote = undefined;
    }

    journey.lastCheckInAt = now;
    journey.nextCheckInAt = new Date(now.getTime() + journey.checkInIntervalMinutes * 60 * 1000);
    // On time again, and still travelling. An open unsafe alert is deliberately
    // left standing: only an explicit "I'm safe" (a real check-in) or a
    // responder resolving the event may conclude that, never a timing update.
    if (!hadUnsafeAlert) journey.status = SAFE_JOURNEY_STATUSES.ON_TRACK;
    await journey.save();
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_CONTINUED,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        wasOverdue,
        // Both sides of the re-base, so the history of how late she was and
        // what it moved to survives the field being reset for the new cycle.
        previousExpectedArrivalAt,
        newExpectedArrivalAt,
        checkInCount: journey.checkIns.length,
        locationRecorded: lat !== undefined && lng !== undefined,
        // An unsafe alert that was already open is still open afterwards.
        unsafeAlertPreserved: hadUnsafeAlert,
        // She stated she is fine. The system did not conclude that she is
        // safe, and recorded no position it was not given.
        selfReportedFine: true,
      },
      req
    );
    const serialized = journey.toObject();
    const attention = this._journeyAttention(journey, now);
    serialized.attentionLevel = attention.attentionLevel;
    serialized.isOverdue = attention.isOverdue;
    serialized.overdueMinutes = attention.overdueMinutes;
    serialized.attentionReason = attention.attentionReason;
    serialized.graceEndsAt = attention.graceEndsAt;
    return serialized;
  }

  /* ------------------------------------------------------------------ *
   *  Overdue attention queue (responder side)
   *
   *  A journey that is running late is an ATTENTION SIGNAL, not an incident.
   *  Nothing in this section creates an emergency, opens a case, or contacts
   *  anyone — including the police. It exists so that a Safety Responder can
   *  decide whether a late journey is worth a human's time.
   * ------------------------------------------------------------------ */

  /**
   * The overdue-attention rule, in one place.
   *
   * The responder queue and the dashboard counts must never disagree about what
   * "overdue" means, so both ask this method rather than repeating the filter.
   * A concluded journey is not here: a finished trip is not late any more, and a
   * journey with an emergency behind it is not here either, because it belongs
   * in the emergency queue.
   */
  _overdueAttentionFilter(now = new Date()) {
    return {
      status: {
        $in: [
          SAFE_JOURNEY_STATUSES.ACTIVE,
          SAFE_JOURNEY_STATUSES.ON_TRACK,
          SAFE_JOURNEY_STATUSES.CHECKED_IN,
          SAFE_JOURNEY_STATUSES.DELAYED,
        ],
      },
      expectedArrivalAt: { $ne: null, $lt: now },
      emergencyEventId: null,
    };
  }

  /**
   * The ids of journeys eligible for the overdue-attention queue.
   *
   * `emergencyEventId: null` is only half the test. An SOS links itself through
   * the event's `relatedJourneys` and deliberately leaves the journey record
   * untouched, so checking only the journey field would list an active SOS here
   * as well as in the emergency queue. Journeys attached to an event that is
   * still open are therefore removed, and one whose event is RESOLVED or
   * CANCELLED is not, because the emergency has finished and the journey has
   * not.
   */
  async _eligibleOverdueJourneyIds(now = new Date(), filter = this._overdueAttentionFilter(now)) {
    const overdueIds = (await SafeJourney.find(filter).select('_id')).map((j) => j._id);
    if (!overdueIds.length) return [];
    const openEvents = await EmergencyEvent.find({
      relatedJourneys: { $in: overdueIds },
      status: { $nin: [EMERGENCY_EVENT_STATUSES.RESOLVED, EMERGENCY_EVENT_STATUSES.CANCELLED] },
    }).select('relatedJourneys');
    const attachedToOpenEvent = new Set();
    for (const ev of openEvents) {
      for (const id of ev.relatedJourneys || []) attachedToOpenEvent.add(String(id));
    }
    return overdueIds.filter((id) => !attachedToOpenEvent.has(String(id)));
  }

  /**
   * Journeys that are past their expected arrival and have NO emergency event.
   *
   * Journeys that DO have an emergency event are deliberately excluded: they
   * already appear in the responder's emergency queue, where the real actions
   * (acknowledge, escalate, police escalation) live. Listing them here as well
   * would show the same journey twice and invite somebody to "escalate" a
   * journey that is already a genuine emergency.
   *
   * Privacy: this queue is reachable by responders, but it discloses NO
   * position and NO vehicle registration number. There is no emergency event
   * behind it, so there is no consent basis for either — being able to respond
   * to emergencies is not permission to see where an un-flagged woman is.
   * Destination, timings and vehicle TYPE are enough to judge lateness.
   */
  async overdueAttention(pagination = {}, user, req) {
    if (!this.isResponseUser(user) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, 'view overdue attention queue denied (missing EMERGENCY_RESPOND)');
      throw httpError('Insufficient permissions to view the attention queue.', 403);
    }
    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 25));
    const now = new Date();

    // Journeys that are past their expected arrival AND have no emergency event
    // anywhere behind them. A journey whose own `emergencyEventId` is set is
    // only half the test: an SOS links itself through the event's
    // `relatedJourneys` and deliberately leaves the journey record untouched,
    // so an active SOS would otherwise sit in this list as well as in the
    // emergency queue — inviting somebody to "escalate" a real emergency as
    // though it were merely late.
    const overdueFilter = this._overdueAttentionFilter(now);
    const eligibleIds = await this._eligibleOverdueJourneyIds(now, overdueFilter);

    // Paging happens on the eligible set so `total` and the page can never
    // disagree, whichever journeys were filtered out.
    const total = eligibleIds.length;
    const pageIds = eligibleIds.slice((page - 1) * limit, (page - 1) * limit + limit);

    const candidates = pageIds.length
      ? await SafeJourney.find({ _id: { $in: pageIds } })
        .populate('userId', 'name role')
        // Deliberately narrow. `checkIns` is read only to count them; the
        // positions inside are dropped by the closed location gate below, so
        // nothing can leak through this path even by accident.
        .select('journeyId userId status destination vehicleType routeDetails expectedArrivalAt estimatedDurationMin startedAt overdueAt delayedAt delayMinutes delayThresholdMinutes lastCheckInAt nextCheckInAt checkInIntervalMinutes attentionAcknowledgedAt attentionEscalatedAt attentionNote checkIns')
        .sort({ expectedArrivalAt: 1 })
      : [];

    // Persist the overdue/delayed tiers (and their audit lines) even when the
    // only person looking is a responder, so the record does not depend on
    // the woman happening to open her app.
    for (const journey of candidates) {
      if (journey && typeof journey.save === 'function') {
        await this._evaluateJourneyDelay(journey, user, req);
      }
    }

    return {
      journeys: candidates.filter(Boolean).map((j) => this._serializeAttentionJourney(j, now)),
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      // Stated in the response so a client cannot present this as an emergency
      // feed by accident.
      classification: 'ATTENTION_ONLY',
      notAnEmergency: true,
    };
  }

  /**
   * The operational dashboard, as COUNTS.
   *
   * One question: which women-safety situations need me right now? The answer
   * has to be a count of real rows, not a number the client guessed from a
   * capped page of events. A dashboard that derives "3 active SOS" from the
   * 100 newest events silently under-reports the moment the eleventh
   * simultaneous emergency arrives, and an under-reported emergency queue is
   * worse than none: it looks calm.
   *
   * What this deliberately does NOT return: any name, location, journey id,
   * event id or timestamp. The responder queue, which does carry identities, is
   * a separate authorized call. So this stays an aggregate surface: it reveals
   * that three emergencies exist, never to whom or where. Counting is not a
   * licence to become a browse endpoint, which is why there is still no direct
   * responder journey listing.
   *
   * Restricted to the two roles the dashboard is for (SAFETY_RESPONDER and
   * SUPER_ADMIN) rather than to anyone with EMERGENCY_VIEW, because an
   * investigator or an auditor reading a live "who needs help right now" number
   * is a different product decision from a responder working a queue.
   */
  async responderDashboard(user, req) {
    if (!this.isRespondent(user)) {
      this._logUnauthorized(user, req, 'responder dashboard denied (not a safety responder)');
      throw httpError('Safety responder access required.', 403);
    }

    const now = new Date();
    const openStatus = {
      $nin: [EMERGENCY_EVENT_STATUSES.RESOLVED, EMERGENCY_EVENT_STATUSES.CANCELLED],
    };

    const [
      activeSos,
      feelUnsafe,
      overdueJourneys,
      activeJourneys,
      openEscalations,
    ] = await Promise.all([
      EmergencyEvent.countDocuments({
        type: { $in: [EMERGENCY_EVENT_TYPES.SOS, EMERGENCY_EVENT_TYPES.SILENT_SOS, EMERGENCY_EVENT_TYPES.VOICE_SOS] },
        status: openStatus,
      }),
      EmergencyEvent.countDocuments({
        type: EMERGENCY_EVENT_TYPES.THREAT_REPORT,
        status: openStatus,
      }),
      // Asked through the same helper the queue uses, so a card and its list
      // can never disagree. Counted here, never returned as ids: a dashboard
      // card is a number, and a card holding an array of journey ids would
      // both leak identities and render as a comma-joined list of them.
      this._eligibleOverdueJourneyIds(now).then((ids) => ids.length),
      SafeJourney.countDocuments({
        status: {
          $in: [
            SAFE_JOURNEY_STATUSES.ACTIVE,
            SAFE_JOURNEY_STATUSES.ON_TRACK,
            SAFE_JOURNEY_STATUSES.CHECKED_IN,
            SAFE_JOURNEY_STATUSES.DELAYED,
            SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE,
          ],
        },
      }),
      // Counted by the shared open-status list, not by one hardcoded status.
      // Part 7 gave new records ESCALATION_RECORDED, and a dashboard that only
      // knew PENDING would report "0 open escalations" for a responder who had
      // just recorded one — the most dangerous kind of wrong number, because it
      // reads as reassurance.
      SafetyEscalation.countDocuments({ status: { $in: SAFETY_ESCALATION_OPEN_STATUSES } }),
    ]);

    return {
      counts: { activeSos, feelUnsafe, overdueJourneys, activeJourneys, openEscalations },
      // The one number the dashboard leads with: everything that is not a
      // completed journey and not a normal, on-time one.
      requiresAttention: activeSos + feelUnsafe + overdueJourneys + openEscalations,
      // A "0" open escalations only means "none" for somebody allowed to see
      // them. Stated so a client can never render a forbidden queue as calm.
      escalationAccess: SAFETY_RESPONDER_ROLES.includes(String(user.role)),
      asOf: now,
    };
  }

  /**
   * The audience of the operational dashboard: the responder working the queue
   * and the super administrator above them. The same two roles that may read
   * and create safety escalations, so the dashboard's escalation card is
   * always a count they are entitled to see.
   */
  isRespondent(user) {
    return SAFETY_RESPONDER_ROLES.includes(String(user && user.role));
  }

  /**
   * One overdue journey as a responder may see it. Minimum necessary, and no
   * position: the same `_serializeJourney` shape the emergency queue uses, with
   * both location gates closed.
   */
  _serializeAttentionJourney(journey, now = new Date()) {
    const base = this._serializeJourney(journey, { revealVehicleNumber: false, revealLocation: false, now });
    const checkIns = Array.isArray(journey.checkIns) ? journey.checkIns : [];
    const woman = journey.userId && typeof journey.userId === 'object' ? journey.userId : null;
    return {
      ...base,
      // A name is enough for a responder to address the queue item. No phone,
      // no email, no contact details: this queue must not become a way to
      // harvest a woman's contact information at scale.
      womanName: woman && woman.name ? String(woman.name) : null,
      // Where the trip started, as the text SHE typed — not a position. A
      // responder reading "Home → Andheri station" is reading two words she
      // chose, which is a different thing from tracking where she is, and it is
      // the one field a queue needs to make a late trip legible.
      source: journey.source || null,
      // `userId` is populated above, so it is an object here. Stringifying the
      // object itself would produce "[object Object]" and every queue item would
      // share the same useless reference.
      womanRef: journey.userId
        ? String(woman && woman._id ? woman._id : journey.userId)
        : null,
      estimatedDurationMin: journey.estimatedDurationMin || null,
      nextCheckInAt: journey.nextCheckInAt || null,
      checkInIntervalMinutes: journey.checkInIntervalMinutes || null,
      // Whether a real emergency exists behind this journey. It does not, by
      // construction, and the UI must not imply otherwise.
      hasEmergencyEvent: false,
      canCreatePoliceEscalation: false,
    };
  }

  /**
   * A responder has seen an overdue journey. Records who and when.
   *
   * This is not an acknowledgement of an emergency, because there is not one.
   * The first acknowledgement is kept: re-acknowledging does not overwrite the
   * moment somebody actually picked this up.
   */
  async acknowledgeAttention(journeyId, user, req) {
    if (!this.isResponseUser(user) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, 'acknowledge overdue journey denied (missing EMERGENCY_RESPOND)');
      throw httpError('Insufficient permissions to respond to safety attention.', 403);
    }
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError('This journey has already concluded.', 400);
    }
    const now = new Date();
    const alreadyAcknowledged = Boolean(journey.attentionAcknowledgedAt);
    if (!alreadyAcknowledged) {
      journey.attentionAcknowledgedAt = now;
      journey.attentionAcknowledgedBy = user.id;
      await journey.save();
    }
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_ATTENTION_ACKNOWLEDGED,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        attentionLevel: this._journeyAttention(journey, now).attentionLevel,
        alreadyAcknowledged,
        emergencyCreated: false,
        notificationSent: false,
      },
      req
    );
    return this._serializeAttentionJourney(journey, now);
  }

  /**
   * A responder raises the attention on an overdue journey.
   *
   * THIS IS NOT AN EMERGENCY ESCALATION AND NOT A POLICE CONTACT.
   *
   * It raises how much a human cares about a late journey, and it requires a
   * written reason so the decision is reconstructable. It creates no emergency
   * event, no case, and no police escalation: an actual escalation of an actual
   * emergency still goes through the emergency event and the separate
   * SafetyEscalation record, which is deliberately kept out of reach of a
   * journey that has no emergency.
   *
   * A journey that DOES have an emergency event is refused here, and pointed at
   * the event instead, so there is only ever one escalation path for a real
   * emergency.
   */
  async escalateAttention(journeyId, data, user, req) {
    if (!this.isResponseUser(user) && !this.isManageUser(user)) {
      this._logUnauthorized(user, req, 'escalate overdue journey denied (missing EMERGENCY_RESPOND)');
      throw httpError('Insufficient permissions to escalate safety attention.', 403);
    }
    const reason = data && data.reason ? String(data.reason).trim().slice(0, 1000) : '';
    if (!reason) throw httpError('A reason is required to escalate attention.', 400);
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError('This journey has already concluded.', 400);
    }
    if (journey.emergencyEventId) {
      // One escalation path per real emergency.
      throw httpError('This journey already has an emergency event. Escalate the event itself.', 409);
    }
    const now = new Date();
    journey.attentionEscalatedAt = now;
    journey.attentionEscalatedBy = user.id;
    journey.attentionNote = reason;
    await journey.save();
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_ATTENTION_ESCALATED,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        reason,
        attentionLevel: this._journeyAttention(journey, now).attentionLevel,
        overdueMinutes: Math.max(0, Math.round((now - new Date(journey.expectedArrivalAt)) / 60000)),
        // The distinction this whole feature depends on, written into the audit
        // so nobody can later read this line as a dispatch.
        scope: 'responder_attention_only',
        emergencyCreated: false,
        caseCreated: false,
        policeNotified: false,
      },
      req
    );
    return this._serializeAttentionJourney(journey, now);
  }

  /**
   * "I reached safely."
   *
   * The last step of a journey, and the only one that is expected. It records
   * what actually happened — server time of arrival, how that compares with
   * what she expected, and optionally the position she is standing at now —
   * and then stops all monitoring: no further expected check-in is scheduled,
   * so the missed-check-in sweep can never escalate a trip she has finished.
   *
   * Three deliberate properties:
   *
   * 1. IDEMPOTENT. A completion that succeeds and whose response is lost will
   *    be retried, and a retry must not look like a failure to a woman standing
   *    outside her destination. Re-completing returns the journey exactly as it
   *    was: the first actual arrival stands, the final position is not
   *    overwritten, and no second completion is audited.
   * 2. It concludes the JOURNEY, not the safety record. A journey with an open
   *    `USER_FEELS_UNSAFE` alert or an active SOS behind it can be completed —
   *    she may well have arrived — but the emergency event is left completely
   *    untouched. Arriving somewhere is not evidence that a threat has ended,
   *    so the event keeps its own lifecycle and a responder still has to
   *    resolve it. The audit records that this is what happened.
   * 3. History is preserved. The journey is never deleted, and the lateness
   *    facts (`overdueAt`, `delayedAt`) stay on the record, because "she was 20
   *    minutes late and arrived safely" is the truth about the trip.
   */
  async completeJourney(journeyId, data, user, req) {
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if (String(journey.userId) !== String(user.id)) throw httpError('You do not have access to this journey.', 403);

    // A retry of a completion that already went through. Idempotent on purpose:
    // see property 1 above.
    if (journey.status === SAFE_JOURNEY_STATUSES.COMPLETED) {
      return { ...this._serializeCompletion(journey), alreadyCompleted: true };
    }
    if ([SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError(`This journey is already ${journey.status.toLowerCase().replace(/_/g, ' ')}.`, 400);
    }

    const now = new Date();

    // The final authorized position, taken under exactly the same rules as any
    // other check-in and recorded the same way, so the existing location gates
    // and responder privacy rules apply to it unchanged. Optional: refusing or
    // failing to give a position must never block her from closing a journey
    // she has finished.
    const lat = data && _validLat(data.lat) ? data.lat : undefined;
    const lng = data && _validLng(data.lng) ? data.lng : undefined;
    const accuracy = data && typeof data.accuracy === 'number' && Number.isFinite(data.accuracy) && data.accuracy >= 0
      ? Math.min(data.accuracy, 100000)
      : undefined;
    const capturedAt = data && data.capturedAt && !Number.isNaN(new Date(data.capturedAt).getTime())
      ? new Date(data.capturedAt)
      : undefined;
    const hasFinalLocation = lat !== undefined && lng !== undefined;
    if (hasFinalLocation) {
      journey.checkIns.push({
        at: now,
        lat,
        lng,
        ...(accuracy !== undefined ? { accuracy } : {}),
        ...(capturedAt ? { capturedAt } : {}),
        method: 'COMPLETED',
      });
    }

    // The actual arrival is the server's clock, not her device's. She can
    // arrive early or very late; the record says which, and by how much.
    journey.status = SAFE_JOURNEY_STATUSES.COMPLETED;
    journey.completedAt = now;
    // Stop active monitoring. With no next check-in, the missed-check-in sweep
    // has nothing to escalate, and the journey can no longer be overdue no
    // matter how long the history is kept.
    journey.nextCheckInAt = null;
    await journey.save();

    const completed = this._serializeCompletion(journey, now);
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_COMPLETED,
      user.id,
      'SafeJourney',
      journey._id,
      {
        journeyId: journey.journeyId,
        startedAt: journey.startedAt,
        expectedArrivalAt: journey.expectedArrivalAt || undefined,
        completedAt: journey.completedAt,
        actualDurationMin: completed.actualDurationMin,
        // Whether she beat or missed her own expectation. Recorded as a plain
        // fact about the clock, never as a judgement about her.
        arrivedEarly: completed.arrivedEarly,
        arrivedLate: completed.arrivedLate,
        minutesVsExpected: completed.minutesVsExpected,
        wasOverdue: Boolean(journey.overdueAt),
        checkInCount: journey.checkIns.length,
        finalLocationRecorded: hasFinalLocation,
        // Monitoring is off, and this is the audit line that says so.
        nextCheckInAt: null,
        monitoringStopped: true,
        // If there is an emergency behind this journey it is left exactly as it
        // is. Written explicitly so nobody later reads a completion as a
        // resolution.
        emergencyEventId: journey.emergencyEventId || undefined,
        emergencyLifecycleUntouched: Boolean(journey.emergencyEventId),
      },
      req
    );
    return completed;
  }

  /**
   * A completed journey, shaped for the confirmation screen she is shown.
   *
   * Everything here is either stored on the journey or arithmetic on stored
   * timestamps. Nothing is inferred, and nothing is presented that the record
   * does not actually contain.
   */
  _serializeCompletion(journey, now = new Date()) {
    const obj = typeof journey.toObject === 'function' ? journey.toObject() : { ...journey };
    const startedAt = journey.startedAt ? new Date(journey.startedAt) : null;
    const completedAt = journey.completedAt ? new Date(journey.completedAt) : now;
    const expectedArrivalAt = journey.expectedArrivalAt ? new Date(journey.expectedArrivalAt) : null;
    const actualDurationMin = startedAt
      ? Math.max(0, Math.round((completedAt.getTime() - startedAt.getTime()) / 60000))
      : null;
    const minutesVsExpected = expectedArrivalAt
      ? Math.round((completedAt.getTime() - expectedArrivalAt.getTime()) / 60000)
      : null;
    return {
      ...obj,
      // The same "last known position" rule every other journey response uses.
      // This one is owner-only (completion is her action), so there is no
      // location gate to apply: it is her own position on her own journey.
      lastLocation: this._lastCheckInPosition(journey.checkIns),
      // How many positions were recorded across the trip, the completion one
      // included. Named here rather than left for the client to count.
      checkInCount: Array.isArray(journey.checkIns) ? journey.checkIns.length : 0,
      // The screen names these directly, so the wording is decided here rather
      // than by the client: she arrived, and here is when.
      completedAt,
      actualArrivalAt: completedAt,
      actualDurationMin,
      expectedArrivalAt,
      minutesVsExpected,
      arrivedEarly: minutesVsExpected === null ? null : minutesVsExpected < 0,
      arrivedLate: minutesVsExpected === null ? null : minutesVsExpected > 0,
      // Echoed so the client can be sure monitoring is off without inferring it.
      monitoringStopped: true,
    };
  }

  async abortJourney(journeyId, reason, user, req) {
    const journey = await SafeJourney.findOne({ journeyId });
    if (!journey) throw httpError('Journey not found.', 404);
    if (String(journey.userId) !== String(user.id)) throw httpError('You do not have access to this journey.', 403);
    if ([SAFE_JOURNEY_STATUSES.COMPLETED, SAFE_JOURNEY_STATUSES.ABORTED, SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN, SAFE_JOURNEY_STATUSES.EXPIRED].includes(journey.status)) {
      throw httpError('This journey has already concluded.', 400);
    }
    journey.status = SAFE_JOURNEY_STATUSES.ABORTED;
    journey.nextCheckInAt = null;
    journey.abortedReason = reason ? String(reason).slice(0, 300) : undefined;
    await journey.save();
    await auditService.log(
      SECURITY_EVENTS.JOURNEY_ABORTED,
      user.id,
      'SafeJourney',
      journey._id,
      { journeyId: journey.journeyId, reason: journey.abortedReason || undefined },
      req
    );
    return journey.toObject();
  }

  async listJourneys(pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.JOURNEY_TRACK)) {
      throw httpError('Insufficient permissions to view safe journeys.', 403);
    }
    await this._evaluateMissedJourneys(user.id, req);
    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 10));
    const [raw, total] = await Promise.all([
      SafeJourney.find({ userId: user.id }).sort({ startedAt: -1 }).skip((page - 1) * limit).limit(limit),
      SafeJourney.countDocuments({ userId: user.id }),
    ]);
    for (const journey of raw) await this._evaluateJourneyDelay(journey, user, req);
    // The attention tier is computed on every read, so a journey that went
    // overdue while the app was closed is presented correctly the moment she
    // opens it, rather than waiting for a background job.
    const now = new Date();
    return {
      journeys: raw.map((j) => {
        const obj = j.toObject();
        const attention = this._journeyAttention(j, now);
        return {
          ...obj,
          attentionLevel: attention.attentionLevel,
          isOverdue: attention.isOverdue,
          overdueMinutes: attention.overdueMinutes,
          attentionReason: attention.attentionReason,
          graceEndsAt: attention.graceEndsAt,
        };
      }),
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /* ------------------------------------------------------------------ *
   *  Pattern detection (aggregates only; never identities for others)
   * ---------------------------------------------------------------- */

  async patterns(filters = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.EMERGENCY_VIEW)) {
      throw httpError('Insufficient permissions to view emergency analysis.', 403);
    }
    const managed = this.isManageUser(user);
    const ownerScoped = this._isOwnerScoped(user);
    const match = {};
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    if (managed) {
      if (filters.type) match.type = filters.type;
      if (filters.status) match.status = filters.status;
      const rangeDays = Math.min(90, parseInt(filters.days, 10) || 30);
      match.createdAt = { $gte: new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000) };
    } else {
      if (ownerScoped) match.reportedBy = user.id;
      match.createdAt = { $gte: since };
    }

    const events = await EmergencyEvent.find(match).select('type status priority reportedBy createdAt').lean();
    const byType = {};
    const byStatus = {};
    const byPriority = {};
    const reporters = new Set();
    for (const e of events) {
      byType[e.type] = (byType[e.type] || 0) + 1;
      byStatus[e.status] = (byStatus[e.status] || 0) + 1;
      byPriority[e.priority] = (byPriority[e.priority] || 0) + 1;
      reporters.add(String(e.reportedBy));
    }
    const recurring = Array.from(reporters).filter((r) => events.filter((e) => String(e.reportedBy) === r).length >= 2);

    return {
      scope: managed ? 'managed' : (ownerScoped ? 'own' : 'oversight'),
      window: { days: managed ? (parseInt(filters.days, 10) || 30) : 30 },
      counts: { total: events.length, reporters: reporters.size, recurringReporters: recurring.length },
      byType,
      byStatus,
      byPriority,
      note: 'Aggregate statistics only. Identities are never exposed in pattern summaries.',
    };
  }
}

module.exports = new EmergencyService();