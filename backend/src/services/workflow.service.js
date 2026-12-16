/**
 * Workflow Service
 *
 * Dynamic multi-level workflow & approval engine:
 *  - configurable, versioned WorkflowDefinitions (rules + steps)
 *  - condition-based definition selection (entity/case type, sensitivity,
 *    AI risk/anomaly signals, required forensic/legal/court review)
 *  - server-controlled instance lifecycle (WORKFLOW_STATUS_TRANSITIONS)
 *  - actions: SUBMIT, FORWARD, APPROVE, REJECT, SEND_BACK, REQUEST_CORRECTION,
 *    RESUBMIT, CANCEL (REJECT requires a real reason)
 *  - ACL: permission -> case access -> sensitivity clearance (IDOR protected)
 *  - no self-approval + separation of duties (configurable per definition)
 *  - auditable, expiring delegation
 *  - immutable append-only history + WORKFLOW_* audit events
 */
const mongoose = require('mongoose');
const WorkflowInstance = require('../models/WorkflowInstance');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const WorkflowDelegation = require('../models/WorkflowDelegation');
const Case = require('../models/Case');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const auditService = require('./audit.service');
const engine = require('../workflows/engine');
const SEED_DEFINITIONS = require('../workflows/seedDefinitions');
const { WORKFLOW_STATUS_TRANSITIONS } = require('../workflows/transitions');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  WORKFLOW_STATUSES,
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_STATUSES,
  ACTION_TYPES,
  SENSITIVITY_RANK,
  CASE_STATUSES,
} = require('../utils/constants');
const {
  hasPermission,
  roleClearance,
  canViewCase,
  buildCaseAccessQuery,
} = require('../utils/caseAccess');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function idRef(value) {
  if (!value) return null;
  return value._id ? String(value._id) : String(value);
}

const ENTITY_MODELS = {
  [WORKFLOW_ENTITY_TYPES.DOCUMENT]: Document,
  [WORKFLOW_ENTITY_TYPES.EVIDENCE]: Evidence,
  [WORKFLOW_ENTITY_TYPES.CASE]: Case,
};

const ACTION_PERMISSIONS = {
  [ACTION_TYPES.SUBMIT]: PERMISSIONS.WORKFLOW_SUBMIT,
  [ACTION_TYPES.FORWARD]: PERMISSIONS.WORKFLOW_FORWARD,
  [ACTION_TYPES.APPROVE]: PERMISSIONS.WORKFLOW_APPROVE,
  [ACTION_TYPES.REJECT]: PERMISSIONS.WORKFLOW_REJECT,
  [ACTION_TYPES.SEND_BACK]: PERMISSIONS.WORKFLOW_SEND_BACK,
  [ACTION_TYPES.REQUEST_CORRECTION]: PERMISSIONS.WORKFLOW_SEND_BACK,
  [ACTION_TYPES.RESUBMIT]: PERMISSIONS.WORKFLOW_SUBMIT,
  [ACTION_TYPES.CANCEL]: PERMISSIONS.WORKFLOW_CANCEL,
  [ACTION_TYPES.CORRECTION_REQUIRED]: PERMISSIONS.WORKFLOW_SEND_BACK,
};

const TERMINAL_STATUSES = [
  WORKFLOW_STATUSES.COMPLETED,
  WORKFLOW_STATUSES.CANCELLED,
];

const STEP_TERMINAL_STATUSES = [
  WORKFLOW_STEP_STATUSES.COMPLETED,
  WORKFLOW_STEP_STATUSES.SKIPPED,
];

const CANCELLABLE_STATUSES = [
  WORKFLOW_STATUSES.NOT_STARTED,
  WORKFLOW_STATUSES.IN_PROGRESS,
  WORKFLOW_STATUSES.WAITING_APPROVAL,
  WORKFLOW_STATUSES.SENT_BACK,
  WORKFLOW_STATUSES.CORRECTION_REQUIRED,
];

async function logUnauthorized(user, req, detail) {
  try {
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_UNAUTHORIZED_ATTEMPT,
      user ? user.id : null,
      'WorkflowInstance',
      null,
      { reason: detail, email: user ? user.email : null },
      req
    );
  } catch (e) {
    // auditing must never block the request path
  }
}

/**
 * History is an append-only trail; the newest entry always sorts first.
 * A secondary index-based tie-break keeps ordering deterministic for
 * entries recorded within the same millisecond.
 */
function sortedHistory(instance) {
  return (instance.history || [])
    .map((h, idx) => ({ h, idx }))
    .sort((a, b) => (new Date(b.h.timestamp) - new Date(a.h.timestamp)) || (b.idx - a.idx))
    .map((x) => x.h);
}

function requiresReason(action) {
  return [
    ACTION_TYPES.REJECT,
    ACTION_TYPES.SEND_BACK,
    ACTION_TYPES.REQUEST_CORRECTION,
  ].includes(action);
}

class WorkflowService {
  /* ------------------------------ definitions ------------------------------ */

  async listDefinitions(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflow definitions.', 403);
    }
    const query = {};
    if (filters.entityType) query.entityType = filters.entityType;
    if (filters.key) query.key = { $regex: String(filters.key), $options: 'i' };
    if (filters.isActive !== undefined && filters.isActive !== '') query.isActive = String(filters.isActive) === 'true';
    if (filters.isLatest !== undefined && filters.isLatest !== '') query.isLatest = String(filters.isLatest) === 'true';
    query.isLatest = query.isLatest !== undefined ? query.isLatest : true;

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      WorkflowDefinition.find(query)
        .sort({ entityType: 1, priority: -1, version: -1 })
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'name email role')
        .lean(),
      WorkflowDefinition.countDocuments(query),
    ]);
    return {
      definitions: this._serializeDefinitions(items),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async getDefinition(definitionId, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflow definitions.', 403);
    }
    const def = await WorkflowDefinition.findById(definitionId)
      .populate('createdBy', 'name email role')
      .lean();
    if (!def) throw httpError('Workflow definition not found.', 404);
    return this._serializeDefinitions([def])[0];
  }

  _validateDefinitionShape(data) {
    if (!data.key || !String(data.key).trim()) throw httpError('Definition key is required.', 400);
    if (!data.name || !String(data.name).trim()) throw httpError('Definition name is required.', 400);
    if (!Object.values(WORKFLOW_ENTITY_TYPES).includes(data.entityType)) {
      throw httpError('Valid entityType is required.', 400);
    }
    if (!Array.isArray(data.steps) || data.steps.length < 1) {
      throw httpError('At least one workflow step is required.', 400);
    }
    if (data.conditions) {
      const res = engine.validateConditionTree(data.conditions, 'conditions');
      if (!res.valid) throw httpError(res.error, 400);
    }
    data.steps.forEach((step, index) => {
      if (!step.name) throw httpError(`Step ${index + 1} requires a name.`, 400);
      if (step.when) {
        const res = engine.validateConditionTree(step.when, `steps[${index}].when`);
        if (!res.valid) throw httpError(res.error, 400);
      }
    });
  }

  async createDefinition(data, user, req) {
    if (!hasPermission(user, PERMISSIONS.ADMIN_MANAGE)) {
      throw httpError('Only administrators can create workflow definitions.', 403);
    }
    this._validateDefinitionShape(data);
    const existing = await WorkflowDefinition.findOne({ key: data.key, entityType: data.entityType });
    if (existing) {
      throw httpError(`A definition with key "${data.key}" already exists. Use update to create a new version.`, 409);
    }
    const def = await WorkflowDefinition.create({
      key: String(data.key).trim(),
      name: String(data.name).trim(),
      description: data.description || undefined,
      entityType: data.entityType,
      version: 1,
      isLatest: true,
      isActive: data.isActive !== false,
      conditions: data.conditions || null,
      steps: data.steps,
      flags: {
        allowSelfApproval: Boolean(data.flags && data.flags.allowSelfApproval),
        separationOfDuties: {
          preventCreatorApproval: data.flags && data.flags.separationOfDuties
            ? data.flags.separationOfDuties.preventCreatorApproval !== false
            : true,
          preventSameRoleSequential: data.flags && data.flags.separationOfDuties
            ? data.flags.separationOfDuties.preventSameRoleSequential !== false
            : true,
        },
        delegationAllowed: data.flags && data.flags.delegationAllowed !== undefined
          ? Boolean(data.flags.delegationAllowed)
          : true,
      },
      priority: Number(data.priority) || 10,
      createdBy: user.id,
      source: 'MANUAL',
    });
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_DEFINITION_CREATED,
      user.id,
      'WorkflowDefinition',
      def._id,
      { key: def.key, entityType: def.entityType, version: def.version },
      req
    );
    return this.getDefinition(def._id, user, req);
  }

  async updateDefinition(definitionId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.ADMIN_MANAGE)) {
      throw httpError('Only administrators can update workflow definitions.', 403);
    }
    const current = await WorkflowDefinition.findById(definitionId);
    if (!current) throw httpError('Workflow definition not found.', 404);
    if (data.key !== undefined && data.key !== current.key) {
      const clash = await WorkflowDefinition.findOne({ key: data.key, entityType: current.entityType });
      if (clash) throw httpError('Definition key already exists.', 409);
    }
    this._validateDefinitionShape({
      key: data.key !== undefined ? data.key : current.key,
      name: data.name !== undefined ? data.name : current.name,
      entityType: current.entityType,
      conditions: data.conditions !== undefined ? data.conditions : current.conditions,
      steps: data.steps !== undefined ? data.steps : current.toObject().steps,
    });

    // Versioning: the running instance snapshots are never mutated.
    await WorkflowDefinition.updateMany(
      { key: current.key, entityType: current.entityType },
      { $set: { isLatest: false } }
    );
    const nextVersion = (current.version || 1) + 1;
    const next = await WorkflowDefinition.create({
      key: data.key !== undefined ? String(data.key).trim() : current.key,
      name: data.name !== undefined ? String(data.name).trim() : current.name,
      description: data.description !== undefined ? data.description : current.description,
      entityType: current.entityType,
      version: nextVersion,
      isLatest: true,
      isActive: data.isActive !== undefined ? Boolean(data.isActive) : current.isActive,
      conditions: data.conditions !== undefined ? data.conditions : current.conditions,
      steps: data.steps !== undefined ? data.steps : current.toObject().steps,
      flags: data.flags ? {
        allowSelfApproval: Boolean(data.flags.allowSelfApproval),
        separationOfDuties: {
          preventCreatorApproval: data.flags.separationOfDuties
            ? data.flags.separationOfDuties.preventCreatorApproval !== false
            : (current.flags.separationOfDuties ? current.flags.separationOfDuties.preventCreatorApproval : true),
          preventSameRoleSequential: data.flags.separationOfDuties
            ? data.flags.separationOfDuties.preventSameRoleSequential !== false
            : (current.flags.separationOfDuties ? current.flags.separationOfDuties.preventSameRoleSequential : true),
        },
        delegationAllowed: data.flags.delegationAllowed !== undefined
          ? Boolean(data.flags.delegationAllowed)
          : (current.flags ? current.flags.delegationAllowed !== false : true),
      } : current.flags,
      priority: data.priority !== undefined ? Number(data.priority) || 10 : (current.priority || 10),
      createdBy: current.createdBy,
      updatedBy: user.id,
      source: current.source || 'MANUAL',
    });
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_DEFINITION_UPDATED,
      user.id,
      'WorkflowDefinition',
      next._id,
      { key: next.key, entityType: next.entityType, fromVersion: current.version, toVersion: nextVersion },
      req
    );
    return this.getDefinition(next._id, user, req);
  }

  async deactivateDefinition(definitionId, user, req) {
    if (!hasPermission(user, PERMISSIONS.ADMIN_MANAGE)) {
      throw httpError('Only administrators can deactivate workflow definitions.', 403);
    }
    const def = await WorkflowDefinition.findById(definitionId);
    if (!def) throw httpError('Workflow definition not found.', 404);
    const res = await WorkflowDefinition.updateMany(
      { key: def.key, entityType: def.entityType },
      { $set: { isActive: false } }
    );
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_DEFINITION_DEACTIVATED,
      user.id,
      'WorkflowDefinition',
      def._id,
      { key: def.key, entityType: def.entityType, matched: res.modifiedCount || 0 },
      req
    );
    return { _id: def._id, key: def.key, isActive: false };
  }

  async resolveDefinitions(entityType, contextInput, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflow definitions.', 403);
    }
    if (!Object.values(WORKFLOW_ENTITY_TYPES).includes(entityType)) {
      throw httpError('Valid entityType is required.', 400);
    }
    this._validateContextInput(contextInput);
    const ctx = engine.buildContext({
      entityType,
      caseDoc: contextInput.case,
      entityDoc: contextInput.entity,
    });
    const defs = await WorkflowDefinition.find({
      entityType,
      isActive: true,
      isLatest: true,
    }).lean();
    const matching = engine.matchingDefinitions(defs, ctx);
    return { matched: this._serializeDefinitions(matching.map((d) => ({ ...d, _id: d._id, status: 'match' }))) };
  }

  _validateContextInput(ctx) {
    if (!ctx || !ctx.case || !ctx.case.sensitivity) {
      throw httpError('A case context (case.sensitivity) is required.', 400);
    }
  }

  /* ------------------------------ seed support ------------------------------ */

  async _ensureSeedDefinitions(entityType) {
    const existingCount = await WorkflowDefinition.countDocuments({ entityType });
    if (existingCount > 0) return;
    const seeds = SEED_DEFINITIONS.filter((s) => s.entityType === entityType);
    if (seeds.length === 0) return;
    const seedActor = new mongoose.Types.ObjectId('000000000000000000000000');
    await WorkflowDefinition.insertMany(
      seeds.map((seed) => ({
        ...seed,
        version: 1,
        isLatest: true,
        isActive: true,
        source: 'SEED',
        createdBy: seedActor,
        flags: {
          allowSelfApproval: false,
          separationOfDuties: { preventCreatorApproval: true, preventSameRoleSequential: true },
          delegationAllowed: true,
        },
      }))
    );
  }

  /* ------------------------------- entities -------------------------------- */

  async _loadContextForEntity(entityType, entityId) {
    const Model = ENTITY_MODELS[entityType];
    if (!Model) throw httpError('Invalid entity type.', 400);
    const entityDoc = await Model.findById(entityId);
    if (!entityDoc) throw httpError('Entity not found.', 404);
    let caseDoc;
    let caseId;
    if (entityType === WORKFLOW_ENTITY_TYPES.CASE) {
      caseDoc = entityDoc;
      caseId = entityDoc._id;
    } else {
      caseId = entityDoc.caseId;
      caseDoc = await Case.findById(caseId);
    }
    if (!caseDoc) throw httpError('The parent case for this entity could not be found.', 404);
    return { entityDoc, caseDoc, caseId };
  }

  async _assertEntityAccess(entityType, entityId, user, req, action) {
    const { entityDoc, caseDoc, caseId } = await this._loadContextForEntity(entityType, entityId);
    if (caseDoc.deleted && caseDoc.deleted.isDeleted) {
      throw httpError('This case is deleted.', 404);
    }
    if (!canViewCase(user, caseDoc)) {
      await logUnauthorized(user, req, `${action} denied (case access)`);
      throw httpError('You do not have access to this case.', 403);
    }
    const entitySensitivity = entityDoc.sensitivity || caseDoc.sensitivity;
    if (SENSITIVITY_RANK[entitySensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      await logUnauthorized(user, req, `${action} denied (sensitivity clearance)`);
      throw httpError('You do not have the required clearance for this entity.', 403);
    }
    return { entityDoc, caseDoc, caseId };
  }

  async _resolveInstance(instanceId) {
    return WorkflowInstance.findById(instanceId)
      .populate('createdBy', 'name email role')
      .populate('steps.completedBy', 'name email role')
      .populate('history.actor', 'name email role');
  }

  async _assertCanViewInstance(instance, user, req, action) {
    return this._assertEntityAccess(instance.entityType, instance.entityId, user, req, action);
  }

  /* ------------------------------- instances ------------------------------- */

  async startWorkflow({ entityType, entityId, user, req }) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_CREATE)) {
      throw httpError('Insufficient permissions to start workflows.', 403);
    }
    if (!Object.values(WORKFLOW_ENTITY_TYPES).includes(entityType)) {
      throw httpError('Valid entityType is required.', 400);
    }
    const { entityDoc, caseDoc, caseId } = await this._assertEntityAccess(entityType, entityId, user, req, 'start');

    if (caseDoc.status === 'ARCHIVED') {
      throw httpError('Cannot start a workflow for an archived case.', 400);
    }

    const existingActive = await WorkflowInstance.findOne({
      entityType,
      entityId,
      status: { $nin: TERMINAL_STATUSES },
      isActive: true,
    }).lean();
    if (existingActive) {
      throw httpError('An active workflow already exists for this entity.', 409);
    }

    await this._ensureSeedDefinitions(entityType);
    const candidates = await WorkflowDefinition.find({ entityType, isActive: true, isLatest: true }).lean();
    if (candidates.length === 0) {
      throw httpError('No active workflow definition exists for this entity type.', 400);
    }

    const ctx = engine.buildContext({ entityType, caseDoc, entityDoc });
    const definition = engine.selectDefinition(candidates, ctx);
    if (!definition) {
      throw httpError('No workflow definition matches the current entity context.', 400);
    }

    const steps = engine.instantiateSteps(definition, ctx);
    if (steps.length === 0) {
      throw httpError('The selected workflow definition produced no steps.', 400);
    }

    const firstStep = steps[0];
    const autoStart = firstStep.action !== ACTION_TYPES.SUBMIT;

    const instance = await WorkflowInstance.create({
      definitionId: definition._id,
      definitionKey: definition.key,
      definitionName: definition.name,
      definitionVersion: definition.version,
      steps,
      entityType,
      entityId,
      caseId,
      status: autoStart ? WORKFLOW_STATUSES.IN_PROGRESS : WORKFLOW_STATUSES.NOT_STARTED,
      currentStepNumber: firstStep.stepNumber,
      createdBy: user.id,
      flags: definition.flags || {
        allowSelfApproval: false,
        separationOfDuties: { preventCreatorApproval: true, preventSameRoleSequential: true },
        delegationAllowed: true,
      },
      startedAt: autoStart ? new Date() : null,
    });

    if (autoStart) {
      const derivedStatus = engine.deriveStatusFromCurrentStep(firstStep, instance.status);
      if (derivedStatus && derivedStatus !== instance.status && derivedStatus !== WORKFLOW_STATUSES.NOT_STARTED) {
        instance.status = derivedStatus;
      }
      instance.history.push({
        action: ACTION_TYPES.FORWARD,
        actor: user.id,
        actorRole: user.role,
        stepNumber: null,
        fromStatus: WORKFLOW_STATUSES.NOT_STARTED,
        toStatus: instance.status,
        notes: 'Workflow auto-started (definition has no submission step)',
        timestamp: new Date(),
      });
      await instance.save();
    }

    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_STARTED,
      user.id,
      'WorkflowInstance',
      instance._id,
      {
        workflowId: instance.workflowId,
        entityType,
        entityId: String(entityId),
        caseId: String(caseId),
        definitionKey: definition.key,
        definitionVersion: definition.version,
        status: instance.status,
      },
      req
    );

    return this.getInstance(instance._id, user, req);
  }

  async getInstance(instanceId, user, req, { auditView = true } = {}) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const instance = await this._resolveInstance(instanceId);
    if (!instance || !instance.isActive) throw httpError('Workflow not found.', 404);
    await this._assertCanViewInstance(instance, user, req, 'view');

    if (auditView) {
      await auditService.log(
        AUDIT_EVENTS.WORKFLOW_VIEWED,
        user.id,
        'WorkflowInstance',
        instance._id,
        { workflowId: instance.workflowId, status: instance.status },
        req
      );
    }

    const { caseDoc, entityDoc } = await this._loadContextForEntity(instance.entityType, instance.entityId);
    const history = sortedHistory(instance);
    const actions = await this._actionsForActor(instance, user);
    return this._serializeInstance(instance, history, user, { caseDoc, entityDoc, actions });
  }

  async getInstanceByEntity(entityType, entityId, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const instance = await WorkflowInstance.findOne({
      entityType,
      entityId,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .populate('createdBy', 'name email role')
      .populate('steps.completedBy', 'name email role')
      .populate('history.actor', 'name email role');
    if (!instance) return null;
    await this._assertCanViewInstance(instance, user, req, 'view');
    const { caseDoc, entityDoc } = await this._loadContextForEntity(instance.entityType, instance.entityId);
    const history = sortedHistory(instance);
    const actions = await this._actionsForActor(instance, user);
    return this._serializeInstance(instance, history, user, { caseDoc, entityDoc, actions });
  }

  async listInstances(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const allowedCases = await Case.find(buildCaseAccessQuery(user)).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id);
    const query = { isActive: true, caseId: { $in: allowedCaseIds } };
    // Entity-level clearance is enforced per page below (non-admins are
    // filtered by case scope here, then sensitivity cleared individually).
    if (filters.status) query.status = filters.status;
    if (filters.entityType) query.entityType = filters.entityType;
    if (filters.entityId) query.entityId = filters.entityId;
    if (filters.caseId) query.caseId = filters.caseId;
    if (filters.definitionKey) query.definitionKey = filters.definitionKey;
    if (filters.createdBy) query.createdBy = filters.createdBy;

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const sortWhitelist = new Set(['createdAt', '-createdAt', 'updatedAt', '-updatedAt', 'status', '-status']);
    let sort = { createdAt: -1 };
    if (filters.sortBy) {
      const raw = String(filters.sortBy).trim();
      const key = raw.startsWith('-') ? raw.slice(1) : raw;
      const synthesized = sortWhitelist.has(raw) ? raw : (sortWhitelist.has(`-${key}`) ? `-${key}` : 'createdAt');
      if (synthesized.startsWith('-')) sort = { [synthesized.slice(1)]: -1 };
      else sort = { [synthesized]: 1 };
    }

    const [raw, total] = await Promise.all([
      WorkflowInstance.find(query)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'name email role')
        .populate('steps.completedBy', 'name email role')
        .populate('history.actor', 'name email role')
        .lean(),
      WorkflowInstance.countDocuments(query),
    ]);

    const instances = [];
    for (const inst of raw) {
      try {
        const { caseDoc, entityDoc } = await this._loadContextForEntity(inst.entityType, inst.entityId);
        if (!canViewCase(user, caseDoc) && !this._instanceIsActorForView(inst, user)) continue;
        const entitySensitivity = entityDoc.sensitivity || caseDoc.sensitivity;
        if (SENSITIVITY_RANK[entitySensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) continue;
        const actions = await this._actionsForActor(inst, user);
        instances.push(this._serializeInstance(inst, inst.history || [], user, { caseDoc, entityDoc, actions }));
      } catch (err) {
        // entity may have been removed — skip silently in list views
      }
    }

    return {
      instances,
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async listPending(pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const allowedCases = await Case.find(buildCaseAccessQuery(user)).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id);

    const actionableRoles = this._rolesUserCanAct(user);
    const delegations = await WorkflowDelegation.find({
      toUser: user.id,
      isActive: true,
      $or: [{ revokedAt: null }, { revokedAt: { $exists: false } }],
      $expr: { $or: [{ $eq: ['$expiresAt', null] }, { $gt: ['$expiresAt', new Date()] }] },
    }).lean();

    const query = {
      isActive: true,
      status: { $in: [
        WORKFLOW_STATUSES.NOT_STARTED,
        WORKFLOW_STATUSES.IN_PROGRESS,
        WORKFLOW_STATUSES.WAITING_APPROVAL,
        WORKFLOW_STATUSES.SENT_BACK,
        WORKFLOW_STATUSES.CORRECTION_REQUIRED,
      ] },
      $or: [
        { createdBy: user.id },
        { 'steps.assigneeUser': user.id },
        { 'steps.assigneeRole': { $in: actionableRoles } },
        { caseId: { $in: allowedCaseIds } },
      ],
    };

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const [raw, total] = await Promise.all([
      WorkflowInstance.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'name email role')
        .populate('steps.completedBy', 'name email role')
        .populate('history.actor', 'name email role')
        .lean(),
      WorkflowInstance.countDocuments(query),
    ]);

    const instances = [];
    for (const inst of raw) {
      try {
        const { caseDoc, entityDoc } = await this._loadContextForEntity(inst.entityType, inst.entityId);
        if (!canViewCase(user, caseDoc)) continue;
        const entitySensitivity = entityDoc.sensitivity || caseDoc.sensitivity;
        if (SENSITIVITY_RANK[entitySensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) continue;
        const actions = await this._actionsForActor(inst, user, delegations);
        instances.push(this._serializeInstance(inst, inst.history || [], user, { caseDoc, entityDoc, actions }));
      } catch (err) {
        // skip entities that no longer exist
      }
    }

    return {
      instances,
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async listStartable({ entityType, search, page, limit } = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_CREATE)) {
      throw httpError('Insufficient permissions to start workflows.', 403);
    }

    const requested = (entityType && String(entityType).trim().toUpperCase()) || 'ALL';
    const singleType = requested === 'ALL' ? null : (WORKFLOW_ENTITY_TYPES[requested] || requested);
    if (singleType !== null && !Object.values(WORKFLOW_ENTITY_TYPES).includes(singleType)) {
      throw httpError('Valid entityType is required.', 400);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 15));
    const skip = (pageNum - 1) * limitNum;

    const allowedCases = await Case.find(buildCaseAccessQuery(user)).select('_id status').lean();

    // Pre-fetch every active non-terminal instance across all types so the
    // same query serves both single-type and ALL-merged paths.
    const startedRows = await WorkflowInstance.find({
      isActive: true,
      status: { $nin: TERMINAL_STATUSES },
    }).select('entityType entityId').lean();
    const startedByType = new Map(Object.values(WORKFLOW_ENTITY_TYPES).map((t) => [t, new Set()]));
    for (const row of startedRows) {
      startedByType.get(row.entityType)?.add(String(row.entityId));
    }

    const collect = async (type) => {
      const activeDefs = await WorkflowDefinition.find({ entityType: type, isActive: true, isLatest: true }).select('_id').lean();
      if (activeDefs.length === 0) return [];

      const startedIds = startedByType.get(type);
      const idsArray = [...startedIds];

      if (type === WORKFLOW_ENTITY_TYPES.CASE) {
        const query = {
          ...buildCaseAccessQuery(user),
          status: { $ne: CASE_STATUSES.ARCHIVED },
        };
        if (idsArray.length) query._id = { $nin: idsArray };
        if (search) {
          const p = String(search).trim();
          query.$or = [
            { title: { $regex: p, $options: 'i' } },
            { caseNumber: { $regex: p, $options: 'i' } },
          ];
        }
        const cases = await Case.find(query).sort({ createdAt: -1 }).lean();
        return cases.map((c) => this._serializeStartable(type, c, c));
      }

      const Model = ENTITY_MODELS[type];
      const eligibleCaseIds = allowedCases.filter((c) => c.status !== CASE_STATUSES.ARCHIVED).map((c) => c._id);
      const entityQuery = { caseId: { $in: eligibleCaseIds }, isActive: true };
      if (idsArray.length) entityQuery._id = { $nin: idsArray };
      if (search) entityQuery.title = { $regex: String(search).trim(), $options: 'i' };

      const rawEntities = await Model.find(entityQuery).lean();
      const parentIds = [...new Set(rawEntities.map((e) => String(e.caseId)))];
      const parentCases = parentIds.length ? await Case.find({ _id: { $in: parentIds } }).lean() : [];
      const caseById = new Map(parentCases.map((c) => [String(c._id), c]));

      return rawEntities
        .map((e) => {
          const caseDoc = caseById.get(String(e.caseId));
          if (!caseDoc) return null;
          return this._serializeStartable(type, e, caseDoc);
        })
        .filter(Boolean);
    };

    // ALL: gather, merge, sort by createdAt desc, then paginate.
    if (!singleType) {
      const types = Object.values(WORKFLOW_ENTITY_TYPES);
      const buckets = await Promise.all(types.map(collect));
      const merged = buckets.flat().sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });
      const total = merged.length;
      const entities = merged.slice(skip, skip + limitNum);
      return { entities, total, pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) } };
    }

    // Single type — pagination applies directly at the query level.
    const activeDefs = await WorkflowDefinition.find({ entityType: singleType, isActive: true, isLatest: true }).select('_id').lean();
    if (activeDefs.length === 0) {
      return { entities: [], total: 0, pagination: { page: pageNum, limit: limitNum, total: 0, pages: 0 } };
    }

    const idsArray = [...(startedByType.get(singleType) || [])];
    let total = 0;
    let rawEntities = [];

    if (singleType === WORKFLOW_ENTITY_TYPES.CASE) {
      const query = {
        ...buildCaseAccessQuery(user),
        status: { $ne: CASE_STATUSES.ARCHIVED },
      };
      if (idsArray.length) query._id = { $nin: idsArray };
      if (search) {
        const p = String(search).trim();
        query.$or = [
          { title: { $regex: p, $options: 'i' } },
          { caseNumber: { $regex: p, $options: 'i' } },
        ];
      }
      const [found, count] = await Promise.all([
        Case.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
        Case.countDocuments(query),
      ]);
      rawEntities = found;
      total = count;
    } else {
      const Model = ENTITY_MODELS[singleType];
      const eligibleCaseIds = allowedCases.filter((c) => c.status !== CASE_STATUSES.ARCHIVED).map((c) => c._id);
      const entityQuery = { caseId: { $in: eligibleCaseIds }, isActive: true };
      if (idsArray.length) entityQuery._id = { $nin: idsArray };
      if (search) entityQuery.title = { $regex: String(search).trim(), $options: 'i' };
      const [found, count] = await Promise.all([
        Model.find(entityQuery).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
        Model.countDocuments(entityQuery),
      ]);
      rawEntities = found;
      total = count;
    }

    if (rawEntities.length === 0) {
      return { entities: [], total, pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) } };
    }

    const parentCaseIds = [
      ...new Set(rawEntities.map((e) => (singleType === WORKFLOW_ENTITY_TYPES.CASE ? String(e._id) : String(e.caseId)))),
    ];
    const parentCases = parentCaseIds.length ? await Case.find({ _id: { $in: parentCaseIds } }).lean() : [];
    const caseById = new Map(parentCases.map((c) => [String(c._id), c]));

    const entities = [];
    for (const entity of rawEntities) {
      const caseDoc = singleType === WORKFLOW_ENTITY_TYPES.CASE ? entity : caseById.get(String(entity.caseId));
      if (!caseDoc) continue;
      const sensitivity = entity.sensitivity || caseDoc.sensitivity;
      if (SENSITIVITY_RANK[sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) continue;
      entities.push(this._serializeStartable(singleType, entity, caseDoc));
    }

    return {
      entities,
      total,
      pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
    };
  }

  _serializeStartable(entityType, entity, caseDoc) {
    const base = {
      entityType,
      entityId: String(entity._id),
      caseId: String(caseDoc._id),
      caseNumber: caseDoc.caseNumber,
      caseTitle: caseDoc.title,
      sensitivity: entity.sensitivity || caseDoc.sensitivity,
      createdAt: entity.createdAt,
    };
    if (entityType === WORKFLOW_ENTITY_TYPES.CASE) {
      return {
        ...base,
        entityNumber: entity.caseNumber,
        entityTitle: entity.title,
        type: entity.status,
        status: entity.status,
      };
    }
    return {
      ...base,
      entityNumber: entity.documentNumber || entity.evidenceNumber || null,
      entityTitle: entity.title || entity.originalFileName,
      type: entity.documentType || entity.evidenceType,
      status: entity.status,
    };
  }

  _rolesUserCanAct(user) {
    // Command-chain roles may act for lower command roles; expert tracks are
    // exact (handled by roleCanAct for single instances). For the pending
    // list query we include every role the user can act for.
    if (user.role === ROLES.SUPER_ADMIN) {
      return Object.values(ROLES);
    }
    if (user.role === ROLES.SUPER_OFFICER) {
      return [ROLES.SUPER_OFFICER, ROLES.SENIOR_OFFICER, ROLES.INVESTIGATION_OFFICER];
    }
    if (user.role === ROLES.SENIOR_OFFICER) {
      return [ROLES.SENIOR_OFFICER, ROLES.INVESTIGATION_OFFICER];
    }
    if (user.role === ROLES.INVESTIGATION_OFFICER) return [ROLES.INVESTIGATION_OFFICER];
    return [user.role];
  }

  /** True when the user is personally part of the workflow (creator, assignee, or intended role). */
  _instanceIsActorForView(instance, user, actionableRoles = this._rolesUserCanAct(user)) {
    if (instance.createdBy && String(idRef(instance.createdBy)) === String(user.id)) return true;
    if ((instance.steps || []).some((s) => s.assigneeUser && String(idRef(s.assigneeUser)) === String(user.id))) return true;
    if ((instance.steps || []).some((s) => actionableRoles.includes(s.assigneeRole))) return true;
    return false;
  }

  async getHistory(instanceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const instance = await this._resolveInstance(instanceId);
    if (!instance || !instance.isActive) throw httpError('Workflow not found.', 404);
    await this._assertCanViewInstance(instance, user, req, 'view');
    return sortedHistory(instance);
  }

  /* -------------------------------- statistics ------------------------------- */

  /**
   * Status distribution for every workflow status the backend defines.
   * Scope is the same ACL as listInstances (case access via buildCaseAccessQuery);
   * counts are computed against active, non-deleted instances only.
   */
  async getStats(user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view workflows.', 403);
    }
    const allowedCases = await Case.find(buildCaseAccessQuery(user)).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id);

    const statusCounts = {};
    Object.values(WORKFLOW_STATUSES).forEach((s) => { statusCounts[s] = 0; });

    const buckets = await WorkflowInstance.aggregate([
      { $match: { isActive: true, caseId: { $in: allowedCaseIds } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    buckets.forEach((b) => {
      if (statusCounts[b._id] !== undefined) statusCounts[b._id] = b.count;
    });

    const { total } = await this.listPending({ page: 1, limit: 1 }, user, req);
    return {
      statusCounts,
      total: Object.values(statusCounts).reduce((a, b) => a + b, 0),
      queueTotal: total,
    };
  }

  /* ------------------------------ action engine ------------------------------ */

  async performAction(instanceId, action, payload = {}, user, req) {
    if (!Object.values(ACTION_TYPES).includes(action)) {
      throw httpError('Unsupported workflow action.', 400);
    }
    if (!hasPermission(user, ACTION_PERMISSIONS[action])) {
      await logUnauthorized(user, req, `action ${action} denied (permission)`);
      throw httpError('Insufficient permissions for this workflow action.', 403);
    }

    const instance = await this._resolveInstance(instanceId);
    if (!instance || !instance.isActive) throw httpError('Workflow not found.', 404);
    await this._assertCanViewInstance(instance, user, req, `action ${action}`);

    const note = payload.notes || null;
    const reason = payload.reason || null;
    if (requiresReason(action) && !String(reason || note || '').trim()) {
      throw httpError(`A "${action === ACTION_TYPES.REJECT ? 'reason' : 'note'}" is required for this action.`, 400);
    }

    const fromStatus = instance.status;
    const currentStep = this._currentStep(instance);

    let toStatus = fromStatus;
    let completeStep = false;
    let recomputeFromStep = false;
    let delegatedFrom = null;

    switch (action) {
      case ACTION_TYPES.SUBMIT: {
        if (instance.status !== WORKFLOW_STATUSES.NOT_STARTED) {
          throw httpError(`Workflow cannot be submitted from status ${instance.status}.`, 400);
        }
        if (!currentStep || currentStep.action !== ACTION_TYPES.SUBMIT) {
          throw httpError('This workflow has no submission step to complete.', 400);
        }
        if (!this._isActorForStep(instance, currentStep, user) && user.role !== ROLES.SUPER_ADMIN) {
          throw httpError('Only the workflow creator can submit.', 403);
        }
        toStatus = WORKFLOW_STATUSES.IN_PROGRESS;
        completeStep = true;
        break;
      }
      case ACTION_TYPES.RESUBMIT: {
        if (![WORKFLOW_STATUSES.SENT_BACK, WORKFLOW_STATUSES.CORRECTION_REQUIRED].includes(instance.status)) {
          throw httpError(`Workflow can only be resubmitted after being sent back or marked for correction (current ${instance.status}).`, 400);
        }
        if (idRef(instance.createdBy) !== String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
          throw httpError('Only the workflow creator can resubmit.', 403);
        }
        toStatus = WORKFLOW_STATUSES.IN_PROGRESS;
        const pendingStep = this._currentStep(instance, true);
        if (pendingStep) {
          if ([WORKFLOW_STEP_STATUSES.SENT_BACK, WORKFLOW_STEP_STATUSES.CORRECTION_REQUIRED].includes(pendingStep.status)) {
            pendingStep.status = WORKFLOW_STEP_STATUSES.IN_PROGRESS;
            pendingStep.completedBy = null;
            pendingStep.completedAt = null;
            pendingStep.actionTaken = null;
          }
        }
        recomputeFromStep = true;
        break;
      }
      case ACTION_TYPES.CANCEL: {
        if (!CANCELLABLE_STATUSES.includes(instance.status)) {
          throw httpError(`Workflow cannot be cancelled from status ${instance.status}.`, 400);
        }
        if (idRef(instance.createdBy) !== String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
          throw httpError('Only the workflow creator or an administrator can cancel a workflow.', 403);
        }
        toStatus = WORKFLOW_STATUSES.CANCELLED;
        break;
      }
      case ACTION_TYPES.FORWARD: {
        if (![WORKFLOW_STATUSES.IN_PROGRESS, WORKFLOW_STATUSES.APPROVED].includes(instance.status)) {
          throw httpError(`Workflow cannot be forwarded from status ${instance.status}.`, 400);
        }
        if (!currentStep) throw httpError('No pending workflow step.', 400);
        if (currentStep.action !== ACTION_TYPES.FORWARD) {
          throw httpError('This step must be completed with APPROVE, not FORWARD.', 400);
        }
        ({ delegatedFrom } = await this._assertCanActOnStep(instance, currentStep, action, user, req));
        completeStep = true;
        break;
      }
      case ACTION_TYPES.APPROVE: {
        if (instance.status !== WORKFLOW_STATUSES.WAITING_APPROVAL) {
          throw httpError(`Workflow can only be approved while waiting for approval (current ${instance.status}).`, 400);
        }
        if (!currentStep) throw httpError('No pending workflow step.', 400);
        if (!engine.stepRequiresApprovalType(currentStep)) {
          throw httpError('This step does not support approval actions.', 400);
        }
        ({ delegatedFrom } = await this._assertCanActOnStep(instance, currentStep, action, user, req));
        this._assertNoSelfApproval(instance, currentStep, user, req);
        completeStep = true;
        break;
      }
      case ACTION_TYPES.REJECT:
      case ACTION_TYPES.SEND_BACK:
      case ACTION_TYPES.REQUEST_CORRECTION:
      case ACTION_TYPES.CORRECTION_REQUIRED: {
        if (instance.status !== WORKFLOW_STATUSES.WAITING_APPROVAL) {
          throw httpError(`Workflow can only be reviewed while waiting for approval (current ${instance.status}).`, 400);
        }
        if (!currentStep) throw httpError('No pending workflow step.', 400);
        if (!engine.stepRequiresApprovalType(currentStep)) {
          throw httpError('This step does not support this action.', 400);
        }
        ({ delegatedFrom } = await this._assertCanActOnStep(instance, currentStep, action, user, req));
        if (action === ACTION_TYPES.REJECT) {
          toStatus = WORKFLOW_STATUSES.REJECTED;
          currentStep.status = WORKFLOW_STEP_STATUSES.REJECTED;
          currentStep.completedBy = user.id;
          currentStep.completedAt = new Date();
          currentStep.actionTaken = action;
          currentStep.notes = reason || note || null;
          instance.finalDecision = ACTION_TYPES.REJECT;
        } else {
          const isCorrection = action === ACTION_TYPES.REQUEST_CORRECTION || action === ACTION_TYPES.CORRECTION_REQUIRED;
          toStatus = isCorrection ? WORKFLOW_STATUSES.CORRECTION_REQUIRED : WORKFLOW_STATUSES.SENT_BACK;
          currentStep.status = isCorrection ? WORKFLOW_STEP_STATUSES.CORRECTION_REQUIRED : WORKFLOW_STEP_STATUSES.SENT_BACK;
          currentStep.completedBy = null;
          currentStep.completedAt = null;
          currentStep.actionTaken = action;
          currentStep.notes = note || null;
        }
        break;
      }
      default:
        throw httpError('Unsupported workflow action.', 400);
    }

    if (toStatus !== instance.status) {
      await this._transition(instance, toStatus);
    }

    if (completeStep) {
      this._completeStep(instance, currentStep, action, user, note || reason);
      this._advanceInstance(instance, action);
    } else if (recomputeFromStep) {
      this._advanceInstance(instance, action);
    }

    if (instance.status === WORKFLOW_STATUSES.CANCELLED) instance.cancelledAt = new Date();
    if (instance.status === WORKFLOW_STATUSES.REJECTED) instance.completedAt = new Date();
    if (action === ACTION_TYPES.SUBMIT) instance.submittedAt = new Date();

    instance.history.push({
      action,
      actor: user.id,
      actorRole: user.role,
      delegatedFrom: delegatedFrom || null,
      stepNumber: currentStep ? currentStep.stepNumber : null,
      fromStatus,
      toStatus: instance.status,
      notes: note || null,
      reason: reason || null,
      timestamp: new Date(),
    });

    await instance.save();

    await this._logActionAudit(action, instance, user, fromStatus, req);

    const history = sortedHistory(instance);
    const actions = await this._actionsForActor(instance, user);
    return this._serializeInstance(instance, history, user, { actions });
  }

  _currentStep(instance, includeAll = false) {
    const pending = (instance.steps || []).find(
      (s) => includeAll || !STEP_TERMINAL_STATUSES.includes(s.status)
    );
    if (includeAll) {
      const found = (instance.steps || []).find(
        (s) => s.status === WORKFLOW_STEP_STATUSES.SENT_BACK || s.status === WORKFLOW_STEP_STATUSES.CORRECTION_REQUIRED || !STEP_TERMINAL_STATUSES.includes(s.status)
      );
      return found || pending;
    }
    return pending;
  }

  _completeStep(instance, step, action, user, notes) {
    if (!step || STEP_TERMINAL_STATUSES.includes(step.status)) {
      throw httpError('Current step is already completed or skipped.', 400);
    }
    step.status = WORKFLOW_STEP_STATUSES.COMPLETED;
    step.completedBy = user.id;
    step.completedAt = new Date();
    step.actionTaken = action;
    if (notes) step.notes = notes;
  }

  _advanceInstance(instance, lastAction) {
    const pending = (instance.steps || []).filter((s) => !STEP_TERMINAL_STATUSES.includes(s.status));
    if (pending.length === 0) {
      instance.currentStepNumber = null;
      if (instance.finalDecision === ACTION_TYPES.REJECT) {
        // REJECTED is terminal — nothing further to do.
        instance.completedAt = instance.completedAt || new Date();
        return;
      }
      if (lastAction === ACTION_TYPES.APPROVE) {
        instance.finalDecision = ACTION_TYPES.APPROVE;
        this._providedTransition(instance, WORKFLOW_STATUSES.APPROVED);
        instance.completedAt = new Date();
      } else {
        this._providedTransition(instance, WORKFLOW_STATUSES.COMPLETED);
        instance.completedAt = new Date();
      }
      return;
    }
    const next = pending[0];
    instance.currentStepNumber = next.stepNumber;
    const derived = engine.deriveStatusFromCurrentStep(next, instance.status);
    if (derived !== instance.status) {
      this._providedTransition(instance, derived);
    }
  }

  _providedTransition(instance, toStatus) {
    const allowed = WORKFLOW_STATUS_TRANSITIONS[instance.status] || [];
    if (!allowed.includes(toStatus)) {
      throw httpError(`Invalid workflow transition from ${instance.status} to ${toStatus}.`, 400);
    }
    instance.status = toStatus;
  }

  async _transition(instance, toStatus) {
    const allowed = WORKFLOW_STATUS_TRANSITIONS[instance.status] || [];
    if (!allowed.includes(toStatus)) {
      throw httpError(`Invalid workflow transition from ${instance.status} to ${toStatus}.`, 400);
    }
    instance.status = toStatus;
    return toStatus;
  }

  /**
   * Accepts a delegated action when the acting user (or SUPER_ADMIN) is not
   * the natural assignee. Returns { delegatedFrom } when a delegation applies.
   */
  async _assertCanActOnStep(instance, step, action, user, req) {
    if (this._isActorForStep(instance, step, user) || user.role === ROLES.SUPER_ADMIN) {
      return { delegatedFrom: null };
    }
    const flags = instance.flags || {};
    if (flags.delegationAllowed === false) {
      await logUnauthorized(user, req, `action ${action} denied (step assignment, delegation disabled)`);
      throw httpError('You are not assigned to this workflow step.', 403);
    }
    const delegation = await this._findDelegation(instance, step, action, user);
    if (!delegation) {
      await logUnauthorized(user, req, `action ${action} denied (step assignment)`);
      throw httpError('You are not assigned to this workflow step.', 403);
    }
    return { delegatedFrom: delegation.fromUser };
  }

  _isActorForStep(instance, step, user) {
    if (!step) return false;
    if (step.assigneeType === 'CREATOR') {
      return String(idRef(instance.createdBy)) === String(user.id);
    }
    if (step.assigneeType === 'USER') {
      return step.assigneeUser && String(idRef(step.assigneeUser)) === String(user.id);
    }
    // ROLE
    return engine.roleCanAct(step.assigneeRole, user.role);
  }

  async _findDelegation(instance, step, action, user) {
    const requiredRole = step.assigneeRole || null;
    const delegations = await WorkflowDelegation.find({
      toUser: user.id,
      isActive: true,
      $or: [{ revokedAt: null }, { revokedAt: { $exists: false } }],
      $expr: { $or: [{ $eq: ['$expiresAt', null] }, { $gt: ['$expiresAt', new Date()] }] },
    })
      .populate('fromUser', 'role isActive')
      .lean();

    const scopeMatches = (d) => {
      if (d.entityType && d.entityType !== instance.entityType) return false;
      if (d.entityId && String(d.entityId) !== String(instance.entityId)) return false;
      if (Array.isArray(d.actions) && d.actions.length > 0 && !d.actions.includes(action)) return false;
      if (requiredRole) {
        if (!d.fromUser || d.fromUser.isActive === false) return false;
        return engine.roleCanAct(requiredRole, d.fromUser.role);
      }
      return true;
    };
    return delegations.find(scopeMatches) || null;
  }

  _assertNoSelfApproval(instance, step, user, req) {
    // The administrator holds ultimate authority over every case and workflow;
    // self-approval constraints only protect against abuse by operational roles.
    if (user.role === ROLES.SUPER_ADMIN) return;

    const flags = instance.flags || {};
    const actorId = String(user.id);

    if (flags.separationOfDuties && flags.separationOfDuties.preventCreatorApproval) {
      if (String(idRef(instance.createdBy)) === actorId) {
        throw httpError('The workflow creator cannot approve their own submission (separation of duties).', 403);
      }
    }

    if (!flags.allowSelfApproval) {
      const lastEntry = (instance.history || []).slice(-1)[0];
      if (lastEntry && (String(idRef(lastEntry.actor)) === actorId)) {
        throw httpError('You cannot approve a step you last acted on (no self-approval).', 403);
      }
    }

    if (flags.separationOfDuties && flags.separationOfDuties.preventSameRoleSequential) {
      const ordered = (instance.steps || []).filter(
        (s) => s.status === WORKFLOW_STEP_STATUSES.COMPLETED
      );
      const previous = ordered[ordered.length - 1];
      if (previous && previous.assigneeRole && step.assigneeRole && previous.assigneeRole === step.assigneeRole) {
        throw httpError('Sequential approval by the same role is not allowed (separation of duties).', 403);
      }
    }
  }

  async _logActionAudit(action, instance, user, fromStatus, req) {
    const eventMap = {
      [ACTION_TYPES.SUBMIT]: AUDIT_EVENTS.WORKFLOW_SUBMITTED,
      [ACTION_TYPES.FORWARD]: AUDIT_EVENTS.WORKFLOW_FORWARDED,
      [ACTION_TYPES.APPROVE]: AUDIT_EVENTS.WORKFLOW_APPROVED,
      [ACTION_TYPES.REJECT]: AUDIT_EVENTS.WORKFLOW_REJECTED,
      [ACTION_TYPES.SEND_BACK]: AUDIT_EVENTS.WORKFLOW_SENT_BACK,
      [ACTION_TYPES.REQUEST_CORRECTION]: AUDIT_EVENTS.WORKFLOW_CORRECTION_REQUESTED,
      [ACTION_TYPES.CORRECTION_REQUIRED]: AUDIT_EVENTS.WORKFLOW_CORRECTION_REQUESTED,
      [ACTION_TYPES.RESUBMIT]: AUDIT_EVENTS.WORKFLOW_RESUBMITTED,
      [ACTION_TYPES.CANCEL]: AUDIT_EVENTS.WORKFLOW_CANCELLED,
    };
    await auditService.log(
      eventMap[action] || AUDIT_EVENTS.WORKFLOW_STARTED,
      user.id,
      'WorkflowInstance',
      instance._id,
      {
        workflowId: instance.workflowId,
        entityType: instance.entityType,
        entityId: String(instance.entityId),
        caseId: String(instance.caseId),
        action,
        fromStatus,
        toStatus: instance.status,
      },
      req
    );
  }

  /* ------------------------------ delegation ------------------------------ */

  async delegateWorkflow(data, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_DELEGATE)) {
      throw httpError('Insufficient permissions to delegate workflow authority.', 403);
    }
    if (!data.toUser) throw httpError('A delegate user is required.', 400);
    if (String(data.toUser) === String(user.id)) {
      throw httpError('You cannot delegate workflow authority to yourself.', 400);
    }
    if (data.entityType && !Object.values(WORKFLOW_ENTITY_TYPES).includes(data.entityType)) {
      throw httpError('Valid entityType is required.', 400);
    }
    const target = await requireUserActive(data.toUser);
    const delegation = await WorkflowDelegation.create({
      fromUser: user.id,
      toUser: target._id,
      entityType: data.entityType || null,
      entityId: data.entityId || null,
      actions: Array.isArray(data.actions) ? data.actions.filter((a) => Object.values(ACTION_TYPES).includes(a)) : [],
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      reason: data.reason || null,
      createdBy: user.id,
    });
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_DELEGATED,
      user.id,
      'WorkflowDelegation',
      delegation._id,
      {
        fromUser: String(user.id),
        toUser: String(target._id),
        entityType: delegation.entityType || 'ALL',
        entityId: delegation.entityId ? String(delegation.entityId) : null,
        actions: delegation.actions,
        expiresAt: delegation.expiresAt,
      },
      req
    );
    return delegation;
  }

  async revokeDelegation(delegationId, user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_DELEGATE)) {
      throw httpError('Insufficient permissions to revoke delegations.', 403);
    }
    const delegation = await WorkflowDelegation.findById(delegationId);
    if (!delegation) throw httpError('Delegation not found.', 404);
    if (String(delegation.fromUser) !== String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('You can only revoke delegations you created.', 403);
    }
    delegation.isActive = false;
    delegation.revokedAt = new Date();
    delegation.revokedBy = user.id;
    await delegation.save();
    await auditService.log(
      AUDIT_EVENTS.WORKFLOW_DELEGATION_REVOKED,
      user.id,
      'WorkflowDelegation',
      delegation._id,
      { fromUser: String(delegation.fromUser), toUser: String(delegation.toUser) },
      req
    );
    return { _id: delegation._id, revoked: true };
  }

  async listDelegations(user, req) {
    if (!hasPermission(user, PERMISSIONS.WORKFLOW_VIEW)) {
      throw httpError('Insufficient permissions to view delegations.', 403);
    }
    const query = {
      $or: [{ fromUser: user.id }, { toUser: user.id }],
    };
    return WorkflowDelegation.find(query)
      .populate('fromUser', 'name email role')
      .populate('toUser', 'name email role')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
  }

  /* ----------------------------- serialization ----------------------------- */

  async _actionsForActor(instance, user, delegations = null) {
    if (instance.createdBy && instance.createdBy._id) {
      // normalized instance docs keep createdBy populated; use idRef
    }
    const actions = new Set();
    if (TERMINAL_STATUSES.includes(instance.status)) return [];
    // Fully-decided resting states (no pending steps) are terminal for the
    // actor: APPROVED / REJECTED with a final decision recorded.
    if (instance.finalDecision && !this._currentStep(instance)) return [];

    const actorId = String(user.id);
    const isCreator = String(idRef(instance.createdBy)) === actorId;

    if (instance.status === WORKFLOW_STATUSES.NOT_STARTED) {
      const firstStep = (instance.steps || [])[0];
      if (firstStep && firstStep.action === ACTION_TYPES.SUBMIT && isCreator) actions.add(ACTION_TYPES.SUBMIT);
      if (isCreator || user.role === ROLES.SUPER_ADMIN) actions.add(ACTION_TYPES.CANCEL);
      return Array.from(actions);
    }

    if ([WORKFLOW_STATUSES.SENT_BACK, WORKFLOW_STATUSES.CORRECTION_REQUIRED].includes(instance.status)) {
      if (isCreator || user.role === ROLES.SUPER_ADMIN) actions.add(ACTION_TYPES.RESUBMIT);
      if (isCreator || user.role === ROLES.SUPER_ADMIN) actions.add(ACTION_TYPES.CANCEL);
      return Array.from(actions);
    }

    const step = this._currentStep(instance);
    if (step) {
      const canAct = this._isActorForStep(instance, step, user)
        || user.role === ROLES.SUPER_ADMIN
        || (await this._hasDelegationFor(instance, step, user, delegations));
      if (canAct) {
        if (step.action === ACTION_TYPES.FORWARD) actions.add(ACTION_TYPES.FORWARD);
        else if (step.action === ACTION_TYPES.SUBMIT) actions.add(ACTION_TYPES.SUBMIT);
        else {
          actions.add(ACTION_TYPES.APPROVE);
          actions.add(ACTION_TYPES.SEND_BACK);
          actions.add(ACTION_TYPES.REQUEST_CORRECTION);
          actions.add(ACTION_TYPES.REJECT);
        }
      }
    }
    if (isCreator || user.role === ROLES.SUPER_ADMIN) actions.add(ACTION_TYPES.CANCEL);
    return Array.from(actions);
  }

  async _hasDelegationFor(instance, step, user, delegations) {
    const existing = delegations || await WorkflowDelegation.find({
      toUser: user.id,
      isActive: true,
      $or: [{ revokedAt: null }, { revokedAt: { $exists: false } }],
      $expr: { $or: [{ $eq: ['$expiresAt', null] }, { $gt: ['$expiresAt', new Date()] }] },
    }).populate('fromUser', 'role isActive').lean();
    const requiredRole = step.assigneeRole || null;
    for (const d of existing) {
      if (d.entityType && d.entityType !== instance.entityType) continue;
      if (d.entityId && String(d.entityId) !== String(instance.entityId)) continue;
      if (requiredRole) {
        if (!d.fromUser || d.fromUser.isActive === false) continue;
        if (!engine.roleCanAct(requiredRole, d.fromUser.role)) continue;
      }
      return true;
    }
    return false;
  }

  _serializeDefinitions(defs) {
    return defs.map((d) => ({
      _id: d._id,
      key: d.key,
      name: d.name,
      description: d.description || null,
      entityType: d.entityType,
      version: d.version,
      isLatest: d.isLatest,
      isActive: d.isActive,
      priority: d.priority,
      conditions: d.conditions || null,
      steps: (d.steps || []).map((s) => ({
        stepNumber: s.stepNumber,
        name: s.name,
        type: s.type,
        assigneeType: s.assigneeType,
        assigneeRole: s.assigneeRole,
        assigneeUser: s.assigneeUser ? String(s.assigneeUser) : null,
        action: s.action,
        when: s.when || null,
      })),
      flags: d.flags || {},
      source: d.source,
      createdBy: d.createdBy ? { _id: d.createdBy, name: d.createdBy.name || null, role: d.createdBy.role || null } : null,
      updatedBy: d.updatedBy ? String(d.updatedBy) : null,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    }));
  }

  _serializeInstance(instance, history, user, extra = {}) {
    const currentStepNumber = instance.currentStepNumber
      || this._currentStep(instance)?.stepNumber
      || null;
    let actions = extra.actions || null;
    const steps = (instance.steps || []).map((s) => ({
      stepNumber: s.stepNumber,
      name: s.name,
      type: s.type,
      assigneeType: s.assigneeType,
      assigneeRole: s.assigneeRole,
      assigneeUser: s.assigneeUser ? String(idRef(s.assigneeUser)) : null,
      action: s.action,
      status: s.status,
      isCurrent: s.stepNumber === currentStepNumber,
      completedBy: s.completedBy ? { _id: idRef(s.completedBy), name: s.completedBy.name || null, role: s.completedBy.role || null } : null,
      completedAt: s.completedAt || null,
      actionTaken: s.actionTaken || null,
      notes: s.notes || null,
    }));

    const entityContext = extra.caseDoc || extra.entityDoc
      ? {
          caseId: extra.caseDoc ? String(idRef(extra.caseDoc._id)) : instance.caseId,
          caseNumber: extra.caseDoc ? extra.caseDoc.caseNumber || null : null,
          caseTitle: extra.caseDoc ? extra.caseDoc.title || null : null,
          caseStatus: extra.caseDoc ? extra.caseDoc.status || null : null,
          caseSensitivity: extra.caseDoc ? extra.caseDoc.sensitivity || null : null,
          entityTitle: extra.entityDoc ? extra.entityDoc.title || (extra.entityDoc.title !== undefined ? extra.entityDoc.title : null) : null,
        }
      : { caseId: null };

    return {
      _id: instance._id,
      workflowId: instance.workflowId,
      definitionId: instance.definitionId,
      definitionKey: instance.definitionKey,
      definitionName: instance.definitionName || null,
      definitionVersion: instance.definitionVersion,
      entityType: instance.entityType,
      entityId: String(instance.entityId),
      caseId: String(instance.caseId),
      status: instance.status,
      currentStepNumber,
      steps,
      flags: instance.flags || {},
      createdBy: instance.createdBy
        ? { _id: idRef(instance.createdBy), name: instance.createdBy.name || null, email: instance.createdBy.email || null, role: instance.createdBy.role || null }
        : { _id: null },
      finalDecision: instance.finalDecision || null,
      startedAt: instance.startedAt || null,
      submittedAt: instance.submittedAt || null,
      completedAt: instance.completedAt || null,
      cancelledAt: instance.cancelledAt || null,
      history: (history || []).map((h) => ({
        action: h.action,
        actor: h.actor ? { _id: idRef(h.actor), name: h.actor.name || null, email: h.actor.email || null, role: h.actor.role || null } : { _id: null },
        actorRole: h.actorRole || null,
        delegatedFrom: h.delegatedFrom ? String(h.delegatedFrom) : null,
        stepNumber: h.stepNumber || null,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        notes: h.notes || null,
        reason: h.reason || null,
        timestamp: h.timestamp,
      })),
      entity: entityContext,
      actionsAllowed: actions || [],
      createdAt: instance.createdAt,
      updatedAt: instance.updatedAt,
    };
  }
}

module.exports = new WorkflowService();

/* ------------------------- delegate target validation ------------------------ */

async function requireUserActive(userId) {
  const User = require('../models/User');
  const target = await User.findById(userId).select('_id name email role isActive');
  if (!target) throw httpError('The delegate user does not exist.', 404);
  if (!target.isActive) throw httpError('Cannot delegate to an inactive user.', 400);
  return target;
}