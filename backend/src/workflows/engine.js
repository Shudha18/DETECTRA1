/**
 * Configurable Workflow Engine.
 *
 * Replaces the original hardcoded workflow stub. Workflow definitions are
 * stored documents with versioned rules and steps. At instance start the
 * engine builds a runtime context (entity + case + AI signals) and selects
 * the matching active definition by:
 *   - entity type filter
 *   - safe condition evaluation (see conditions.js — no code from the DB)
 *   - priority, then definition version
 *
 * Running instances keep a snapshot of the definition version and step list,
 * so later definition edits never mutate active workflows.
 */
const { evaluateNode, validateConditionTree } = require('./conditions');
const {
  WORKFLOW_STATUSES,
  WORKFLOW_STEP_STATUSES,
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_TYPES,
  ROLES,
  ROLE_HIERARCHY,
  ACTION_TYPES,
  SENSITIVITY_LEVELS,
  SENSITIVITY_RANK,
} = require('../utils/constants');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/**
 * Build the evaluation context used to select definitions and (optionally)
 * skip steps at instantiation time.
 *
 * @param {Object} input
 * @param {string} input.entityType  WORKFLOW_ENTITY_TYPES value
 * @param {Object} input.caseDoc     Mongo case document
 * @param {Object} input.entityDoc   Document / Evidence / Case document
 */
function buildContext({ entityType, caseDoc, entityDoc }) {
  const caseSensitivity = (caseDoc && caseDoc.sensitivity) || SENSITIVITY_LEVELS.NORMAL;
  const sensitivityRank = SENSITIVITY_RANK[caseSensitivity] || 0;

  const ai = entityDoc && entityDoc.aiResults
    ? {
        overallRisk: (entityDoc.aiResults.verification && entityDoc.aiResults.verification.overallRisk) || null,
        confidence: (entityDoc.aiResults.verification && entityDoc.aiResults.verification.confidence) || null,
        qualityScore: entityDoc.aiResults.qualityScore != null ? entityDoc.aiResults.qualityScore : null,
        similarityScore: entityDoc.aiResults.similarityScore != null ? entityDoc.aiResults.similarityScore : null,
        exactDuplicate: Boolean(entityDoc.aiResults.exactDuplicate),
        anomalyRiskLevel: (entityDoc.aiResults.anomaly && entityDoc.aiResults.anomaly.riskLevel) || null,
        hasAnomaly: Array.isArray(entityDoc.aiResults.anomaly && entityDoc.aiResults.anomaly.indicators)
          && entityDoc.aiResults.anomaly.indicators.length > 0,
      }
    : {
        overallRisk: null,
        confidence: null,
        qualityScore: null,
        similarityScore: null,
        exactDuplicate: false,
        anomalyRiskLevel: null,
        hasAnomaly: false,
      };

  const documentCtx = entityType === WORKFLOW_ENTITY_TYPES.DOCUMENT && entityDoc
    ? {
        type: entityDoc.documentType || null,
        sensitivity: entityDoc.sensitivity || null,
        status: entityDoc.status || null,
        version: entityDoc.version || null,
      }
    : null;

  const evidenceCtx = entityType === WORKFLOW_ENTITY_TYPES.EVIDENCE && entityDoc
    ? {
        type: entityDoc.evidenceType || null,
        sensitivity: entityDoc.sensitivity || null,
        status: entityDoc.status || null,
      }
    : null;

  const caseCtx = {
    id: caseDoc && caseDoc._id ? String(caseDoc._id) : null,
    type: (caseDoc && caseDoc.type) || null,
    status: (caseDoc && caseDoc.status) || null,
    priority: (caseDoc && caseDoc.priority) || null,
    sensitivity: caseSensitivity,
    sensitivityRank,
  };

  const flags = {
    requiresForensicReview: Boolean(
      ai.overallRisk === 'HIGH'
      || ai.hasAnomaly
      || (evidenceCtx && ['FORENSIC_IMAGE', 'DEVICE_IMAGE'].includes(evidenceCtx.type))
    ),
    requiresLegalReview: Boolean(caseDoc && caseDoc.legalReviewRequired === true),
    requiresSuperReview: Boolean(caseDoc && caseDoc.superOfficerReviewRequired === true),
    // Court-side review is CONDITIONAL and controlled: engaged ONLY by the
    // explicit, audited courtReviewRequired flag set by an authorized officer —
    // never automatically by document type (COURT_DOCUMENT), sensitivity, or AI
    // signals. The workflow step is additionally `when`-gated on this flag in
    // the seed definition, so the flag alone routes work toward a court step.
    requiresCourtReview: Boolean(caseDoc && caseDoc.courtReviewRequired === true),
    requiresSeniorApproval: sensitivityRank >= 1,
    requiresSuperApproval: sensitivityRank >= 1,
    approvalLevel: sensitivityRank,
  };

  return {
    entityType,
    entityId: entityDoc && entityDoc._id ? String(entityDoc._id) : null,
    case: caseCtx,
    document: documentCtx,
    evidence: evidenceCtx,
    ai,
    flags,
  };
}

/**
 * Filter candidate definitions to those matching the given context.
 * Candidates should already be active + latest from the database.
 */
function matchingDefinitions(definitions, ctx) {
  return (definitions || [])
    .filter((def) => {
      if (!def.isActive) return false;
      if (!def.isLatest) return false;
      if (def.entityType && def.entityType !== ctx.entityType) return false;
      if (def.conditions && !evaluateNode(def.conditions, ctx)) return false;
      return true;
    })
    .sort((a, b) => {
      const pa = Number(a.priority) || 0;
      const pb = Number(b.priority) || 0;
      if (pb !== pa) return pb - pa;
      return (Number(b.version) || 1) - (Number(a.version) || 1);
    });
}

function selectDefinition(definitions, ctx) {
  return matchingDefinitions(definitions, ctx)[0] || null;
}

/**
 * Instantiate the runtime step list for an instance from a definition.
 * Steps whose `when` conditions evaluate false are skipped at start.
 */
function instantiateSteps(definition, ctx) {
  const rawSteps = Array.isArray(definition.steps) ? definition.steps : [];
  const steps = [];
  let nextNumber = 1;
  rawSteps.forEach((step) => {
    if (step.when && !evaluateNode(step.when, ctx)) {
      return;
    }
    const stepType = step.type || WORKFLOW_STEP_TYPES.REVIEW;
    const isApprovalish = [
      WORKFLOW_STEP_TYPES.REVIEW,
      WORKFLOW_STEP_TYPES.APPROVAL,
      WORKFLOW_STEP_TYPES.FORENSIC_REVIEW,
      WORKFLOW_STEP_TYPES.LEGAL_REVIEW,
      WORKFLOW_STEP_TYPES.COURT_REVIEW,
    ].includes(stepType);

    let action = step.action || (stepType === WORKFLOW_STEP_TYPES.SUBMISSION ? ACTION_TYPES.SUBMIT : ACTION_TYPES.APPROVE);
    if (isApprovalish && !action) action = ACTION_TYPES.APPROVE;
    if (stepType === WORKFLOW_STEP_TYPES.AI_REVIEW || stepType === WORKFLOW_STEP_TYPES.COMPLETION) {
      action = ACTION_TYPES.FORWARD;
    }

    steps.push({
      stepNumber: nextNumber,
      name: step.name || stepType,
      type: stepType,
      assigneeType: step.assigneeType || (step.assigneeRole ? 'ROLE' : (step.assigneeUser ? 'USER' : 'CREATOR')),
      assigneeRole: step.assigneeRole || null,
      assigneeUser: step.assigneeUser || null,
      action,
      when: step.when || null,
      status: WORKFLOW_STEP_STATUSES.PENDING,
      completedBy: null,
      completedAt: null,
      actionTaken: null,
      notes: step.notes || null,
    });
    nextNumber += 1;
    return undefined;
  });
  return steps;
}

function stepRequiresApprovalType(step) {
  return [
    WORKFLOW_STEP_TYPES.REVIEW,
    WORKFLOW_STEP_TYPES.APPROVAL,
    WORKFLOW_STEP_TYPES.FORENSIC_REVIEW,
    WORKFLOW_STEP_TYPES.LEGAL_REVIEW,
    WORKFLOW_STEP_TYPES.COURT_REVIEW,
  ].includes(step && step.type);
}

/**
 * Derive the instance status from the current pending step.
 */
function deriveStatusFromCurrentStep(currentStep, previousStatus) {
  if (!currentStep) return previousStatus;
  if (currentStep.action === ACTION_TYPES.FORWARD) return WORKFLOW_STATUSES.IN_PROGRESS;
  if (stepRequiresApprovalType(currentStep)) return WORKFLOW_STATUSES.WAITING_APPROVAL;
  return WORKFLOW_STATUSES.IN_PROGRESS;
}

/**
 * Does a role satisfy a required role? Command-chain roles may act for a
 * lower command-chain role, and the administrator may act for anyone.
 * Expert-track roles (forensic/legal/court) cannot be substituted.
 */
function roleCanAct(requiredRole, userRole) {
  if (!requiredRole) return true;
  if (userRole === ROLES.SUPER_ADMIN) return true;
  if (userRole === requiredRole) return true;
  const commandChain = [ROLES.INVESTIGATION_OFFICER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER];
  if (commandChain.includes(requiredRole) && commandChain.includes(userRole)) {
    return (ROLE_HIERARCHY[userRole] || 0) >= (ROLE_HIERARCHY[requiredRole] || 0);
  }
  return false;
}

module.exports = {
  buildContext,
  matchingDefinitions,
  selectDefinition,
  instantiateSteps,
  stepRequiresApprovalType,
  deriveStatusFromCurrentStep,
  roleCanAct,
  validateConditionTree,
  httpError,
};