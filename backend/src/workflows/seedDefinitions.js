/**
 * Seed workflow definitions.
 *
 * These descriptors power the dynamic, condition-based routing rules of the
 * workflow engine. They are persisted as versioned WorkflowDefinition
 * documents on first use (only when the database contains no definitions for
 * a given entity type), so operators can later edit/extend them via the API
 * without changing code.
 *
 * Selection context fields usable in `conditions` and per-step `when`:
 *   entityType, case.type, case.sensitivity, case.status, case.priority,
 *   flags.requiresForensicReview, flags.requiresLegalReview,
 *   flags.requiresSuperReview, flags.requiresCourtReview, flags.approvalLevel,
 *   document.type, document.sensitivity, evidence.type,
 *   ai.overallRisk, ai.anomalyRiskLevel, ai.similarityScore, ai.qualityScore,
 *   ai.exactDuplicate, ai.hasAnomaly
 *
 * The final "Super Officer approval" step is CONDITIONAL: it is included only
 * when higher-command review was explicitly required (requiresSuperReview) —
 * i.e. a SENIOR_OFFICER escalation or another documented business rule flagged
 * superOfficerReviewRequired. It is never included for sensitivity, document
 * type, or AI signals alone.
 */
const {
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_TYPES,
  ROLES,
  SENSITIVITY_LEVELS,
} = require('../utils/constants');

const superFinalApprovalStep = {
  name: 'Final approval',
  type: WORKFLOW_STEP_TYPES.APPROVAL,
  assigneeType: 'ROLE',
  assigneeRole: ROLES.SUPER_OFFICER,
  action: 'APPROVE',
  when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] },
};

const docConditions = {
  all: [
    { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT },
    { field: 'flags.requiresForensicReview', op: 'eq', value: false },
    { field: 'flags.requiresLegalReview', op: 'eq', value: false },
    { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.NORMAL, SENSITIVITY_LEVELS.CONFIDENTIAL] },
  ],
};

const evidenceConditions = {
  all: [
    { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.EVIDENCE },
    { field: 'flags.requiresForensicReview', op: 'eq', value: false },
    { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.NORMAL, SENSITIVITY_LEVELS.CONFIDENTIAL] },
  ],
};

const caseConditions = {
  all: [
    { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.CASE },
  ],
};

module.exports = [
  // ----- Documents -----
  {
    key: 'DOCUMENT_STANDARD',
    name: 'Document Standard Approval',
    entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
    priority: 10,
    conditions: docConditions,
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      { stepNumber: 3, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'DOCUMENT_HIGH_SENSITIVITY',
    name: 'Document High Sensitivity Approval',
    entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
    priority: 60,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT },
        { field: 'flags.requiresForensicReview', op: 'eq', value: false },
        { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.SENSITIVE, SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED] },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      {
        stepNumber: 3, name: 'Legal review', type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.LEGAL_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresLegalReview', op: 'eq', value: true }] },
      },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'DOCUMENT_AI_HIGH_RISK',
    name: 'Document AI High-Risk Forensic Path',
    entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
    priority: 80,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT },
        { field: 'ai.overallRisk', op: 'eq', value: 'HIGH' },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Forensic AI review', type: WORKFLOW_STEP_TYPES.AI_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER, action: 'FORWARD' },
      { stepNumber: 3, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'DOCUMENT_LEGAL_OR_COURT',
    name: 'Document Legal/Court Review',
    entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
    priority: 70,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT },
        { field: 'flags.requiresLegalReview', op: 'eq', value: true },
        { field: 'flags.requiresForensicReview', op: 'eq', value: false },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Legal review', type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.LEGAL_OFFICER, action: 'APPROVE' },
      {
        stepNumber: 3, name: 'Court review', type: WORKFLOW_STEP_TYPES.COURT_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.COURT_USER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresCourtReview', op: 'eq', value: true }] },
      },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },

  // ----- Evidence -----
  {
    key: 'EVIDENCE_STANDARD',
    name: 'Evidence Standard Approval',
    entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE,
    priority: 10,
    conditions: evidenceConditions,
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      { stepNumber: 3, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'EVIDENCE_FORENSIC',
    name: 'Evidence Forensic Review',
    entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE,
    priority: 80,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.EVIDENCE },
        { field: 'flags.requiresForensicReview', op: 'eq', value: true },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Forensic review', type: WORKFLOW_STEP_TYPES.FORENSIC_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER, action: 'FORWARD' },
      { stepNumber: 3, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'EVIDENCE_HIGH_SENSITIVITY',
    name: 'Evidence High Sensitivity Approval',
    entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE,
    priority: 60,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.EVIDENCE },
        { field: 'flags.requiresForensicReview', op: 'eq', value: false },
        { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.SENSITIVE, SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED] },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      {
        stepNumber: 3, name: 'Legal review', type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.LEGAL_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresLegalReview', op: 'eq', value: true }] },
      },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },

  // ----- Cases -----
  {
    key: 'CASE_STANDARD',
    name: 'Case Standard Approval',
    entityType: WORKFLOW_ENTITY_TYPES.CASE,
    priority: 10,
    conditions: caseConditions,
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      { stepNumber: 3, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
  {
    key: 'CASE_HIGH_SENSITIVITY',
    name: 'Case High Sensitivity Approval',
    entityType: WORKFLOW_ENTITY_TYPES.CASE,
    priority: 60,
    conditions: {
      all: [
        { field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.CASE },
        { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.SENSITIVE, SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED] },
      ],
    },
    steps: [
      { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: 'SUBMIT' },
      { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: 'APPROVE' },
      {
        stepNumber: 3, name: 'Legal review', type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.LEGAL_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresLegalReview', op: 'eq', value: true }] },
      },
      { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: 'APPROVE',
        when: { all: [{ field: 'flags.requiresSuperReview', op: 'eq', value: true }] } },
    ],
  },
];