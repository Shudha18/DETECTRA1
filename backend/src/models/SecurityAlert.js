const mongoose = require('mongoose');
const { randomUUID: uuidv4 } = require('node:crypto');

const SecurityAlertSchema = new mongoose.Schema(
  {
    alertId: { type: String, unique: true, default: uuidv4 },
    type: { type: String, required: true },
    severity: { type: String, required: true, default: 'HIGH' },
    status: {
      type: String,
      enum: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'FALSE_POSITIVE'],
      default: 'OPEN',
    },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorEmail: { type: String },
    relatedEventIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AuditLog' }],
    reason: { type: String },
    metadata: { type: mongoose.Schema.Types.Mixed },
    acknowledgedAt: { type: Date },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolution: { type: String },
    resolvedAt: { type: Date },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

SecurityAlertSchema.index({ status: 1 });
SecurityAlertSchema.index({ severity: 1 });
SecurityAlertSchema.index({ type: 1 });
SecurityAlertSchema.index({ createdAt: -1 });
SecurityAlertSchema.index({ actorId: 1 });

module.exports = mongoose.model('SecurityAlert', SecurityAlertSchema);