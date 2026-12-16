const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  EVIDENCE_TYPES,
  EVIDENCE_STATUSES,
  SENSITIVITY_LEVELS,
} = require('../utils/constants');

const EvidenceFileHashSchema = new mongoose.Schema(
  {
    algorithm: { type: String, default: 'SHA-256', immutable: true },
    hash: { type: String, required: true, immutable: true },
    timestamp: { type: Date, default: Date.now, immutable: true },
    computedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', immutable: true },
  },
  { _id: false }
);

const EvidenceExaminationSchema = new mongoose.Schema(
  {
    examinedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    examinedAt: { type: Date },
    purpose: { type: String, trim: true },
    notes: { type: String, trim: true },
    resultReference: { type: String, trim: true },
    completedAt: { type: Date },
  },
  { _id: false }
);

const EvidenceIntegrityCheckSchema = new mongoose.Schema(
  {
    checkedAt: { type: Date },
    intact: { type: Boolean },
    storedHash: { type: String },
    calculatedHash: { type: String },
    checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const EvidenceSchema = new mongoose.Schema(
  {
    evidenceId: { type: String, default: () => uuidv4(), unique: true },
    evidenceNumber: { type: String, unique: true, trim: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    evidenceType: { type: String, enum: Object.values(EVIDENCE_TYPES), required: true },
    category: { type: String, trim: true },
    source: { type: String, trim: true },
    collectionMethod: { type: String, trim: true },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    collectedAt: { type: Date, default: Date.now, immutable: true },
    collectionLocation: { type: String, trim: true },
    originalFileName: { type: String, trim: true },
    storedFileName: { type: String },
    storageReference: { type: String },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true },
    fileHash: { type: EvidenceFileHashSchema, required: true },
    status: {
      type: String,
      enum: Object.values(EVIDENCE_STATUSES),
      default: EVIDENCE_STATUSES.REGISTERED,
    },
    sensitivity: { type: String, enum: Object.values(SENSITIVITY_LEVELS), required: true },
    currentCustodian: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    currentCustodianRole: { type: String, default: null },
    parentEvidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evidence', default: null },
    evidenceRootId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evidence', default: null },
    isCurrent: { type: Boolean, default: true },
    sourceDocumentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    integrityStatus: {
      type: String,
      enum: ['NEVER_CHECKED', 'INTACT', 'MISMATCH', 'FILE_MISSING', null],
      default: 'NEVER_CHECKED',
    },
    lastIntegrityCheck: { type: EvidenceIntegrityCheckSchema, default: null },
    lastIntegrityCheckBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    tamperFlaggedAt: { type: Date, default: null },
    tamperFlaggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    examination: { type: EvidenceExaminationSchema, default: null },
    sealedAt: { type: Date, default: null },
    sealedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sealReason: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    tags: [{ type: String, trim: true }],
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    isActive: { type: Boolean, default: true },
    legalHold: { type: Boolean, default: false },
    legalHoldReason: { type: String },
    legalHoldPlacedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    legalHoldPlacedAt: { type: Date },
    retentionPolicy: { type: String, default: null },
    retentionUntil: { type: Date, default: null },
  },
  { timestamps: true }
);

// Performance indexes (evidence lists are paginated; never load whole files)
EvidenceSchema.index({ evidenceId: 1 });
EvidenceSchema.index({ evidenceNumber: 1 });
EvidenceSchema.index({ caseId: 1 });
EvidenceSchema.index({ caseId: 1, createdAt: -1 });
EvidenceSchema.index({ 'fileHash.hash': 1 });
EvidenceSchema.index({ status: 1 });
EvidenceSchema.index({ sensitivity: 1 });
EvidenceSchema.index({ evidenceType: 1 });
EvidenceSchema.index({ currentCustodian: 1 });
EvidenceSchema.index({ collectedBy: 1 });
EvidenceSchema.index({ evidenceRootId: 1 });
EvidenceSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Evidence', EvidenceSchema);