const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  SAFETY_ESCALATION_TARGETS,
  SAFETY_ESCALATION_STATUSES,
  SAFETY_ESCALATION_DELIVERY_STATEMENT,
  EMERGENCY_PRIORITIES,
} = require('../utils/constants');

// What may be said about external notification, and nothing more. This record
// is a hand-off inside Detectra. There is no police, court or legal system
// connected to this application, so `sent` is a stored fact that is false,
// `channel` is null, and `statement` is the only sentence a UI is allowed to
// show about delivery. A field named after the thing that did NOT happen, fixed
// at the schema level, is harder to misread later than a status string somebody
// has to remember the meaning of.

const StatusHistoryEntrySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true },
  },
  { _id: false }
);

// Internal record of a controlled safety escalation. It is NOT a police
// dispatch and NOT an investigation case: it is the auditable hand-off a
// Safety Responder makes so law-enforcement or a Legal Officer can follow up
// with the minimum necessary information about a woman who asked for help.
const SafetyEscalationSchema = new mongoose.Schema(
  {
    escalationId: { type: String, default: () => uuidv4(), unique: true, required: true },
    // The source emergency event (EmergencyEvent.eventId, a UUID string).
    sourceEventId: { type: String, required: true, trim: true },
    sourceEventObjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmergencyEvent' },
    sourceJourneyObjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'SafeJourney' },
    // womanRef is always derived server-side from the source event; it is never
    // supplied by the client.
    womanRef: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    target: {
      type: String,
      enum: Object.values(SAFETY_ESCALATION_TARGETS),
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(SAFETY_ESCALATION_STATUSES),
      default: SAFETY_ESCALATION_STATUSES.ESCALATION_RECORDED,
    },
    // The delivery truth, stated rather than implied. Read-only in practice:
    // nothing in this codebase can set `externalNotificationSent` to true, and
    // a future integration has to change this schema on purpose to say so.
    externalNotification: {
      sent: { type: Boolean, default: false, immutable: true },
      channel: { type: String, default: null, immutable: true },
      statement: { type: String, default: SAFETY_ESCALATION_DELIVERY_STATEMENT, immutable: true },
    },
    reason: { type: String, trim: true, maxlength: 3000 },
    urgency: {
      type: String,
      enum: Object.values(EMERGENCY_PRIORITIES),
      default: EMERGENCY_PRIORITIES.HIGH,
    },
    summary: { type: String, trim: true, maxlength: 2000 },
    // Minimum necessary personal information for follow-up. Forwarded only when
    // the source report is non-anonymous.
    womanSnapshot: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true },
    },
    location: {
      lat: { type: Number },
      lng: { type: Number },
      address: { type: String, trim: true, maxlength: 300 },
      accuracy: { type: Number, min: 0 },
      mode: { type: String, trim: true },
      capturedAt: { type: Date },
    },
    // Continuity only: a case id is copied from the source event if it already
    // exists. Escalation NEVER creates a case.
    linkedCaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case' },
    escalatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
    resolveNote: { type: String, trim: true, maxlength: 1000 },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelledAt: { type: Date },
    cancelNote: { type: String, trim: true, maxlength: 1000 },
    statusHistory: [StatusHistoryEntrySchema],
  },
  { timestamps: true }
);

SafetyEscalationSchema.index({ escalationId: 1 }, { unique: true });
SafetyEscalationSchema.index({ status: 1, createdAt: -1 });
SafetyEscalationSchema.index({ target: 1, status: 1 });

module.exports = mongoose.model('SafetyEscalation', SafetyEscalationSchema);