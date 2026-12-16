const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  EMERGENCY_EVENT_TYPES,
  EMERGENCY_EVENT_STATUSES,
  EMERGENCY_PRIORITIES,
} = require('../utils/constants');

const StatusHistoryEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: Object.values(EMERGENCY_EVENT_STATUSES), required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true },
  },
  { _id: true }
);

const ResponderEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    role: { type: String, trim: true },
    assignedAt: { type: Date, default: Date.now },
    ackAt: { type: Date },
    note: { type: String, trim: true },
  },
  { _id: true }
);

const EmergencyEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, default: () => uuidv4(), unique: true, required: true },
    type: { type: String, enum: Object.values(EMERGENCY_EVENT_TYPES), required: true },
    status: {
      type: String,
      enum: Object.values(EMERGENCY_EVENT_STATUSES),
      default: EMERGENCY_EVENT_STATUSES.TRIGGERED,
    },
    priority: {
      type: String,
      enum: Object.values(EMERGENCY_PRIORITIES),
      default: EMERGENCY_PRIORITIES.MEDIUM,
    },

    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    description: { type: String, trim: true, maxlength: 5000 },
    source: { type: String, trim: true },

    location: {
      lat: { type: Number },
      lng: { type: Number },
      accuracy: { type: Number },
      address: { type: String, trim: true },
      capturedAt: { type: Date },
    },
    locationShared: { type: Boolean, default: false },
    locationSharedAt: { type: Date },
    locationStoppedAt: { type: Date },

    timerStartedAt: { type: Date },
    timerExpiresAt: { type: Date },
    timerWindowMinutes: { type: Number, default: 30 },
    lastCheckInAt: { type: Date },
    expectedCheckInAt: { type: Date },

    assignedResponder: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acknowledgedAt: { type: Date },
    responderHistory: [ResponderEntrySchema],

    caseCreatedId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case' },
    workflowInstanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkflowInstance' },
    evidenceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
    relatedJourneys: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SafeJourney' }],
    relatedEvents: [{ type: mongoose.Schema.Types.ObjectId, ref: 'EmergencyEvent' }],

    aiAdvisory: {
      model: { type: String },
      analysis: { type: String },
      indicators: [{ type: String }],
      confidence: { type: Number },
      recommendedPriority: { type: String, enum: Object.values(EMERGENCY_PRIORITIES) },
      generatedAt: { type: Date },
    },
    aiPriorityApplied: { type: Boolean, default: false },

    privacy: {
      locationRestricted: { type: Boolean, default: false },
    },

    // Anonymous / confidential reporting: when true the survivor's identity is
    // separated from the record. Our serializers NEVER include name/email/phone
    // of the reporter for anonymous events, and neither do audit side-effects.
    anonymousReport: {
      isAnonymous: { type: Boolean, default: false },
    },

    statusHistory: [StatusHistoryEntrySchema],
    overrideHistory: [
      {
        field: { type: String },
        previousValue: { type: String },
        newValue: { type: String },
        reason: { type: String, trim: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        changedAt: { type: Date, default: Date.now },
      },
    ],
    resolvedAt: { type: Date },
    cancelledAt: { type: Date },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

EmergencyEventSchema.index({ eventId: 1 }, { unique: true });
EmergencyEventSchema.index({ reportedBy: 1, createdAt: -1 });
EmergencyEventSchema.index({ status: 1, priority: 1, createdAt: -1 });
EmergencyEventSchema.index({ caseCreatedId: 1 });
EmergencyEventSchema.index({ createdAt: -1 });
EmergencyEventSchema.index({ 'locationSharedAt': 1 });

module.exports = mongoose.model('EmergencyEvent', EmergencyEventSchema);