/**
 * Workflow Delegation — auditable, expiring delegation of workflow authority.
 *
 * A delegate may act on behalf of the assigned user for a specific entity (or
 * an entity type) and action set. Delegations can be revoked and always carry
 * the granting metadata so every delegated action is auditable.
 */
const mongoose = require('mongoose');
const {
  WORKFLOW_ENTITY_TYPES,
  ACTION_TYPES,
} = require('../utils/constants');

const WorkflowDelegationSchema = new mongoose.Schema(
  {
    fromUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    entityType: { type: String, enum: Object.values(WORKFLOW_ENTITY_TYPES), default: null },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actions: { type: [String], enum: Object.values(ACTION_TYPES), default: [] },
    expiresAt: { type: Date, default: null },
    reason: { type: String, trim: true, maxlength: 1000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

WorkflowDelegationSchema.index({ fromUser: 1, toUser: 1 });
WorkflowDelegationSchema.index({ entityType: 1, entityId: 1 });
WorkflowDelegationSchema.index({ toUser: 1, isActive: 1, expiresAt: 1 });

module.exports = mongoose.model('WorkflowDelegation', WorkflowDelegationSchema);