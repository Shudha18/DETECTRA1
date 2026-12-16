const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  WORKFLOW_STATES,
  DOCUMENT_TYPES,
  DOCUMENT_STATUSES,
  AI_STATUSES,
  VERIFICATION_STATUSES,
  SENSITIVITY_LEVELS,
} = require('../utils/constants');

const FileHashSchema = new mongoose.Schema(
  {
    algorithm: { type: String, default: 'SHA-256', immutable: true },
    hash: { type: String, required: true, immutable: true },
    timestamp: { type: Date, default: Date.now, immutable: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', immutable: true },
  },
  { _id: false }
);

const QualityIndicatorsSchema = new mongoose.Schema(
  {
    imageClarity: { type: String },
    ocrConfidence: { type: Number },
    readability: { type: String },
    missingPages: { type: Number },
    rotation: { type: Number },
    blurIndicator: { type: Boolean },
    incompleteScan: { type: Boolean },
    assessedAt: { type: Date },
    modelName: { type: String },
    modelVersion: { type: String },
  },
  { _id: false }
);

/**
 * AI-assisted analysis sub-schema. All values are ADVISORY — they are produced
 * by the AI pipeline and never constitute a legal/verification decision. The
 * authorized human officer makes the final call.
 */
const AIBlockSchema = new mongoose.Schema(
  {
    page: { type: Number },
    text: { type: String },
    confidence: { type: Number },
    bbox: [Number],
  },
  { _id: false }
);

const AIOcrPageSchema = new mongoose.Schema(
  {
    page: { type: Number },
    blocks: [AIBlockSchema],
  },
  { _id: false }
);

const AIClassificationSchema = new mongoose.Schema(
  {
    documentType: { type: String },
    confidence: { type: Number },
    indicators: [String],
  },
  { _id: false }
);

const AIQualityIssueSchema = new mongoose.Schema(
  {
    type: { type: String },
    severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
    message: { type: String },
  },
  { _id: false }
);

const AISimilarityCandidateSchema = new mongoose.Schema(
  {
    documentId: { type: String },
    score: { type: Number },
    reason: { type: String },
  },
  { _id: false }
);

const AIAnomalyIndicatorSchema = new mongoose.Schema(
  {
    type: { type: String },
    severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
    description: { type: String },
  },
  { _id: false }
);

const AISignalSchema = new mongoose.Schema(
  {
    type: { type: String },
    severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
    confidence: { type: Number },
  },
  { _id: false }
);

const AIAnomalySchema = new mongoose.Schema(
  {
    anomalyScore: { type: Number },
    riskLevel: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
    indicators: [AIAnomalyIndicatorSchema],
  },
  { _id: false }
);

const AIVerificationSchema = new mongoose.Schema(
  {
    overallRisk: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
    confidence: { type: Number },
    recommendation: { type: String },
    signals: [AISignalSchema],
  },
  { _id: false }
);

const AIExtractedFieldSchema = new mongoose.Schema(
  {
    value: { type: mongoose.Schema.Types.Mixed },
    confidence: { type: Number },
  },
  { _id: false }
);

const AIResultsSchema = new mongoose.Schema(
  {
    ocrText: { type: String },
    ocrConfidence: { type: Number },
    pages: [AIOcrPageSchema],
    classification: AIClassificationSchema,
    qualityScore: { type: Number },
    qualityIssues: [AIQualityIssueSchema],
    similarityScore: { type: Number },
    exactDuplicate: { type: Boolean, default: false },
    duplicateCandidates: [AISimilarityCandidateSchema],
    anomaly: AIAnomalySchema,
    fields: { type: Map, of: AIExtractedFieldSchema },
    verification: AIVerificationSchema,
    modelVersion: { type: String },
    processedAt: { type: Date },
    documentVersion: { type: Number },
  },
  { _id: false }
);

const AIPhaseSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED'] },
    startedAt: { type: Date },
    completedAt: { type: Date },
    error: { type: String },
    detail: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: false }
);

const AIProcessingSchema = new mongoose.Schema(
  {
    processingStartedAt: { type: Date },
    processingCompletedAt: { type: Date },
    modelName: { type: String },
    modelVersion: { type: String },
    confidence: { type: Number },
    errorStatus: { type: String },
    errorMessage: { type: String },
    jobId: { type: String },
    phases: { type: Map, of: AIPhaseSchema },
  },
  { _id: false }
);

const VerificationHistorySchema = new mongoose.Schema(
  {
    action: { type: String },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: Date.now },
    notes: { type: String },
  },
  { _id: false }
);

const DocumentSchema = new mongoose.Schema(
  {
    documentId: { type: String, default: () => uuidv4(), unique: true },
    documentNumber: { type: String, unique: true, trim: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    documentType: { type: String, enum: Object.values(DOCUMENT_TYPES), required: true },
    category: { type: String, trim: true },
    originalFileName: { type: String, trim: true },
    storedFileName: { type: String },
    storageReference: { type: String },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true },
    fileHash: { type: FileHashSchema, required: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    uploadedAt: { type: Date, default: Date.now, immutable: true },
    status: {
      type: String,
      enum: Object.values(DOCUMENT_STATUSES),
      default: DOCUMENT_STATUSES.UPLOADED,
    },
    sensitivity: { type: String, enum: Object.values(SENSITIVITY_LEVELS), required: true },
    version: { type: Number, default: 1 },
    currentVersion: { type: Boolean, default: true },
    parentDocumentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    versionRootId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    aiStatus: {
      type: String,
      enum: Object.values(AI_STATUSES),
      default: AI_STATUSES.NOT_STARTED,
    },
    aiJobId: { type: String },
    aiProcessedAt: { type: Date },
    ocrStatus: {
      type: String,
      enum: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'NOT_APPLICABLE'],
      default: 'PENDING',
    },
    aiResults: { type: AIResultsSchema, default: null },
    aiProcessing: { type: AIProcessingSchema, default: null },
    quality: { type: QualityIndicatorsSchema },
    verificationStatus: {
      type: String,
      enum: [...Object.values(VERIFICATION_STATUSES), null],
      default: null,
    },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    rejectionReason: { type: String, trim: true },
    verificationHistory: [VerificationHistorySchema],
    tags: [{ type: String, trim: true }],
    metadata: { type: mongoose.Schema.Types.Mixed },
    integrityStatus: {
      type: String,
      enum: ['NEVER_CHECKED', 'INTACT', 'MISMATCH', 'FILE_MISSING', null],
      default: 'NEVER_CHECKED',
    },
    lastIntegrityCheck: {
      checkedAt: { type: Date },
      intact: { type: Boolean },
      storedHash: { type: String },
      calculatedHash: { type: String },
      checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    },
    tamperFlaggedAt: { type: Date },
    tamperFlaggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    currentWorkflowState: {
      type: String,
      enum: Object.values(WORKFLOW_STATES),
      default: WORKFLOW_STATES.DRAFT,
    },
    workflowHistory: [
      {
        actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        action: { type: String },
        fromState: { type: String },
        toState: { type: String },
        timestamp: { type: Date, default: Date.now },
        notes: { type: String },
      },
    ],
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

// Performance indexes (document lists are paginated; never load whole files)
DocumentSchema.index({ documentId: 1 });
DocumentSchema.index({ documentNumber: 1 });
DocumentSchema.index({ caseId: 1 });
DocumentSchema.index({ caseId: 1, createdAt: -1 });
DocumentSchema.index({ 'fileHash.hash': 1 });
DocumentSchema.index({ status: 1 });
DocumentSchema.index({ documentType: 1 });
DocumentSchema.index({ sensitivity: 1 });
DocumentSchema.index({ uploadedBy: 1 });
DocumentSchema.index({ createdAt: -1 });
DocumentSchema.index({ currentWorkflowState: 1 });
DocumentSchema.index({ versionRootId: 1, version: 1 });

module.exports = mongoose.model('Document', DocumentSchema);