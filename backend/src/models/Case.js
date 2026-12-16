const mongoose = require('mongoose');
const {
  CASE_TYPES,
  SENSITIVITY_LEVELS,
  CASE_STATUSES,
  CASE_PRIORITIES,
  ROLES,
  SENIOR_REVIEW_STATUSES,
  LEGAL_REVIEW_STATUSES,
  SUPER_REVIEW_STATUSES,
  COURT_REVIEW_STATUSES,
} = require('../utils/constants');

const TimelineEventSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    description: { type: String },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: Date.now },
    metadata: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: true }
);

const CaseNoteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: true }
);

const InvestigationActivitySchema = new mongoose.Schema(
  {
    description: { type: String, trim: true },
    date: { type: Date },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true }
);

const InvestigationFindingSchema = new mongoose.Schema(
  {
    description: { type: String, trim: true },
    severity: { type: String, trim: true },
  },
  { _id: true }
);

// Structured investigation report for a case. This is the working record an
// INVESTIGATION_OFFICER completes before the case can be submitted for review
// (status PENDING_REVIEW). A summary is required for submission. The report is
// stored as a subdocument on the case so it always travels with the case, is
// covered by the same case-level access controls, and is versioned (each
// update bumps `version`).
const InvestigationReportSchema = new mongoose.Schema(
  {
    summary: { type: String, trim: true },
    activities: [InvestigationActivitySchema],
    findings: [InvestigationFindingSchema],
    supportingDocuments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Document' }],
    supportingEvidence: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
    outstandingIssues: [{ type: String, trim: true }],
    recommendation: { type: String, trim: true },
    aiAdvisoryNotes: { type: String, trim: true },
    version: { type: Number, default: 1 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedAt: { type: Date },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    submittedAt: { type: Date },
  },
  { _id: false }
);

// One Senior Officer review round. A round is opened automatically when an
// investigator submits an investigation report (case enters PENDING_REVIEW).
// Rounds are immutable once decided: the history of approvals / send-backs /
// rejections is preserved for audit and a fresh round is opened on each new
// submission. `assignedTo` records the oversight officer at the time the round
// was opened; `reviewer` is the officer who actually decided it.
const SeniorReviewRoundSchema = new mongoose.Schema(
  {
    round: { type: Number, required: true },
    status: { type: String, enum: Object.values(SENIOR_REVIEW_STATUSES), default: SENIOR_REVIEW_STATUSES.PENDING },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date },
    comment: { type: String, trim: true },
    reportVersion: { type: Number, default: 1 },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    submittedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// One Legal Officer review round. Legal review is CONDITIONAL: a round exists
// only when an officer explicitly requested it (legalReviewRequired). A fresh
// round (N+1) is opened on each re-submission after a SEND_BACK. Rounds are
// immutable once decided, preserving the audit trail. `requester` is the
// officer who flagged the case; `reviewer` is the legal officer who decided it.
// An APPROVED legal round is the officer's evaluation of the package — it never
// closes or archives the case.
const LegalReviewRoundSchema = new mongoose.Schema(
  {
    round: { type: Number, required: true },
    status: { type: String, enum: Object.values(LEGAL_REVIEW_STATUSES), default: LEGAL_REVIEW_STATUSES.PENDING },
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    requestedAt: { type: Date, default: Date.now },
    requestReason: { type: String, trim: true },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date },
    comment: { type: String, trim: true },
  },
  { _id: false }
);

// One Super Officer (higher-command) review round. Super review is CONDITIONAL:
// a round exists only when higher-command review was explicitly required
// (superOfficerReviewRequired set by a SENIOR_OFFICER escalation or another
// documented business rule). A fresh round (N+1) is opened on each re-request
// after a SEND_BACK / decision. Rounds are immutable once decided, preserving
// the audit trail. `requester` is the officer who flagged the case for higher
// command; `reviewer` is the SUPER_OFFICER who decided it. An APPROVED round is
// supervisory/command approval of the package — it never closes or archives the
// case and never makes a legal or guilt finding.
const SuperReviewRoundSchema = new mongoose.Schema(
  {
    round: { type: Number, required: true },
    status: { type: String, enum: Object.values(SUPER_REVIEW_STATUSES), default: SUPER_REVIEW_STATUSES.PENDING },
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    requestedAt: { type: Date, default: Date.now },
    requestReason: { type: String, trim: true },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date },
    comment: { type: String, trim: true },
  },
  { _id: false }
);

// One Court-side review round. Court review is CONDITIONAL: a round exists only
// when an authorized officer explicitly requested a court-side review
// (courtReviewRequired) with a reason — never automatically by sensitivity,
// document type, or AI signals. The lifecycle is a linear read-only progression
// REQUESTED -> ASSIGNED -> ACCESSED -> RESPONSE_RECORDED -> COMPLETED.
// COURT_USER is a controlled court-side access/review role: only the court user
// assigned as the active reviewer for a round sees the case. The round is
// append-only on the case; every transition is audited. A COMPLETED court-side
// round means the court-side review concluded — it never closes or archives the
// case and never makes a guilt/verdict or investigation decision.
const CourtReviewRoundSchema = new mongoose.Schema(
  {
    round: { type: Number, required: true },
    status: { type: String, enum: Object.values(COURT_REVIEW_STATUSES), default: COURT_REVIEW_STATUSES.REQUESTED },
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    requestedAt: { type: Date, default: Date.now },
    requestReason: { type: String, trim: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: { type: Date },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    accessedAt: { type: Date },
    response: { type: String, trim: true },
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    respondedAt: { type: Date },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    completedAt: { type: Date },
  },
  { _id: false }
);

const CaseSchema = new mongoose.Schema(
  {
    caseNumber: { type: String, unique: true, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    type: { type: String, enum: Object.values(CASE_TYPES), required: true },
    category: { type: String, trim: true },
    status: { type: String, enum: Object.values(CASE_STATUSES), default: CASE_STATUSES.DRAFT },
    priority: { type: String, enum: Object.values(CASE_PRIORITIES), default: CASE_PRIORITIES.MEDIUM },
    sensitivity: { type: String, enum: Object.values(SENSITIVITY_LEVELS), default: SENSITIVITY_LEVELS.NORMAL },
    location: { type: String, trim: true },
    incidentDate: { type: Date },
    reportedDate: { type: Date, default: Date.now },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedOfficers: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        role: { type: String, enum: Object.values(ROLES) },
        assignedAt: { type: Date, default: Date.now },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    assignedTeam: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    investigators: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    seniorOfficer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    superOfficer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    relatedPersons: [
      {
        name: { type: String, trim: true },
        role: { type: String, trim: true },
        contact: { type: String, trim: true },
        notes: { type: String, trim: true },
      },
    ],
    relatedDocuments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Document' }],
    relatedEvidence: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
    relatedSafetyReports: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SafetyReport' }],
    tags: [{ type: String, trim: true }],
    notes: [CaseNoteSchema],
    investigationReport: { type: InvestigationReportSchema, default: null },
    seniorReviews: [SeniorReviewRoundSchema],
    legalReviewRequired: { type: Boolean, default: false },
    legalReviewReason: { type: String, trim: true },
    legalReviewRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    legalReviews: [LegalReviewRoundSchema],
    superOfficerReviewRequired: { type: Boolean, default: false },
    superOfficerReviewReason: { type: String, trim: true },
    superOfficerReviewRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    superReviews: [SuperReviewRoundSchema],
    courtReviewRequired: { type: Boolean, default: false },
    courtReviewReason: { type: String, trim: true },
    courtReviewRequestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    courtReviews: [CourtReviewRoundSchema],
    timeline: [TimelineEventSchema],
    workflowHistory: [
      {
        action: { type: String },
        performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        timestamp: { type: Date, default: Date.now },
        notes: { type: String },
        fromState: { type: String },
        toState: { type: String },
      },
    ],
    closedAt: { type: Date },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    closureReason: { type: String, trim: true },
    archivedAt: { type: Date },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    archiveReason: { type: String, trim: true },
    closingSummary: { type: String },
    legalHold: { type: Boolean, default: false },
    legalHoldReason: { type: String },
    legalHoldPlacedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    legalHoldPlacedAt: { type: Date },
    retentionPolicy: { type: String, default: null },
    retentionUntil: { type: Date, default: null },
    deleted: {
      isDeleted: { type: Boolean, default: false },
      deletedAt: { type: Date },
      deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      reason: { type: String, trim: true },
    },
  },
  { timestamps: true }
);

CaseSchema.index({ caseNumber: 1 });
CaseSchema.index({ status: 1 });
CaseSchema.index({ priority: 1 });
CaseSchema.index({ sensitivity: 1 });
CaseSchema.index({ type: 1 });
CaseSchema.index({ createdBy: 1 });
CaseSchema.index({ createdAt: -1 });
CaseSchema.index({ 'assignedOfficers.userId': 1 });
CaseSchema.index({ investigators: 1 });
CaseSchema.index({ assignedTeam: 1 });
CaseSchema.index({ seniorOfficer: 1 });
CaseSchema.index({ superOfficer: 1 });
CaseSchema.index({ 'courtReviews.assignedTo': 1 });
CaseSchema.index({ 'courtReviews.status': 1 });
CaseSchema.index({ 'deleted.isDeleted': 1 });

module.exports = mongoose.model('Case', CaseSchema);