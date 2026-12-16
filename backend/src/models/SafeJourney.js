const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  SAFE_JOURNEY_STATUSES,
  SAFE_JOURNEY_LOCATION_MODES,
  VEHICLE_TYPES,
  FEEL_UNSAFE_REASONS,
} = require('../utils/constants');

const CheckInEntrySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    lat: { type: Number },
    lng: { type: Number },
    // How good the fix was. Kept so a responder reading a last-known position
    // can judge it, and so an implausibly coarse fix is visibly coarse rather
    // than being presented as precise.
    accuracy: { type: Number, min: 0 },
    // When the DEVICE captured the fix, distinct from `at` (when the server
    // accepted it). A large gap between the two is itself worth knowing about.
    capturedAt: { type: Date },
    address: { type: String, trim: true },
    // Why the position was recorded. `STILL_TRAVELLING` is a check-in that
    // re-bases the expected arrival, and `COMPLETED` is the final authorized
    // position at the destination — both are positions she was actually at, so
    // both are treated exactly like any other check-in everywhere else.
    method: {
      type: String,
      enum: ['MANUAL', 'AUTOMATIC', 'STILL_TRAVELLING', 'COMPLETED'],
      default: 'MANUAL',
    },
  },
  { _id: true }
);

const GeoPointSchema = new mongoose.Schema(
  {
    lat: { type: Number },
    lng: { type: Number },
    address: { type: String, trim: true, maxlength: 300 },
    mode: {
      type: String,
      enum: Object.values(SAFE_JOURNEY_LOCATION_MODES),
    },
    accuracy: { type: Number, min: 0 },
    capturedAt: { type: Date },
  },
  { _id: false }
);

const SafeJourneySchema = new mongoose.Schema(
  {
    journeyId: { type: String, default: () => uuidv4(), unique: true, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    locationMode: {
      type: String,
      enum: Object.values(SAFE_JOURNEY_LOCATION_MODES),
      default: SAFE_JOURNEY_LOCATION_MODES.LIVE_LOCATION,
    },
    source: { type: GeoPointSchema, default: () => ({}) },
    destinationLocation: { type: GeoPointSchema, default: () => ({}) },
    destination: { type: String, trim: true, maxlength: 300 },
    vehicleType: {
      type: String,
      enum: Object.values(VEHICLE_TYPES),
      default: VEHICLE_TYPES.OTHER,
    },
    // Optional registration number, e.g. "PB-XX-1234". Only meaningful for a
    // vehicle somebody else could be looking for; never required.
    vehicleNumber: { type: String, trim: true, maxlength: 20 },
    transportMode: { type: String, trim: true, maxlength: 100 },
    // Free-text route notes the traveler typed herself, e.g.
    // "Main highway -> City Road -> Market Road".
    //
    // IMPORTANT: this is NOT a calculated route. Nothing in this project
    // computes turn-by-turn directions, so this field is explicitly labelled
    // in the UI as something the woman wrote, and the source is not implied to
    // be a map.
    routeDetails: { type: String, trim: true, maxlength: 300 },

    status: {
      type: String,
      enum: Object.values(SAFE_JOURNEY_STATUSES),
      default: SAFE_JOURNEY_STATUSES.ACTIVE,
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date },
    expectedArrivalAt: { type: Date },
    estimatedDurationMin: { type: Number, min: 1, max: 1440 },

    // The configurable grace period. Expected arrival passes at T+0 (the
    // OVERDUE attention tier); this many minutes later the journey is also
    // marked DELAYED, which is a HIGHER attention tier and still not an
    // emergency. It is per-journey and configurable, not hardcoded.
    delayThresholdMinutes: { type: Number, default: 10, min: 1, max: 120 },
    // Server time at which the expected arrival was first found to have passed.
    // Durable, so the moment she went overdue survives a reload and can be
    // audited. Never implies anything about her safety.
    overdueAt: { type: Date },
    // How late she was when the DELAYED tier was reached.
    delayedAt: { type: Date },
    delayMinutes: { type: Number, min: 0 },
    // A Safety Responder's disposition of an overdue journey. Purely an
    // attention state: acknowledging or escalating an overdue journey does NOT
    // create an emergency, open a case, or contact the police. A real
    // escalation still requires a real emergency event, through the separate
    // SafetyEscalation record.
    attentionAcknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    attentionAcknowledgedAt: { type: Date },
    attentionEscalatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    attentionEscalatedAt: { type: Date },
    attentionNote: { type: String, trim: true, maxlength: 1000 },
    unsafeReason: { type: String, trim: true, maxlength: 500 },
    unsafeReasonCategory: {
      type: String,
      enum: Object.values(FEEL_UNSAFE_REASONS),
      default: FEEL_UNSAFE_REASONS.UNSPECIFIED,
    },
    // The longer free-text account she gave alongside the reason. Kept apart
    // from `unsafeReason` so the short reason stays usable as a category in
    // the responder queue while the full account is preserved verbatim.
    unsafeDetails: { type: String, trim: true, maxlength: 2000 },
    // Server time of the FIRST "I feel unsafe" report. Recorded on the journey
    // as well as on the event so the woman's own screen can show the real time
    // the alert was raised after a page reload, instead of re-deriving it from
    // her device clock. Never overwritten by a later press.
    unsafeAt: { type: Date },

    checkInIntervalMinutes: { type: Number, default: 15, min: 5, max: 120 },
    nextCheckInAt: { type: Date },
    lastCheckInAt: { type: Date },
    checkIns: [CheckInEntrySchema],

    emergencyEventId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmergencyEvent' },
    abortedReason: { type: String, trim: true },
  },
  { timestamps: true }
);

SafeJourneySchema.index({ journeyId: 1 }, { unique: true });
SafeJourneySchema.index({ userId: 1, status: 1, startedAt: -1 });
SafeJourneySchema.index({ status: 1, nextCheckInAt: 1 });

module.exports = mongoose.model('SafeJourney', SafeJourneySchema);