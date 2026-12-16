/**
 * Workflow Definition — the configurable, versioned parent of all workflows.
 *
 * Definitions are immutable snapshots of rules + steps at a given version.
 * Editing a definition creates a NEW version (previous active version is
 * superseded) and running WorkflowInstances keep the version snapshot they
 * were started under.
 */
const mongoose = require('mongoose');
const {
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_TYPES,
  ROLES,
  ACTION_TYPES,
} = require('../utils/constants');

const WorkflowConditionSchema = new mongoose.Schema(
  {
    all: [mongoose.Schema.Types.Mixed],
    any: [mongoose.Schema.Types.Mixed],
    not: mongoose.Schema.Types.Mixed,
    field: { type: String },
    op: { type: String },
    value: { type: mongoose.Schema.Types.Mixed },
  },
  { _id: false }
);

const WorkflowStepSchema = new mongoose.Schema(
  {
    stepNumber: { type: Number, required: true },
    name: { type: String, trim: true },
    type: {
      type: String,
      enum: Object.values(WORKFLOW_STEP_TYPES),
      default: WORKFLOW_STEP_TYPES.REVIEW,
    },
    assigneeType: {
      type: String,
      enum: ['ROLE', 'USER', 'CREATOR'],
      default: 'ROLE',
    },
    assigneeRole: { type: String, enum: [...Object.values(ROLES), null], default: null },
    assigneeUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    action: {
      type: String,
      enum: Object.values(ACTION_TYPES),
      default: ACTION_TYPES.APPROVE,
    },
    when: { type: mongoose.Schema.Types.Mixed, default: null },
    notes: { type: String, trim: true },
  },
  { _id: false }
);

const WorkflowDefinitionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    entityType: {
      type: String,
      enum: Object.values(WORKFLOW_ENTITY_TYPES),
      required: true,
    },
    version: { type: Number, default: 1 },
    isLatest: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    conditions: { type: mongoose.Schema.Types.Mixed, default: null },
    steps: { type: [WorkflowStepSchema], default: [] },
    flags: {
      allowSelfApproval: { type: Boolean, default: false },
      separationOfDuties: {
        preventCreatorApproval: { type: Boolean, default: true },
        preventSameRoleSequential: { type: Boolean, default: true },
      },
      delegationAllowed: { type: Boolean, default: true },
    },
    priority: { type: Number, default: 10 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    source: { type: String, enum: ['SEED', 'MANUAL'], default: 'MANUAL' },
  },
  { timestamps: true }
);

WorkflowDefinitionSchema.index({ key: 1, version: 1 }, { unique: true });
WorkflowDefinitionSchema.index({ entityType: 1, isActive: 1, isLatest: 1, priority: -1 });
WorkflowDefinitionSchema.index({ entityType: 1, isActive: 1, isLatest: 1, version: -1 });

module.exports = mongoose.model('WorkflowDefinition', WorkflowDefinitionSchema);