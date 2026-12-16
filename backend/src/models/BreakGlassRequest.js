const mongoose = require('mongoose');
const { randomUUID: uuidv4 } = require('node:crypto');

const BreakGlassRequestSchema = new mongoose.Schema(
  {
    requestId: { type: String, unique: true, default: uuidv4 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, trim: true },
    scope: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['REQUESTED', 'GRANTED', 'DENIED', 'REVOKED', 'EXPIRED'],
      default: 'REQUESTED',
    },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    expiresAt: { type: Date },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    revokedAt: { type: Date },
    notes: { type: String, trim: true },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

BreakGlassRequestSchema.index({ status: 1 });
BreakGlassRequestSchema.index({ requestedBy: 1 });
BreakGlassRequestSchema.index({ createdAt: -1 });

module.exports = mongoose.model('BreakGlassRequest', BreakGlassRequestSchema);