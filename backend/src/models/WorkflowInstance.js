/**
 * Workflow Instance — a running/runtime snapshot of a workflow for one entity.
 *
 * The instance embeds the definition snapshot (version + steps) it started
 * under, the immutable append-only history of every action, and the current
 * step. Status is always server-controlled (see WORKFLOW_STATUS_TRANSITIONS).
 */
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const {
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_STATUSES,
  WORKFLOW_STATUSES,
  ROLES,
  ACTION_TYPES,
  WORKFLOW_STEP_TYPES,
} = require('../utils/constants');

const WorkflowStepSnapshotSchema = new mongoose.Schema(
  {
    stepNumber: { type: Number, required: true },
    name: { type: String, trim: true },
    type: { type: String, enum: Object.values(WORKFLOW_STEP_TYPES), default: WORKFLOW_STEP_TYPES.REVIEW },
    assigneeType: { type: String, enum: ['ROLE', 'USER', 'CREATOR'], default: 'ROLE' },
    assigneeRole: { type: String, enum: [...Object.values(ROLES), null], default: null },
    assigneeUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, enum: Object.values(ACTION_TYPES), default: ACTION_TYPES.APPROVE },
    status: { type: String, enum: Object.values(WORKFLOW_STEP_STATUSES), default: WORKFLOW_STEP_STATUSES.PENDING },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
    actionTaken: { type: String, enum: [...Object.values(ACTION_TYPES), null], default: null },
    notes: { type: String, trim: true },
  },
  { _id: false }
);

const WorkflowHistoryEntrySchema = new mongoose.Schema(
  {
    action: { type: String, enum: Object.values(ACTION_TYPES), required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, default: null },
    delegatedFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    stepNumber: { type: Number, default: null },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, required: true },
    notes: { type: String, trim: true },
    reason: { type: String, trim: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const WorkflowInstanceSchema = new mongoose.Schema(
  {
    workflowId: { type: String, default: () => uuidv4(), unique: true },
    definitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkflowDefinition', required: true },
    definitionKey: { type: String, required: true, trim: true },
    definitionName: { type: String, trim: true },
    definitionVersion: { type: Number, required: true },
    // Immutable snapshot: any later definition edit never mutates this list.
    steps: { type: [WorkflowStepSnapshotSchema], default: [] },
    // Runtime enforcement flags snapshotted from the definition at start.
    flags: {
      allowSelfApproval: { type: Boolean, default: false },
      separationOfDuties: {
        preventCreatorApproval: { type: Boolean, default: true },
        preventSameRoleSequential: { type: Boolean, default: true },
      },
      delegationAllowed: { type: Boolean, default: true },
    },
    entityType: { type: String, enum: Object.values(WORKFLOW_ENTITY_TYPES), required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    status: {
      type: String,
      enum: Object.values(WORKFLOW_STATUSES),
      default: WORKFLOW_STATUSES.NOT_STARTED,
    },
    currentStepNumber: { type: Number, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    startedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    finalDecision: { type: String, enum: [...Object.values(ACTION_TYPES), null], default: null },
    history: { type: [WorkflowHistoryEntrySchema], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Performance indexes — lists are paginated and filtered by these fields.
WorkflowInstanceSchema.index({ workflowId: 1 });
WorkflowInstanceSchema.index({ entityType: 1, entityId: 1 });
WorkflowInstanceSchema.index({ caseId: 1 });
WorkflowInstanceSchema.index({ status: 1 });
WorkflowInstanceSchema.index({ 'steps.assigneeRole': 1 });
WorkflowInstanceSchema.index({ createdBy: 1 });
WorkflowInstanceSchema.index({ createdAt: -1 });
WorkflowInstanceSchema.index({ status: 1, 'steps.assigneeRole': 1, createdAt: -1 });

module.exports = mongoose.model('WorkflowInstance', WorkflowInstanceSchema);