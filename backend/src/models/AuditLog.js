const mongoose = require('mongoose');

const AuditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    eventType: { type: String },
    eventCategory: { type: String },
    severity: { type: String, default: 'INFO' },
    result: { type: String },
    reason: { type: String },
    actorRole: { type: String },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    targetType: { type: String },
    targetId: { type: String },
    resourceType: { type: String },
    resourceId: { type: String },
    caseId: { type: String },
    documentId: { type: String },
    evidenceId: { type: String },
    workflowId: { type: String },
    requestId: { type: String },
    sequence: { type: Number },
    previousEventHash: { type: String },
    eventHash: { type: String },
    details: { type: mongoose.Schema.Types.Mixed },
    ipAddress: { type: String },
    userAgent: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

AuditLogSchema.index({ timestamp: -1 });
AuditLogSchema.index({ performedBy: 1 });
AuditLogSchema.index({ action: 1 });
AuditLogSchema.index({ eventType: 1 });
AuditLogSchema.index({ eventCategory: 1 });
AuditLogSchema.index({ severity: 1 });
AuditLogSchema.index({ result: 1 });
AuditLogSchema.index({ sequence: 1 }, { unique: true, sparse: true });
AuditLogSchema.index({ requestId: 1 });
AuditLogSchema.index({ caseId: 1 });
AuditLogSchema.index({ documentId: 1 });
AuditLogSchema.index({ evidenceId: 1 });
AuditLogSchema.index({ workflowId: 1 });
AuditLogSchema.index({ targetType: 1, targetId: 1 });

module.exports = mongoose.model('AuditLog', AuditLogSchema);