const mongoose = require('mongoose');
const { randomUUID: uuidv4 } = require('node:crypto');
const {
  FORENSIC_REQUEST_STATUSES,
} = require('../utils/constants');

// A single technical finding recorded against the request. Findings describe
// what examination was performed and what was observed; they are technical
// examination findings, never legal conclusions (no guilt/proof language).
const ForensicRequestFindingSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    evidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evidence', default: null },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    toolOrMethod: { type: String, trim: true, default: null },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ForensicExaminationRequestSchema = new mongoose.Schema(
  {
    forensicRequestId: { type: String, default: () => uuidv4(), unique: true },
    requestNumber: { type: String, unique: true, trim: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true, immutable: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    requestedAt: { type: Date, default: Date.now, immutable: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: { type: Date, default: null },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requestedEvidence: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
    requestedDocuments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Document' }],
    reason: { type: String, required: true, trim: true },
    examinationScope: { type: String, trim: true, default: null },
    status: {
      type: String,
      enum: Object.values(FORENSIC_REQUEST_STATUSES),
      default: FORENSIC_REQUEST_STATUSES.REQUESTED,
    },
    findings: { type: [ForensicRequestFindingSchema], default: [] },
    limitations: [{ type: String, trim: true }],
    conclusion: { type: String, trim: true, default: null },
    // Derived examination artifacts (e.g. a forensic report document uploaded
    // to the case). These are clearly distinct from the original evidence that
    // is merely referenced via requestedEvidence / requestedDocuments.
    artifacts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Document' }],
    completedAt: { type: Date, default: null },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    lastUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ForensicExaminationRequestSchema.index({ caseId: 1 });
ForensicExaminationRequestSchema.index({ caseId: 1, createdAt: -1 });
ForensicExaminationRequestSchema.index({ status: 1 });
ForensicExaminationRequestSchema.index({ assignedTo: 1 });
ForensicExaminationRequestSchema.index({ requestedBy: 1 });
ForensicExaminationRequestSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ForensicExaminationRequest', ForensicExaminationRequestSchema);