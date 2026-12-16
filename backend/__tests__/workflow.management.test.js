const {
  ROLES,
  PERMISSIONS,
  ACTION_TYPES,
  WORKFLOW_STATUSES,
  WORKFLOW_ENTITY_TYPES,
  WORKFLOW_STEP_TYPES,
  SENSITIVITY_LEVELS,
  DOCUMENT_TYPES,
  EVIDENCE_TYPES,
  CASE_STATUSES,
} = require('../src/utils/constants');
const engine = require('../src/workflows/engine');
const conditions = require('../src/workflows/conditions');
const seedDefinitions = require('../src/workflows/configs');
const { WORKFLOW_STATUS_TRANSITIONS } = require('../src/workflows/transitions');

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));
jest.mock('../src/models/WorkflowInstance', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/WorkflowDefinition', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
  insertMany: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock('../src/models/WorkflowDelegation', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/Document', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/Evidence', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
}));

const User = require('../src/models/User');
const WorkflowInstance = require('../src/models/WorkflowInstance');
const WorkflowDefinition = require('../src/models/WorkflowDefinition');
const WorkflowDelegation = require('../src/models/WorkflowDelegation');
const Case = require('../src/models/Case');
const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');
const auditService = require('../src/services/audit.service');
const workflowService = require('../src/services/workflow.service');

/* ------------------------------- fixtures ------------------------------- */

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, permissions: [] },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, permissions: [] },
  super: { _id: 'u-super', name: 'Super Officer', email: 'super@capstone.com', role: ROLES.SUPER_OFFICER, permissions: [] },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  officer2: { _id: 'u-off2', name: 'Second Officer', email: 'officer2@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  super2: { _id: 'u-super2', name: 'Super Officer Two', email: 'super2@capstone.com', role: ROLES.SUPER_OFFICER, permissions: [] },
  forensic: { _id: 'u-for', name: 'Forensic Officer', email: 'forensic@capstone.com', role: ROLES.FORENSIC_OFFICER, permissions: [] },
  legal: { _id: 'u-legal', name: 'Legal Officer', email: 'legal@capstone.com', role: ROLES.LEGAL_OFFICER, permissions: [] },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, permissions: [] },
  readOnly: { _id: 'u-ro', name: 'Read Only', email: 'ro@capstone.com', role: ROLES.READ_ONLY_OFFICER, permissions: [] },
};

const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const superOfficer = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const superOfficer2 = () => ({ id: users.super2._id, role: ROLES.SUPER_OFFICER, email: users.super2.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const officer2 = () => ({ id: users.officer2._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer2.email, permissions: [] });
const forensic = () => ({ id: users.forensic._id, role: ROLES.FORENSIC_OFFICER, email: users.forensic.email, permissions: [] });
const legal = () => ({ id: users.legal._id, role: ROLES.LEGAL_OFFICER, email: users.legal.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });
const readOnly = () => ({ id: users.readOnly._id, role: ROLES.READ_ONLY_OFFICER, email: users.readOnly.email, permissions: [] });

function reqFor(user = null) {
  return {
    user,
    ip: '127.0.0.1',
    get: jest.fn(() => 'jest-agent'),
    headers: { 'user-agent': 'jest' },
    params: {},
    body: {},
    query: {},
  };
}

function mockCase(overrides = {}) {
  return {
    _id: overrides._id || 'case-a',
    caseNumber: 'CASE-2026-000001',
    title: 'A case',
    type: 'CRIMINAL_INVESTIGATION',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    createdBy: users.officer._id,
    seniorOfficer: null,
    superOfficer: null,
    assignedOfficers: [],
    investigators: [],
    assignedTeam: [],
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function mockDoc(overrides = {}) {
  return {
    _id: overrides._id || 'doc-1',
    caseId: overrides.caseId || 'case-a',
    title: 'Document',
    documentType: overrides.documentType || DOCUMENT_TYPES.STATEMENT,
    sensitivity: overrides.sensitivity || SENSITIVITY_LEVELS.NORMAL,
    status: 'UPLOADED',
    uploadedBy: users.officer._id,
    aiResults: overrides.aiResults || null,
    version: 1,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function mockEvidence(overrides = {}) {
  return {
    _id: overrides._id || 'ev-1',
    caseId: overrides.caseId || 'case-a',
    evidenceType: overrides.evidenceType || EVIDENCE_TYPES.DIGITAL_DOCUMENT,
    sensitivity: overrides.sensitivity || SENSITIVITY_LEVELS.NORMAL,
    status: 'REGISTERED',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/* ------------------------- seed definition store ------------------------- */

const defSteps = {
  standard: [
    { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: ACTION_TYPES.SUBMIT },
    { stepNumber: 2, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: ACTION_TYPES.APPROVE },
    { stepNumber: 3, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
  ],
  legalCourt: [
    { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: ACTION_TYPES.SUBMIT },
    { stepNumber: 2, name: 'Legal review', type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.LEGAL_OFFICER, action: ACTION_TYPES.APPROVE },
    {
      stepNumber: 3, name: 'Court review', type: WORKFLOW_STEP_TYPES.COURT_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.COURT_USER, action: ACTION_TYPES.APPROVE,
      when: { all: [{ field: 'flags.requiresCourtReview', op: 'eq', value: true }] },
    },
    { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
  ],
  forensicEv: [
    { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: ACTION_TYPES.SUBMIT },
    { stepNumber: 2, name: 'Forensic review', type: WORKFLOW_STEP_TYPES.FORENSIC_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER, action: ACTION_TYPES.APPROVE },
    { stepNumber: 3, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: ACTION_TYPES.APPROVE },
    { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
  ],
  aiRisk: [
    { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: ACTION_TYPES.SUBMIT },
    { stepNumber: 2, name: 'Forensic AI review', type: WORKFLOW_STEP_TYPES.AI_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER, action: ACTION_TYPES.FORWARD },
    { stepNumber: 3, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: ACTION_TYPES.APPROVE },
    { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
  ],
  forensicEv: [
    { stepNumber: 1, name: 'Submit', type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR', action: ACTION_TYPES.SUBMIT },
    { stepNumber: 2, name: 'Forensic review', type: WORKFLOW_STEP_TYPES.FORENSIC_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER, action: ACTION_TYPES.FORWARD },
    { stepNumber: 3, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: ACTION_TYPES.APPROVE },
    { stepNumber: 4, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
  ],
};

function makeDef(overrides = {}, steps) {
  return {
    _id: overrides._id || 'def-id',
    key: overrides.key || 'DEF',
    name: overrides.name || 'Definition',
    entityType: overrides.entityType || WORKFLOW_ENTITY_TYPES.DOCUMENT,
    version: overrides.version || 1,
    isLatest: overrides.isLatest !== undefined ? overrides.isLatest : true,
    isActive: true,
    conditions: overrides.conditions || null,
    steps: steps || defSteps.standard,
    flags: {
      allowSelfApproval: false,
      separationOfDuties: { preventCreatorApproval: true, preventSameRoleSequential: true },
      delegationAllowed: true,
    },
    priority: overrides.priority || 10,
    createdBy: overrides.createdBy || users.sa._id,
    source: 'SEED',
    createdAt: new Date(),
    updatedAt: new Date(),
    toObject() {
      return { ...this, conditions: this.conditions ? JSON.parse(JSON.stringify(this.conditions)) : null };
    },
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
    toObject: () => ({ ...overrides, steps: (steps || defSteps.standard).map((s) => ({ ...s })), conditions: overrides.conditions || null }),
  };
}

let defs = [];
let cases = [];
let docs = [];
let evidences = [];
let instances = [];
let delegations = [];
let defSeq = 0;
let instSeq = 0;
let delSeq = 0;

function seedData() {
  cases = [
    mockCase({ _id: 'case-a', caseNumber: 'CASE-2026-000001', status: CASE_STATUSES.UNDER_INVESTIGATION, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }] }),
    mockCase({ _id: 'case-b', caseNumber: 'CASE-2026-000002', status: CASE_STATUSES.PENDING_REVIEW, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL, createdBy: users.senior._id }),
    mockCase({ _id: 'case-f', caseNumber: 'CASE-2026-000003', status: CASE_STATUSES.UNDER_INVESTIGATION, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.forensic._id, role: ROLES.FORENSIC_OFFICER }] }),
    mockCase({ _id: 'case-legal', caseNumber: 'CASE-2026-000004', status: CASE_STATUSES.PENDING_REVIEW, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL, legalReviewRequired: true, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.legal._id, role: ROLES.LEGAL_OFFICER }] }),
    mockCase({ _id: 'case-hc', caseNumber: 'CASE-2026-000005', status: CASE_STATUSES.OPEN, sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, legalReviewRequired: true, courtReviewRequired: true, superOfficerReviewRequired: true, createdBy: users.senior._id }),
    mockCase({ _id: 'case-other', caseNumber: 'CASE-2026-000006', status: CASE_STATUSES.UNDER_INVESTIGATION, createdBy: users.senior._id }),
  ];

  docs = [
    mockDoc({ _id: 'doc-1', caseId: 'case-a', documentType: DOCUMENT_TYPES.STATEMENT }),
    mockDoc({ _id: 'doc-legal', caseId: 'case-legal', documentType: DOCUMENT_TYPES.LEGAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }),
    mockDoc({ _id: 'doc-hc', caseId: 'case-hc', documentType: DOCUMENT_TYPES.COURT_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }),
    mockDoc({
      _id: 'doc-ai', caseId: 'case-f', documentType: DOCUMENT_TYPES.STATEMENT,
      aiResults: { verification: { overallRisk: 'HIGH', confidence: 0.9 }, anomaly: { riskLevel: 'HIGH', indicators: ['SIGNATURE_MISMATCH'] } },
    }),
  ];

  evidences = [
    mockEvidence({ _id: 'ev-1', caseId: 'case-f', evidenceType: EVIDENCE_TYPES.DEVICE_IMAGE }),
  ];

  defs = [
    makeDef({ _id: 'def-standard', key: 'DOCUMENT_STANDARD', name: 'Document Standard Approval', priority: 10, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { field: 'flags.requiresForensicReview', op: 'eq', value: false }, { field: 'flags.requiresLegalReview', op: 'eq', value: false }, { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.NORMAL, SENSITIVITY_LEVELS.CONFIDENTIAL] }] } }, defSteps.standard),
    makeDef({ _id: 'def-high', key: 'DOCUMENT_HIGH_SENSITIVITY', name: 'Document High Sensitivity Approval', priority: 60, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { field: 'flags.requiresForensicReview', op: 'eq', value: false }, { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.SENSITIVE, SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED] }] } }, defSteps.standard),
    makeDef({ _id: 'def-legal', key: 'DOCUMENT_LEGAL_OR_COURT', name: 'Document Legal/Court Review', priority: 70, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { field: 'flags.requiresLegalReview', op: 'eq', value: true }, { field: 'flags.requiresForensicReview', op: 'eq', value: false }] } }, defSteps.legalCourt),
    makeDef({ _id: 'def-ai', key: 'DOCUMENT_AI_HIGH_RISK', name: 'Document AI High-Risk Path', priority: 80, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { field: 'ai.overallRisk', op: 'eq', value: 'HIGH' }] } }, defSteps.aiRisk),
    makeDef({ _id: 'def-ev-standard', key: 'EVIDENCE_STANDARD', name: 'Evidence Standard', entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE, priority: 10, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.EVIDENCE }, { field: 'flags.requiresForensicReview', op: 'eq', value: false }, { field: 'case.sensitivity', op: 'in', value: [SENSITIVITY_LEVELS.NORMAL, SENSITIVITY_LEVELS.CONFIDENTIAL] }] } }, defSteps.standard),
    makeDef({ _id: 'def-ev-forensic', key: 'EVIDENCE_FORENSIC', name: 'Evidence Forensic Review', entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE, priority: 80, conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.EVIDENCE }, { field: 'flags.requiresForensicReview', op: 'eq', value: true }] } }, defSteps.forensicEv),
  ];

  instances = [];
  delegations = [];
  defSeq = 0;
  instSeq = 0;
  delSeq = 0;
}

/* --------------------------- mongo-chain helpers --------------------------- */

function getPath(object, key) {
  if (!key.includes('.')) return object[key];
  return key.split('.').reduce((o, k) => (o == null ? undefined : (Array.isArray(o) ? o.map((e) => (e == null ? undefined : e[k])) : o[k])), object);
}

function valueMatches(actual, expected) {
  if (actual && typeof actual === 'object' && actual._id !== undefined) actual = actual._id;
  if (Array.isArray(expected)) return expected.map(String).includes(String(actual));
  if (expected === null) return actual == null;
  if (Array.isArray(actual)) return actual.some((a) => valueMatches(a, expected));
  return String(actual) === String(expected);
}

function matches(object, query) {
  if (!query || typeof query !== 'object') return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$or') return expected.some((sub) => matches(object, sub));
    if (key === '$and') return expected.every((sub) => matches(object, sub));
    if (key === '$expr') return true;
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('$in' in expected) return expected.$in.map(String).includes(String(getPath(object, key)));
      if ('$nin' in expected) return !expected.$nin.map(String).includes(String(getPath(object, key)));
      if ('$ne' in expected) return String(getPath(object, key)) !== String(expected.$ne);
      if ('$gt' in expected) return Number(getPath(object, key)) > Number(expected.$gt);
      if ('$gte' in expected) return Number(getPath(object, key)) >= Number(expected.$gte);
      if ('$lt' in expected) return Number(getPath(object, key)) < Number(expected.$lt);
      if ('$lte' in expected) return Number(getPath(object, key)) <= Number(expected.$lte);
      if ('$regex' in expected) {
        const rx = new RegExp(String(expected.$regex).replace(/\^|\$/g, ''), 'i');
        return rx.test(String(getPath(object, key) || ''));
      }
      if ('$options' in expected) return true;
      return JSON.stringify(getPath(object, key)) === JSON.stringify(expected);
    }
    return valueMatches(getPath(object, key), expected);
  });
}

function chainFind(dataSource) {
  let data = dataSource;
  let sortKeys = [];
  let skipN = 0;
  let limitN = Infinity;
  const builder = {
    sort(s) { sortKeys = Object.entries(s || {}); return builder; },
    skip(n) { skipN = n || 0; return builder; },
    limit(n) { limitN = n == null ? Infinity : n; return builder; },
    select() { return builder; },
    populate() { return builder; },
    lean() {
      let arr = [...data];
      if (sortKeys.length) {
        arr = arr.sort((x, y) => {
          for (const [k, dir] of sortKeys) {
            const ax = x[k] instanceof Date ? +x[k] : String(x[k] || '');
            const ay = y[k] instanceof Date ? +y[k] : String(y[k] || '');
            if (ax < ay) return dir === -1 ? 1 : -1;
            if (ax > ay) return dir === -1 ? -1 : 1;
          }
          return 0;
        });
      }
      return arr.slice(skipN, skipN + limitN);
    },
    catch() { return builder; },
  };
  return builder;
}

function populateDoc(doc) {
  if (!doc) return doc;
  const keys = ['createdBy', 'uploadedBy'];
  keys.forEach((k) => {
    const uid = doc[k];
    const u = Object.values(users).find((x) => String(x._id) === String(uid));
    if (u) doc[k] = { _id: u._id, name: u.name, email: u.email, role: u.role };
  });
  return doc;
}

function populateInstance(inst, field) {
  if (!inst) return inst;
  if (field === 'createdBy') {
    const u = Object.values(users).find((x) => String(x._id) === String(inst.createdBy));
    if (u) inst.createdBy = { _id: u._id, name: u.name, email: u.email, role: u.role };
  }
  if (field === 'steps.completedBy') {
    (inst.steps || []).forEach((s) => {
      if (s.completedBy) {
        const u = Object.values(users).find((x) => String(x._id) === String(s.completedBy));
        if (u) s.completedBy = { _id: u._id, name: u.name, email: u.email, role: u.role };
      }
    });
  }
  if (field === 'history.actor') {
    (inst.history || []).forEach((h) => {
      if (h.actor) {
        const u = Object.values(users).find((x) => String(x._id) === String(h.actor));
        if (u) h.actor = { _id: u._id, name: u.name, email: u.email, role: u.role };
      }
    });
  }
  return inst;
}

function foundChain(found) {
  const chain = {
    populate: jest.fn((field) => { populateInstance(found, field); return chain; }),
    select: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    limit: jest.fn(() => chain),
    lean: jest.fn(() => found),
    then: (onFulfilled) => Promise.resolve(found).then(onFulfilled),
    catch: jest.fn(() => null),
  };
  return chain;
}

function mockInstance(overrides = {}) {
  const now = new Date();
  return {
    _id: overrides._id || `wf-${++instSeq}`,
    workflowId: `uuid-${instSeq}`,
    definitionId: 'def-standard',
    definitionKey: 'DOCUMENT_STANDARD',
    definitionName: 'Document Standard Approval',
    definitionVersion: 1,
    steps: [],
    flags: {
      allowSelfApproval: false,
      separationOfDuties: { preventCreatorApproval: true, preventSameRoleSequential: true },
      delegationAllowed: true,
    },
    entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
    entityId: 'doc-1',
    caseId: 'case-a',
    status: WORKFLOW_STATUSES.NOT_STARTED,
    currentStepNumber: null,
    createdBy: users.officer._id,
    startedAt: null,
    submittedAt: null,
    completedAt: null,
    cancelledAt: null,
    finalDecision: null,
    history: [],
    isActive: true,
    createdAt: now,
    updatedAt: now,
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function mockDelegation(overrides = {}) {
  const now = new Date();
  return {
    _id: overrides._id || `del-${++delSeq}`,
    fromUser: overrides.fromUser || users.super._id,
    toUser: overrides.toUser || users.officer._id,
    entityType: null,
    entityId: null,
    actions: [],
    expiresAt: null,
    reason: null,
    createdBy: overrides.fromUser || users.super._id,
    revokedAt: null,
    revokedBy: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function seedReferencedUsers() {
  const all = Object.values(users);
  User.findById.mockImplementation((id) => {
    const found = all.find((u) => String(u._id) === String(id)) || null;
    const target = found ? { _id: found._id, name: found.name, email: found.email, role: found.role, isActive: true } : null;
    return { select: jest.fn(() => Promise.resolve(target)) };
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  seedData();
  seedReferencedUsers();

  Case.findById = jest.fn((id) => {
    const found = cases.find((c) => String(c._id) === String(id)) || null;
    return foundChain(found);
  });
  Case.find = jest.fn((query = {}) => chainFind(cases.filter((c) => matches(c, query))));
  Case.findOne = jest.fn((query = {}) => {
    const found = cases.find((c) => matches(c, query)) || null;
    return foundChain(found);
  });
  Case.countDocuments = jest.fn((query = {}) =>
    Promise.resolve(cases.filter((c) => matches(c, query)).length));

  Document.findById = jest.fn((id) => {
    const found = docs.find((d) => String(d._id) === String(id)) || null;
    return foundChain(populateDoc(found));
  });
  Document.find = jest.fn((query = {}) => chainFind(docs.filter((d) => matches(d, query))));
  Document.countDocuments = jest.fn((query = {}) =>
    Promise.resolve(docs.filter((d) => matches(d, query)).length));

  Evidence.findById = jest.fn((id) => {
    const found = evidences.find((e) => String(e._id) === String(id)) || null;
    return foundChain(populateDoc(found));
  });
  Evidence.find = jest.fn((query = {}) => chainFind(evidences.filter((e) => matches(e, query))));
  Evidence.countDocuments = jest.fn((query = {}) =>
    Promise.resolve(evidences.filter((e) => matches(e, query)).length));

  WorkflowDefinition.findById = jest.fn((id) => {
    const found = defs.find((d) => String(d._id) === String(id)) || null;
    return foundChain({ ...found, toObject: found ? found.toObject : undefined, save: found ? found.save : undefined });
  });
  WorkflowDefinition.find = jest.fn((query = {}) => chainFind(defs.filter((d) => matches(d, query))));
  WorkflowDefinition.findOne = jest.fn((query = {}) => {
    if (query.$or) {
      const hit = defs.find((d) => query.$or.some((sub) => matches(d, sub)));
      return Promise.resolve(hit || null);
    }
    const found = defs.find((d) => matches(d, query)) || null;
    return Promise.resolve(found);
  });
  WorkflowDefinition.countDocuments = jest.fn((query = {}) =>
    Promise.resolve(defs.filter((d) => matches(d, query)).length));
  WorkflowDefinition.create = jest.fn(async (data) => {
    const def = makeDef({ _id: `def-${++defSeq}`, ...data }, data.steps);
    defs.push(def);
    return def;
  });
  WorkflowDefinition.insertMany = jest.fn(async (arr) => {
    const created = arr.map((d) => makeDef({ _id: `def-${++defSeq}`, ...d }, d.steps));
    defs.push(...created);
    return Promise.all(created);
  });
  WorkflowDefinition.updateMany = jest.fn(async () => ({ modifiedCount: 1 }));

  WorkflowInstance.findById = jest.fn((id) => {
    const found = instances.find((i) => String(i._id) === String(id)) || null;
    return foundChain(found);
  });
  WorkflowInstance.find = jest.fn((query = {}) => {
    const filtered = instances.filter((i) => matches(i, query));
    if (process.env.WF_DEBUG) console.log('[mock find]', JSON.stringify(query), '\\n all=', instances.map((i) => ({ _id: i._id, status: i.status, caseId: i.caseId, isActive: i.isActive, createdBy: i.createdBy, entityId: i.entityId })), '\\n filtered=', filtered.map((f) => f._id));
    return chainFind(filtered);
  });
  WorkflowInstance.findOne = jest.fn((query = {}) => {
    const found = instances.find((i) => matches(i, query)) || null;
    return foundChain(found);
  });
  WorkflowInstance.countDocuments = jest.fn((query = {}) =>
    Promise.resolve(instances.filter((i) => matches(i, query)).length));
  WorkflowInstance.create = jest.fn(async (data) => {
    const inst = mockInstance({ steps: (data.steps || []).map((s) => ({ ...s })) });
    delete inst.createdBy;
    const inst2 = { ...inst, ...data };
    instances.push(inst2);
    return inst2;
  });

  WorkflowDelegation.findById = jest.fn((id) => {
    const found = delegations.find((d) => String(d._id) === String(id)) || null;
    return foundChain(found);
  });
  WorkflowDelegation.find = jest.fn((query = {}) => {
    const chain = chainFind(delegations.filter((d) => matches(d, query)));
    const originalPopulate = chain.populate.bind(chain);
    chain.populate = jest.fn((field) => {
      delegations.forEach((d) => {
        if (field === 'fromUser') {
          const u = Object.values(users).find((x) => String(x._id) === String(d.fromUser));
          d.fromUser = u ? { _id: u._id, role: u.role, isActive: true, name: u.name, email: u.email }
            : { _id: d.fromUser, role: 'SUPER_ADMIN', isActive: true, name: 'From', email: 'from@x' };
        }
        if (field === 'toUser') d.toUser = { _id: d.toUser, name: 'To', email: 'to@x', role: 'INVESTIGATION_OFFICER', isActive: true };
      });
      return chain;
    });
    return chain;
  });
  WorkflowDelegation.create = jest.fn(async (data) => {
    const d = mockDelegation(data);
    delegations.push(d);
    return d;
  });
});

/* ----------------------------- engine unit tests ----------------------------- */

describe('Workflow engine (unit)', () => {
  test('conditions: all/any/not/leaf operators evaluate safely', () => {
    expect(conditions.evaluateNode({ field: 'case.sensitivity', op: 'eq', value: 'NORMAL' }, { case: { sensitivity: 'NORMAL' } })).toBe(true);
    expect(conditions.evaluateNode({ field: 'case.priority', op: 'in', value: ['HIGH', 'CRITICAL'] }, { case: { priority: 'HIGH' } })).toBe(true);
    expect(conditions.evaluateNode({ field: 'flags.approvalLevel', op: 'gte', value: 3 }, { flags: { approvalLevel: 3 } })).toBe(true);
    expect(conditions.evaluateNode({ field: 'ai.tags', op: 'contains', value: 'TAMPER' }, { ai: { tags: ['TAMPER'] } })).toBe(true);
    expect(conditions.evaluateNode({ field: 'ai.results', op: 'notExists' }, { ai: {} })).toBe(true);
    expect(conditions.evaluateNode({ field: 'ai.flag', op: 'truthy' }, { ai: { flag: true } })).toBe(true);
    expect(conditions.evaluateNode({ any: [{ field: 'a', op: 'eq', value: 1 }, { field: 'b', op: 'eq', value: 2 }] }, { a: 1, b: 3 })).toBe(true);
    expect(conditions.evaluateNode({ all: [{ field: 'a', op: 'eq', value: 1 }, { field: 'b', op: 'eq', value: 2 }] }, { a: 1, b: 3 })).toBe(false);
    expect(conditions.evaluateNode({ not: { field: 'a', op: 'eq', value: 1 } }, { a: 2 })).toBe(true);
    expect(conditions.validateConditionTree({ field: 'a', op: 'evil' }).valid).toBe(false);
    expect(conditions.validateConditionTree({ file: 'a' }).valid).toBe(false);
  });

  test('buildContext computes runtime flags and AI signals', () => {
    // LEGACY REGRESSION (defect F3): a HIGHLY_CLASSIFIED case or a
    // COURT_DOCUMENT must NOT auto-route to legal review. requiresLegalReview
    // is now derived ONLY from the explicit, audited legalReviewRequired flag.
    const unflagged = mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED });
    const ctx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: unflagged,
      entityDoc: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT, aiResults: { anomaly: { indicators: ['X'] } } }),
    });
    expect(ctx.flags.requiresLegalReview).toBe(false);
    expect(ctx.flags.requiresCourtReview).toBe(false);
    expect(ctx.flags.requiresForensicReview).toBe(true);
    expect(ctx.ai.hasAnomaly).toBe(true);
    // LEGACY REGRESSION (defect F2): sensitivity, document type, and AI signals
    // must NOT auto-require higher-command (super officer) review. The new flag
    // is derived ONLY from the explicit, audited superOfficerReviewRequired flag.
    expect(ctx.flags.requiresSuperReview).toBe(false);

    // Explicit human request -> legal review engages (court review stays off —
    // the automatic COURT_DOCUMENT trigger was removed).
    const flagged = mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, legalReviewRequired: true });
    const flaggedCtx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: flagged,
      entityDoc: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT, aiResults: { anomaly: { indicators: ['X'] } } }),
    });
    expect(flaggedCtx.flags.requiresLegalReview).toBe(true);
    expect(flaggedCtx.flags.requiresCourtReview).toBe(false);
    // A legal flag still does not imply higher-command review.
    expect(flaggedCtx.flags.requiresSuperReview).toBe(false);

    // Explicit court-side request -> court review engages only then.
    const courtFlagged = mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, courtReviewRequired: true });
    const courtFlaggedCtx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: courtFlagged,
      entityDoc: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT, aiResults: { anomaly: { indicators: ['X'] } } }),
    });
    expect(courtFlaggedCtx.flags.requiresCourtReview).toBe(true);
    expect(courtFlaggedCtx.flags.requiresLegalReview).toBe(false);
    expect(courtFlaggedCtx.flags.requiresSuperReview).toBe(false);

    // A HIGHLY_CLASSIFIED case kept explicitly free of escalation stays free.
    const extreme = mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED });
    expect(engine.buildContext({ entityType: WORKFLOW_ENTITY_TYPES.CASE, caseDoc: extreme }).flags.requiresSuperReview).toBe(false);
    expect(engine.buildContext({ entityType: WORKFLOW_ENTITY_TYPES.CASE, caseDoc: extreme }).flags.requiresCourtReview).toBe(false);

    // Explicit higher-command request -> super review engages, legal/court
    // signals stay untouched.
    const escalated = mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, superOfficerReviewRequired: true });
    const escalatedCtx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: escalated,
      entityDoc: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT, aiResults: { anomaly: { indicators: ['X'] } } }),
    });
    expect(escalatedCtx.flags.requiresSuperReview).toBe(true);
    expect(escalatedCtx.flags.requiresLegalReview).toBe(false);
    expect(escalatedCtx.flags.requiresCourtReview).toBe(false);
  });

  test('matchingDefinitions sorts by priority desc, then version desc', () => {
    const candidates = [
      makeDef({ key: 'A', priority: 20, version: 1, conditions: null }),
      makeDef({ key: 'B', priority: 20, version: 3, conditions: null }),
      makeDef({ key: 'C', priority: 10, version: 9, conditions: null }),
      makeDef({ key: 'D', priority: 99, version: 1, conditions: { all: [{ field: 'case.sensitivity', op: 'eq', value: 'NOPE' }] } }),
    ];
    const ctx = engine.buildContext({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, caseDoc: mockCase(), entityDoc: mockDoc() });
    const matched = engine.matchingDefinitions(candidates, ctx).map((d) => d.key);
    expect(matched).toEqual(['B', 'A', 'C']);
    expect(engine.selectDefinition(candidates, ctx).key).toBe('B');
  });

  test('instantiateSteps skips when-condition steps and derives actions', () => {
    const def = makeDef({}, [
      { stepNumber: 1, type: WORKFLOW_STEP_TYPES.SUBMISSION, assigneeType: 'CREATOR' },
      { stepNumber: 2, type: WORKFLOW_STEP_TYPES.AI_REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.FORENSIC_OFFICER },
      { stepNumber: 3, type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeRole: ROLES.SUPER_OFFICER, when: { all: [{ field: 'flags.requiresCourtReview', op: 'eq', value: true }] } },
      { stepNumber: 4, type: WORKFLOW_STEP_TYPES.LEGAL_REVIEW, assigneeRole: ROLES.LEGAL_OFFICER },
    ]);
    const ctx = engine.buildContext({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, caseDoc: mockCase(), entityDoc: mockDoc() });
    const steps = engine.instantiateSteps(def, ctx);
    // step numbers are contiguous; the skipped court step is not present
    expect(steps.map((s) => s.stepNumber)).toEqual([1, 2, 3]);
    expect(steps[0].action).toBe(ACTION_TYPES.SUBMIT);
    expect(steps[1].action).toBe(ACTION_TYPES.FORWARD);
    expect(steps[1].type).toBe(WORKFLOW_STEP_TYPES.AI_REVIEW);
    expect(steps[2].type).toBe(WORKFLOW_STEP_TYPES.LEGAL_REVIEW);
    expect(engine.stepRequiresApprovalType(steps[2])).toBe(true);
  });

  test('seed definitions: Senior review stays mandatory; Final approval is conditional on requiresSuperReview', () => {
    const defs = seedDefinitions;
    expect(defs.length).toBeGreaterThan(0);
    for (const def of defs) {
      const superSteps = def.steps.filter((s) => s.assigneeRole === ROLES.SUPER_OFFICER);
      const seniorSteps = def.steps.filter((s) => s.assigneeRole === ROLES.SENIOR_OFFICER);
      // Every SUPER_OFFICER approval step must be gated on the explicit flag —
      // the legacy defect (mandatory super on every standard workflow) is gone.
      for (const s of superSteps) {
        expect(s.when).toBeDefined();
        expect(JSON.stringify(s.when)).toContain('flags.requiresSuperReview');
      }
      // The mandatory Senior supervisory review step stays unconditional.
      for (const s of seniorSteps) {
        expect(s.when).toBeUndefined();
      }
    }
  });

  test('seed CASE_STANDARD instantiates WITHOUT the Super step unless super review is requested', () => {
    const def = seedDefinitions.find((d) => d.key === 'CASE_STANDARD');
    const unflagged = engine.buildContext({ entityType: WORKFLOW_ENTITY_TYPES.CASE, caseDoc: mockCase() });
    const flagged = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.CASE,
      caseDoc: mockCase({ superOfficerReviewRequired: true }),
    });
    // Normal flow: submit -> senior review only (no automatic Super approval).
    const normalSteps = engine.instantiateSteps(def, unflagged);
    expect(normalSteps.map((s) => s.stepNumber)).toEqual([1, 2]);
    expect(normalSteps[1].assigneeRole).toBe(ROLES.SENIOR_OFFICER);
    expect(normalSteps.some((s) => s.assigneeRole === ROLES.SUPER_OFFICER)).toBe(false);
    // Escalated flow: submit -> senior review -> high-command approval.
    const escalatedSteps = engine.instantiateSteps(def, flagged);
    expect(escalatedSteps.map((s) => s.stepNumber)).toEqual([1, 2, 3]);
    expect(escalatedSteps[2].assigneeRole).toBe(ROLES.SUPER_OFFICER);
  });

  test('seed DOCUMENT_HIGH_SENSITIVITY on a HIGHLY_CLASSIFIED case never adds the Super step by sensitivity alone', () => {
    const def = seedDefinitions.find((d) => d.key === 'DOCUMENT_HIGH_SENSITIVITY');
    const ctx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }),
      entityDoc: mockDoc(),
    });
    expect(ctx.flags.requiresSuperReview).toBe(false);
    const steps = engine.instantiateSteps(def, ctx);
    expect(steps.some((s) => s.assigneeRole === ROLES.SUPER_OFFICER)).toBe(false);
  });

  test('deriveStatusFromCurrentStep maps approvalish steps to WAITING_APPROVAL', () => {
    const approval = { type: WORKFLOW_STEP_TYPES.FORENSIC_REVIEW };
    const submit = { type: WORKFLOW_STEP_TYPES.SUBMISSION };
    expect(engine.deriveStatusFromCurrentStep(approval, 'IN_PROGRESS')).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(engine.deriveStatusFromCurrentStep(submit, 'NOT_STARTED')).toBe(WORKFLOW_STATUSES.IN_PROGRESS);
    expect(engine.deriveStatusFromCurrentStep(null, 'APPROVED')).toBe('APPROVED');
  });

  test('roleCanAct: command chain substitutes, expert tracks are exact', () => {
    expect(engine.roleCanAct(ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER)).toBe(true);
    expect(engine.roleCanAct(ROLES.INVESTIGATION_OFFICER, ROLES.SENIOR_OFFICER)).toBe(true);
    expect(engine.roleCanAct(ROLES.SUPER_OFFICER, ROLES.SENIOR_OFFICER)).toBe(false);
    expect(engine.roleCanAct(ROLES.FORENSIC_OFFICER, ROLES.SENIOR_OFFICER)).toBe(false);
    expect(engine.roleCanAct(ROLES.FORENSIC_OFFICER, ROLES.FORENSIC_OFFICER)).toBe(true);
    expect(engine.roleCanAct(ROLES.LEGAL_OFFICER, ROLES.SUPER_ADMIN)).toBe(true);
    expect(engine.roleCanAct(null, ROLES.INVESTIGATION_OFFICER)).toBe(true);
  });

  test('workflow status transition map is a complete directed graph', () => {
    const all = WORKFLOW_STATUSES;
    expect(WORKFLOW_STATUS_TRANSITIONS[all.NOT_STARTED]).toEqual(expect.arrayContaining([all.IN_PROGRESS, all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.WAITING_APPROVAL]).toEqual(expect.arrayContaining([all.APPROVED, all.REJECTED, all.SENT_BACK, all.CORRECTION_REQUIRED, all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.SENT_BACK]).toEqual(expect.arrayContaining([all.IN_PROGRESS, all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.CORRECTION_REQUIRED]).toEqual(expect.arrayContaining([all.IN_PROGRESS, all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.IN_PROGRESS]).toEqual(expect.arrayContaining([all.WAITING_APPROVAL, all.COMPLETED, all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.APPROVED]).toEqual(expect.arrayContaining([all.COMPLETED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.REJECTED]).toEqual(expect.arrayContaining([all.CANCELLED]));
    expect(WORKFLOW_STATUS_TRANSITIONS[all.COMPLETED]).toEqual([]);
    expect(WORKFLOW_STATUS_TRANSITIONS[all.CANCELLED]).toEqual([]);
  });
});

/* ------------------------- definitions service tests ------------------------- */

describe('Workflow service: definitions', () => {
  test('listDefinitions returns active latest definitions with pagination', async () => {
    const data = await workflowService.listDefinitions({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { page: 1, limit: 10 }, sa(), reqFor(sa()));
    expect(data.definitions.length).toBe(4);
    expect(data.definitions[0].key).toBe('DOCUMENT_AI_HIGH_RISK');
    expect(data.definitions[0].version).toBe(1);
    expect(data.pagination.pages).toBe(1);
  });

  test('getDefinition returns a single serialized definition', async () => {
    const data = await workflowService.getDefinition('def-standard', sa(), reqFor(sa()));
    expect(data.key).toBe('DOCUMENT_STANDARD');
    expect(data.steps.length).toBe(3);
    expect(data.flags.separationOfDuties.preventCreatorApproval).toBe(true);
  });

  test('only SUPER_ADMIN can create definitions', async () => {
    await expect(
      workflowService.createDefinition({ key: 'X', name: 'X', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, steps: defSteps.standard }, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('createDefinition creates v1 and refuses duplicate key', async () => {
    const created = await workflowService.createDefinition({ key: 'DOC_CUSTOM', name: 'Custom', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, steps: defSteps.standard, priority: 5 }, sa(), reqFor(sa()));
    expect(created.key).toBe('DOC_CUSTOM');
    expect(created.version).toBe(1);
    await expect(
      workflowService.createDefinition({ key: 'DOC_CUSTOM', name: 'Custom', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, steps: defSteps.standard }, sa(), reqFor(sa()))
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  test('updateDefinition versions instead of mutating the current definition', async () => {
    const next = await workflowService.updateDefinition('def-standard', { name: 'Standard v2' }, sa(), reqFor(sa()));
    expect(next.version).toBe(2);
    expect(next.isLatest).toBe(true);
    expect(WorkflowDefinition.updateMany).toHaveBeenCalledWith(
      { key: 'DOCUMENT_STANDARD', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT },
      { $set: { isLatest: false } }
    );
    const old = await workflowService.getDefinition('def-standard', sa(), reqFor(sa()));
    expect(old.name).toBe('Document Standard Approval');
    expect(old.version).toBe(1);
  });

  test('deactivateDefinition flips isActive false', async () => {
    const res = await workflowService.deactivateDefinition('def-standard', sa(), reqFor(sa()));
    expect(res.isActive).toBe(false);
    expect(WorkflowDefinition.updateMany).toHaveBeenCalled();
  });

  test('resolveDefinitions matches condition-based selection', async () => {
    const data = await workflowService.resolveDefinitions(
      WORKFLOW_ENTITY_TYPES.DOCUMENT,
      { entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, case: mockCase(), entity: mockDoc() },
      sa(),
      reqFor(sa())
    );
    expect(data.matched[0].key).toBe('DOCUMENT_STANDARD');
    // LEGACY REGRESSION (defect F3): an unflagged HIGHLY_CLASSIFIED case with a
    // COURT_DOCUMENT must NOT match the legal/court definition — the flag
    // cannot be auto-derived from sensitivity or doc type.
    const hc = await workflowService.resolveDefinitions(
      WORKFLOW_ENTITY_TYPES.DOCUMENT,
      { entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, case: mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }), entity: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT }) },
      sa(),
      reqFor(sa())
    );
    expect(hc.matched[0].key).toBe('DOCUMENT_HIGH_SENSITIVITY');
    // Explicit human request (legalReviewRequired) routes through LEGAL_OFFICER.
    const flagged = await workflowService.resolveDefinitions(
      WORKFLOW_ENTITY_TYPES.DOCUMENT,
      { entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, case: mockCase({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, legalReviewRequired: true }), entity: mockDoc({ documentType: DOCUMENT_TYPES.COURT_DOCUMENT }) },
      sa(),
      reqFor(sa())
    );
    expect(flagged.matched[0].key).toBe('DOCUMENT_LEGAL_OR_COURT');
  });

  test('definition shape validation rejects bad input', async () => {
    await expect(
      workflowService.createDefinition({ key: 'X', name: 'X', entityType: 'NOPE', steps: [] }, sa(), reqFor(sa()))
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      workflowService.createDefinition({ key: 'X', name: 'X', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, steps: [{ name: 's', when: { file: 'x' } }] }, sa(), reqFor(sa()))
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

/* ----------------------------- workflow lifecycle ----------------------------- */

async function startDocWorkflow(entityId, user) {
  const req = reqFor(user);
  return workflowService.startWorkflow({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId, user, req });
}

describe('Workflow service: standard approval flow', () => {
  test('startWorkflow selects the matching definition and creates NOT_STARTED instance', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    expect(started.definitionKey).toBe('DOCUMENT_STANDARD');
    expect(started.status).toBe(WORKFLOW_STATUSES.NOT_STARTED);
    expect(started.currentStepNumber).toBe(1);
    expect(started.steps.length).toBe(3);
    expect(started.actionsAllowed).toEqual(expect.arrayContaining([ACTION_TYPES.SUBMIT]));
    expect(instances.length).toBe(1);
    expect(WorkflowInstance.countDocuments).not.toBeCalled();
  });

  test('full standard flow: submit -> senior -> super -> APPROVED, immutable history', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;

    const submitted = await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    expect(submitted.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(submitted.steps[0].status).toBe('COMPLETED');
    expect(submitted.currentStepNumber).toBe(2);

    const afterSenior = await workflowService.performAction(id, ACTION_TYPES.APPROVE, { notes: 'Looks fine' }, senior(), reqFor(senior()));
    expect(afterSenior.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(afterSenior.currentStepNumber).toBe(3);

    const afterSuper = await workflowService.performAction(id, ACTION_TYPES.APPROVE, { notes: 'Approved' }, superOfficer(), reqFor(superOfficer()));
    expect(afterSuper.status).toBe(WORKFLOW_STATUSES.APPROVED);
    expect(afterSuper.finalDecision).toBe(ACTION_TYPES.APPROVE);
    expect(afterSuper.completedAt).toBeTruthy();
    expect(afterSuper.currentStepNumber).toBeNull();
    expect(afterSuper.steps.every((s) => s.status === 'COMPLETED')).toBe(true);

    const fresh = await workflowService.getInstance(id, officer(), reqFor(officer()));
    expect(fresh.history.map((h) => h.action)).toEqual([ACTION_TYPES.APPROVE, ACTION_TYPES.APPROVE, ACTION_TYPES.SUBMIT]);
    expect(fresh.actionsAllowed).toEqual([]);
    expect(fresh.submittedAt).toBeTruthy();
  });

  test('SUPER_ADMIN may act for any assigned role', async () => {
    const started = await startDocWorkflow('doc-hc', sa());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, sa(), reqFor(sa()));

    // doc-hc is a COURT_DOCUMENT on a HIGHLY_CLASSIFIED case; legal review,
    // court review, and super approval are engaged ONLY because the case was
    // explicitly flagged (legalReviewRequired, courtReviewRequired,
    // superOfficerReviewRequired) — never by document type alone.
    const afterLegal = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, sa(), reqFor(sa()));
    expect(afterLegal.currentStepNumber).toBe(3);
    const afterCourt = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, sa(), reqFor(sa()));
    expect(afterCourt.currentStepNumber).toBe(4);
    const afterSuper = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, sa(), reqFor(sa()));
    expect(afterSuper.status).toBe(WORKFLOW_STATUSES.APPROVED);
  });

  test('legal/court document on sensitive case routes through LEGAL_OFFICER then SUPER_OFFICER', async () => {
    // officer clearance (0) cannot access the CONFIDENTIAL case; senior can.
    // Legal review engages ONLY because the case was explicitly flagged
    // (legalReviewRequired) — not because the document is a LEGAL_DOCUMENT.
    const started = await startDocWorkflow('doc-legal', senior());
    expect(started.definitionKey).toBe('DOCUMENT_LEGAL_OR_COURT');
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, senior(), reqFor(senior()));
    const afterLegal = await workflowService.performAction(id, ACTION_TYPES.APPROVE, { notes: 'Legally sound' }, legal(), reqFor(legal()));
    expect(afterLegal.currentStepNumber).toBe(3); // court step skipped for legal docs
    const afterSuper = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer(), reqFor(superOfficer()));
    expect(afterSuper.status).toBe(WORKFLOW_STATUSES.APPROVED);
  });

  test('high-risk AI document routes through forensic forward step', async () => {
    const started = await startDocWorkflow('doc-ai', officer());
    expect(started.definitionKey).toBe('DOCUMENT_AI_HIGH_RISK');
    expect(started.steps[1].type).toBe(WORKFLOW_STEP_TYPES.AI_REVIEW);
    expect(started.steps[1].action).toBe(ACTION_TYPES.FORWARD);
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    const afterForward = await workflowService.performAction(id, ACTION_TYPES.FORWARD, { notes: 'AI review complete' }, forensic(), reqFor(forensic()));
    expect(afterForward.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(afterForward.currentStepNumber).toBe(3);
  });

  test("forensic evidence routes through FORENSIC_OFFICER forward", async () => {
    const req = reqFor(officer());
    const started = await workflowService.startWorkflow({ entityType: WORKFLOW_ENTITY_TYPES.EVIDENCE, entityId: 'ev-1', user: officer(), req });
    expect(started.definitionKey).toBe('EVIDENCE_FORENSIC');
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    const afterForensic = await workflowService.performAction(id, ACTION_TYPES.FORWARD, { notes: 'Sealed' }, forensic(), reqFor(forensic()));
    expect(afterForensic.currentStepNumber).toBe(3);
  });

  test('invalid transitions and unauthorized actors are rejected', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    // irrelevant permission: officer cannot APPROVE
    await expect(
      workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, officer(), reqFor(officer()))
    ).rejects.toMatchObject({ statusCode: 403 });
    // invalid transition from NOT_STARTED
    await expect(
      workflowService.performAction(id, ACTION_TYPES.FORWARD, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('creator cannot approve their own submitted workflow', async () => {
    const req = reqFor(senior());
    const started = await workflowService.startWorkflow({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-legal', user: senior(), req });
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, { notes: 'my file' }, senior(), reqFor(senior()));
    await expect(
      workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('duplicate active instance for the same entity returns 409', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const ex = started;
    // Queue a duplicate check against the running instance
    const req = reqFor(officer());
    await expect(
      workflowService.startWorkflow({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-1', user: officer(), req })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(ex.status).toBe(WORKFLOW_STATUSES.NOT_STARTED);
  });

  test('client cannot inject a status; the server controls the lifecycle', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    const result = await workflowService.performAction(
      id,
      ACTION_TYPES.SUBMIT,
      { status: WORKFLOW_STATUSES.COMPLETED, action: ACTION_TYPES.SUBMIT },
      officer(),
      reqFor(officer())
    );
    expect(result.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(result.status).not.toBe(WORKFLOW_STATUSES.COMPLETED);
  });

  test('REJECT requires a real reason', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    await expect(
      workflowService.performAction(id, ACTION_TYPES.REJECT, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 400 });
    const rejected = await workflowService.performAction(id, ACTION_TYPES.REJECT, { reason: 'Missing chain of custody doc' }, senior(), reqFor(senior()));
    expect(rejected.status).toBe(WORKFLOW_STATUSES.REJECTED);
    expect(rejected.finalDecision).toBe(ACTION_TYPES.REJECT);
  });

  test('SEND_BACK -> RESUBMIT reopens the approval step', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    const sentBack = await workflowService.performAction(id, ACTION_TYPES.SEND_BACK, { reason: 'Needs correction' }, senior(), reqFor(senior()));
    expect(sentBack.status).toBe(WORKFLOW_STATUSES.SENT_BACK);

    // the creator (not the reviewer) holds the resubmit handoff
    const creatorView = await workflowService.getInstance(id, officer(), reqFor(officer()));
    expect(creatorView.actionsAllowed).toEqual(expect.arrayContaining([ACTION_TYPES.RESUBMIT]));

    // cannot approve while sent back
    await expect(
      workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer(), reqFor(superOfficer()))
    ).rejects.toMatchObject({ statusCode: 400 });

    const resubmitted = await workflowService.performAction(id, ACTION_TYPES.RESUBMIT, { notes: 'Corrected' }, officer(), reqFor(officer()));
    expect(resubmitted.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(resubmitted.currentStepNumber).toBe(2);

    // senior step reopened by RESUBMIT, then final super approval completes
    const afterSenior = await workflowService.performAction(id, ACTION_TYPES.APPROVE, { notes: 'Re-checked' }, senior(), reqFor(senior()));
    expect(afterSenior.currentStepNumber).toBe(3);
    const approved = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer(), reqFor(superOfficer()));
    expect(approved.status).toBe(WORKFLOW_STATUSES.APPROVED);
  });

  test('CANCEL is permitted by the creator at NOT_STARTED and records cancelledAt', async () => {
    const started = await startDocWorkflow('doc-legal', senior());
    const id = started._id;
    const cancelled = await workflowService.performAction(id, ACTION_TYPES.CANCEL, {}, senior(), reqFor(senior()));
    expect(cancelled.status).toBe(WORKFLOW_STATUSES.CANCELLED);
    expect(cancelled.cancelledAt).toBeTruthy();
    await expect(
      workflowService.performAction(id, ACTION_TYPES.CANCEL, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('only the creator or a SUPER_ADMIN can cancel', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    // senior has the CANCEL permission but is neither the creator nor SUPER_ADMIN
    await expect(
      workflowService.performAction(id, ACTION_TYPES.CANCEL, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('getInstanceByEntity returns the active instance or null', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const found = await workflowService.getInstanceByEntity(WORKFLOW_ENTITY_TYPES.DOCUMENT, 'doc-1', officer(), reqFor(officer()));
    expect(found).not.toBeNull();
    expect(found._id).toBe(started._id);
    const none = await workflowService.getInstanceByEntity(WORKFLOW_ENTITY_TYPES.DOCUMENT, 'doc-legal', officer(), reqFor(officer()));
    expect(none).toBeNull();
  });

  test('IDOR: a user outside the case cannot view or act on another workflows case', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    await expect(
      workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer2(), reqFor(officer2()))
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      workflowService.getInstance(id, officer2(), reqFor(officer2()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('sensitivity clearance blocks lower-clearance officers from a workflow', async () => {
    const started = await startDocWorkflow('doc-hc', sa());
    const id = started._id;
    await expect(
      workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, senior(), reqFor(senior()))
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      workflowService.getInstance(id, officer(), reqFor(officer()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('listPending and listInstances respect case scope + server actions', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    await workflowService.performAction(started._id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    // a second workflow on another of the officer's cases (not yet submitted)
    await startDocWorkflow('doc-ai', officer());

    const pendingForOfficer = await workflowService.listPending({ page: 1, limit: 10 }, officer(), reqFor(officer()));
    expect(pendingForOfficer.instances.length).toBeGreaterThanOrEqual(1);
    expect(pendingForOfficer.instances.every((i) => ['case-a', 'case-f'].includes(i.caseId))).toBe(true);

    const pendingForSenior = await workflowService.listPending({ page: 1, limit: 10 }, senior(), reqFor(senior()));
    const awaitingSenior = pendingForSenior.instances.find((i) => i.caseId === 'case-a');
    expect(awaitingSenior).toBeTruthy();
    expect(awaitingSenior.actionsAllowed).toEqual(expect.arrayContaining([ACTION_TYPES.APPROVE]));

    const all = await workflowService.listInstances({}, { page: 1, limit: 10 }, sa(), reqFor(sa()));
    expect(all.instances.length).toBe(2);
    expect(all.total).toBe(2);
    expect(all.pagination.pages).toBe(1);
  });

  test('getHistory returns the append-only trail for the instance', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    await workflowService.performAction(id, ACTION_TYPES.APPROVE, { notes: 'ok' }, senior(), reqFor(senior()));
    const history = await workflowService.getHistory(id, senior(), reqFor(senior()));
    expect(history.map((h) => h.action)).toEqual([ACTION_TYPES.APPROVE, ACTION_TYPES.SUBMIT]);
    expect(history[0].toStatus).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(history[0].actorRole).toBe(ROLES.SENIOR_OFFICER);
  });

  test('ACTIONS on a settled (finalDecision) instance are empty', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, senior(), reqFor(senior()));
    const final = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer(), reqFor(superOfficer()));
    expect(final.actionsAllowed).toEqual([]);
  });
});

/* --------------------------------- delegation -------------------------------- */

describe('Workflow service: delegation', () => {
  test('delegateWorkflow requires permission and an active recipient', async () => {
    const created = await workflowService.delegateWorkflow(
      { toUser: users.officer._id, entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, actions: [ACTION_TYPES.APPROVE], reason: 'On leave' },
      senior(),
      reqFor(senior())
    );
    expect(created.fromUser).toBe(users.senior._id);
    expect(created.actions).toEqual([ACTION_TYPES.APPROVE]);
    await expect(
      workflowService.delegateWorkflow({ toUser: users.senior._id }, forensic(), reqFor(forensic()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('a delegate can approve an assigned step and the action is attributed', async () => {
    const started = await startDocWorkflow('doc-legal', senior());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, senior(), reqFor(senior()));

    // SUPER_ADMIN delegates approval authority for this entity to a super officer
    await workflowService.delegateWorkflow(
      { toUser: users.super2._id, entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-legal', actions: [ACTION_TYPES.APPROVE], reason: 'Acting authority' },
      sa(),
      reqFor(sa())
    );
    // super2 cannot act as LEGAL_OFFICER naturally; the delegation grants it
    const afterDelegate = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer2(), reqFor(superOfficer2()));
    expect(afterDelegate.currentStepNumber).toBe(3);

    const fresh = await workflowService.getInstance(id, superOfficer(), reqFor(superOfficer()));
    // delegatedFrom recorded on the delegated (legal review) history entry
    expect(fresh.history.some((h) => h.action === ACTION_TYPES.APPROVE && h.delegatedFrom)).toBe(true);

    // final approval by a different super officer completes the flow
    const final = await workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer(), reqFor(superOfficer()));
    expect(final.status).toBe(WORKFLOW_STATUSES.APPROVED);
  });

  test('revokeDelegation disables further delegated actions', async () => {
    const del = await workflowService.delegateWorkflow(
      { toUser: users.super2._id, entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-legal', actions: [ACTION_TYPES.APPROVE] },
      sa(),
      reqFor(sa())
    );
    const revoked = await workflowService.revokeDelegation(del._id, sa(), reqFor(sa()));
    expect(revoked.revoked).toBe(true);

    const started = await startDocWorkflow('doc-legal', senior());
    const id = started._id;
    await workflowService.performAction(id, ACTION_TYPES.SUBMIT, {}, senior(), reqFor(senior()));
    // without the delegation super2 can no longer cover the LEGAL_OFFICER step
    await expect(
      workflowService.performAction(id, ACTION_TYPES.APPROVE, {}, superOfficer2(), reqFor(superOfficer2()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('listDelegations returns delegations involving the current user', async () => {
    await workflowService.delegateWorkflow({ toUser: users.super2._id }, sa(), reqFor(sa()));
    const list = await workflowService.listDelegations(sa(), reqFor(sa()));
    expect(list.length).toBe(1);
    expect(list[0].toUser).toMatchObject({ _id: users.super2._id });
  });
});

/* ------------------------------- auto-start ------------------------------- */

describe('Workflow service: auto-start (no submission step)', () => {
  test('a definition whose first action is not SUBMIT auto-starts in WAITING_APPROVAL', async () => {
    const autoDef = makeDef({
      _id: 'def-auto', key: 'DOC_AUTO', name: 'Auto start', priority: 90,
      conditions: { all: [{ field: 'entityType', op: 'eq', value: WORKFLOW_ENTITY_TYPES.DOCUMENT }, { field: 'ai.overallRisk', op: 'eq', value: 'HIGH' }] },
    }, [
      { stepNumber: 1, name: 'Senior review', type: WORKFLOW_STEP_TYPES.REVIEW, assigneeType: 'ROLE', assigneeRole: ROLES.SENIOR_OFFICER, action: ACTION_TYPES.APPROVE },
      { stepNumber: 2, name: 'Final approval', type: WORKFLOW_STEP_TYPES.APPROVAL, assigneeType: 'ROLE', assigneeRole: ROLES.SUPER_OFFICER, action: ACTION_TYPES.APPROVE },
    ]);
    // highest priority match for an AI-high-risk document
    defs.push(autoDef);
    const req = reqFor(officer());
    const started = await workflowService.startWorkflow({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-ai', user: officer(), req });
    expect(started.definitionKey).toBe('DOC_AUTO');
    expect(started.status).toBe(WORKFLOW_STATUSES.WAITING_APPROVAL);
    expect(started.startedAt).toBeTruthy();
    expect(started.history.some((h) => h.action === ACTION_TYPES.FORWARD)).toBe(true);
  });

  test('seed support: no definitions for an entity type inserts SEED definitions', async () => {
    const seedEntity = WORKFLOW_ENTITY_TYPES.CASE;
    const req = reqFor(officer());
    const started = await workflowService.startWorkflow({ entityType: seedEntity, entityId: 'case-a', user: officer(), req });
    expect(WorkflowDefinition.insertMany).toHaveBeenCalled();
    expect(started.definitionKey).toBe('CASE_STANDARD');
    expect(started.status).toBe(WORKFLOW_STATUSES.NOT_STARTED);
    expect(started.entityType).toBe(seedEntity);
  });
});

describe('Workflow service: audit events', () => {
  test('every action writes a WORKFLOW_* audit event with actor + transition', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    await workflowService.performAction(started._id, ACTION_TYPES.SUBMIT, {}, officer(), reqFor(officer()));
    await workflowService.performAction(started._id, ACTION_TYPES.APPROVE, {}, senior(), reqFor(senior()));
    await workflowService.getInstance(started._id, officer(), reqFor(officer()));

    const events = auditService.log.mock.calls.map(([event]) => event);
    expect(events).toContain('WORKFLOW_STARTED');
    expect(events).toContain('WORKFLOW_SUBMITTED');
    expect(events).toContain('WORKFLOW_APPROVED');
    expect(events).toContain('WORKFLOW_VIEWED');
  });

  test('unauthorized attempts are audited', async () => {
    const started = await startDocWorkflow('doc-1', officer());
    await expect(
      workflowService.performAction(started._id, ACTION_TYPES.SUBMIT, {}, officer2(), reqFor(officer2()))
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.log.mock.calls.some(([event]) => event === 'WORKFLOW_UNAUTHORIZED_ATTEMPT')).toBe(true);
  });
});

describe('Workflow service: listStartable', () => {
  test('rejects users without workflow.create', async () => {
    await expect(
      workflowService.listStartable({ entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT }, legal(), reqFor(legal()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('SENIOR_OFFICER sees startable documents within clearance, minus already-started', async () => {
    instances.push(mockInstance({
      _id: 'wf-start', entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, entityId: 'doc-1', caseId: 'case-a',
      status: WORKFLOW_STATUSES.NOT_STARTED, createdBy: users.senior._id,
    }));

    const res = await workflowService.listStartable(
      { entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT, page: 1, limit: 10 },
      senior(),
      reqFor(senior())
    );
    expect(res.entities.map((e) => e.entityId).sort()).toEqual(['doc-ai', 'doc-legal']);
    // doc-1 excluded by its already-active workflow; doc-hc excluded by clearance (HIGHLY_CLASSIFIED)
    expect(res.total).toBe(2);
    expect(res.entities.every((e) => e.caseNumber)).toBe(true);
  });

  test('SUPER_ADMIN sees all types incl. HIGHLY_CLASSIFIED; archived parent cases excluded', async () => {
    defs.push(makeDef({ _id: 'def-case-y', key: 'CASE_STANDARD', entityType: WORKFLOW_ENTITY_TYPES.CASE }));
    cases.push(mockCase({ _id: 'case-arch', caseNumber: 'CASE-2026-000099', status: CASE_STATUSES.ARCHIVED }));
    docs.push(mockDoc({ _id: 'doc-arch', caseId: 'case-arch' }));

    const docRes = await workflowService.listStartable(
      { entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT },
      sa(),
      reqFor(sa())
    );
    const docIds = docRes.entities.map((e) => e.entityId).sort();
    expect(docIds).toEqual(['doc-1', 'doc-ai', 'doc-hc', 'doc-legal']);
    expect(docIds).not.toContain('doc-arch');
    expect(docRes.total).toBe(4);

    const caseRes = await workflowService.listStartable(
      { entityType: WORKFLOW_ENTITY_TYPES.CASE },
      sa(),
      reqFor(sa())
    );
    expect(caseRes.entities.map((e) => e.entityId).sort()).toEqual([
      'case-a', 'case-b', 'case-f', 'case-hc', 'case-legal', 'case-other',
    ]);
    expect(caseRes.entities.map((e) => e.entityId)).not.toContain('case-arch');
  });

  test('ALL returns merged entities across types; missing defs for a type are skipped', async () => {
    defs.push(makeDef({ _id: 'def-case-y', key: 'CASE_STANDARD', entityType: WORKFLOW_ENTITY_TYPES.CASE }));

    const allRes = await workflowService.listStartable({ page: 1, limit: 100 }, sa(), reqFor(sa()));
    const types = allRes.entities.map((e) => e.entityType);
    // CASE defs are present → all 6 cases appear; DOCUMENT defs present → 4 docs
    expect(types.filter((t) => t === 'CASE').length).toBe(6);
    expect(types.filter((t) => t === 'DOCUMENT').length).toBe(4);
    // EVIDENCE defs exist (seeded) and ev-1 is in case-f → 1 evidence
    expect(types.filter((t) => t === 'EVIDENCE').length).toBe(1);
    expect(allRes.total).toBe(11);
  });

  test('empty when the entity type has no active definition (CASE, unseeded)', async () => {
    const res = await workflowService.listStartable(
      { entityType: WORKFLOW_ENTITY_TYPES.CASE },
      sa(),
      reqFor(sa())
    );
    expect(res.entities).toEqual([]);
    expect(res.total).toBe(0);
  });
});