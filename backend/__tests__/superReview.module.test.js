const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CASE_STATUSES,
  SENSITIVITY_LEVELS,
  AUDIT_EVENTS,
  EVENT_CATEGORIES,
  CATEGORY_BY_EVENT,
  SEVERITY,
  SEVERITY_BY_EVENT,
  SUPER_REVIEW_STATUSES,
  SUPER_REVIEW_STATUS_TRANSITIONS,
} = require('../src/utils/constants');
const engine = require('../src/workflows/engine');

jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../src/models/CaseCounter', () => ({
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  find: jest.fn(),
}));
jest.mock('../src/models/Document', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  updateMany: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../src/models/Evidence', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  updateMany: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../src/models/ForensicExaminationRequest', () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../src/models/AuditLog', () => ({
  find: jest.fn(),
}));
jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
}));

const Case = require('../src/models/Case');
const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');
const ForensicExaminationRequest = require('../src/models/ForensicExaminationRequest');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const superReviewService = require('../src/services/superReview.service');
const caseService = require('../src/services/case.service');

function asChain(value) {
  if (!value || typeof value !== 'object') return value;
  ['select', 'lean', 'populate', 'sort', 'skip', 'limit', 'catch'].forEach((m) => {
    Object.defineProperty(value, m, { value: jest.fn(() => value), writable: true, configurable: true });
  });
  return value;
}

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, isActive: true, department: 'HQ' },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, isActive: true, department: 'CID' },
  super: { _id: 'u-super', name: 'Super Officer', email: 'super@capstone.com', role: ROLES.SUPER_OFFICER, isActive: true, department: 'CID' },
  super2: { _id: 'u-super2', name: 'Super Officer Two', email: 'super2@capstone.com', role: ROLES.SUPER_OFFICER, isActive: true, department: 'CID' },
  io: { _id: 'u-io', name: 'Investigation Officer', email: 'io@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  otherIo: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
};

const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const superOf = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const superTwo = () => ({ id: users.super2._id, role: ROLES.SUPER_OFFICER, email: users.super2.email, permissions: [] });
const io = () => ({ id: users.io._id, role: ROLES.INVESTIGATION_OFFICER, email: users.io.email, permissions: [] });
const otherIo = () => ({ id: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER, email: users.otherIo.email, permissions: [] });
const auditor = () => ({ id: users.auditor._id, role: ROLES.AUDITOR, email: users.auditor.email, permissions: [] });

function createMockReq(user = null) {
  return {
    user,
    ip: '127.0.0.1',
    get: jest.fn(() => 'jest-agent'),
    headers: {},
    params: {},
    body: {},
    query: {},
  };
}

function reportFactory(overrides = {}) {
  return {
    summary: 'Investigation completed following the approved plan.',
    version: 1,
    submittedBy: users.otherIo._id,
    submittedAt: new Date('2026-09-01T10:00:00.000Z'),
    ...overrides,
  };
}

const SENIOR_REVIEW_APPROVED_ROUND = {
  round: 1,
  status: 'APPROVED',
  assignedTo: users.senior._id,
  reviewer: users.senior._id,
  reviewedAt: new Date('2026-09-01T12:00:00.000Z'),
  comment: 'Senior supervisory approval of the package.',
  reportVersion: 1,
  submittedBy: users.otherIo._id,
  submittedAt: new Date('2026-09-01T10:00:00.000Z'),
};

function legalRound(overrides = {}) {
  return {
    round: 1,
    status: 'APPROVED',
    requester: users.otherIo._id,
    requestedAt: new Date('2026-09-01T13:00:00.000Z'),
    requestReason: 'Sanctioned cross-border elements require legal evaluation.',
    reviewer: 'u-legal',
    reviewedAt: new Date('2026-09-01T14:00:00.000Z'),
    comment: 'Legal evaluation of the package reviewed and verified.',
    ...overrides,
  };
}

function superRoundFactory(overrides = {}) {
  return {
    round: 1,
    status: SUPER_REVIEW_STATUSES.PENDING,
    requester: users.senior._id,
    requestedAt: new Date('2026-09-02T09:00:00.000Z'),
    requestReason: 'Escalation: case complexity requires higher-command review.',
    reviewer: null,
    reviewedAt: null,
    comment: null,
    ...overrides,
  };
}

function mockCaseDoc(overrides = {}) {
  return {
    _id: overrides._id,
    caseNumber: 'CASE-2026-000001',
    title: 'Test Case',
    description: 'A test case description',
    type: 'INVESTIGATION',
    category: 'Fraud',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
    priority: 'MEDIUM',
    createdBy: users.otherIo._id,
    assignedOfficers: [],
    investigators: [],
    assignedTeam: [],
    seniorOfficer: null,
    superOfficer: null,
    tags: [],
    notes: [],
    timeline: [],
    workflowHistory: [],
    relatedDocuments: [],
    relatedEvidence: [],
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

let allCases = [];

const caseDocsByFilter = (query = {}) => {
  const filtered = allCases.filter((c) => {
    if (query['deleted.isDeleted'] === false && c.deleted && c.deleted.isDeleted) return false;
    if (query.superOfficerReviewRequired !== undefined && c.superOfficerReviewRequired !== query.superOfficerReviewRequired) return false;
    if (query.status && c.status !== query.status) return false;
    if (query.sensitivity && query.sensitivity.$in && !query.sensitivity.$in.includes(c.sensitivity)) return false;
    if (query.$or) {
      return query.$or.some((cond) => {
        if (cond.createdBy) return cond.createdBy === c.createdBy;
        if (cond.seniorOfficer) return cond.seniorOfficer === c.seniorOfficer;
        if (cond.superOfficer) return cond.superOfficer === c.superOfficer;
        if (cond['assignedOfficers.userId']) {
          return (c.assignedOfficers || []).some((o) => o.userId === cond['assignedOfficers.userId']);
        }
        if (cond.investigators) return (c.investigators || []).includes(cond.investigators);
        if (cond.assignedTeam) return (c.assignedTeam || []).includes(cond.assignedTeam);
        return false;
      });
    }
    return true;
  });
  return filtered.filter(Boolean);
};

function seedCases() {
  const escalated = mockCaseDoc({
    _id: 'case-super',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
    superOfficerReviewRequired: true,
    superOfficerReviewReason: 'Escalation: case complexity requires higher-command review.',
    superOfficerReviewRequestedBy: users.senior._id,
    superReviews: [superRoundFactory()],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    legalReviews: [legalRound()],
    legalReviewRequired: true,
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.super._id, role: ROLES.SUPER_OFFICER }],
    investigationReport: reportFactory(),
  });
  const selfRequested = mockCaseDoc({
    _id: 'case-selfreq',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: true,
    superOfficerReviewReason: 'The requesting officer is also the deciding super officer.',
    superOfficerReviewRequestedBy: users.super._id,
    superReviews: [superRoundFactory({ requester: users.super._id })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.super._id, role: ROLES.SUPER_OFFICER }],
    investigationReport: reportFactory(),
  });
  const alreadyDecided = mockCaseDoc({
    _id: 'case-decided',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: true,
    superOfficerReviewReason: 'Routine higher-command confirmation of the approved package.',
    superOfficerReviewRequestedBy: users.senior._id,
    superReviews: [superRoundFactory({ status: SUPER_REVIEW_STATUSES.APPROVED, requester: users.senior._id, reviewer: users.super2._id, reviewedAt: new Date(), comment: 'Package reviewed and verified under higher command.' })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.super2._id, role: ROLES.SUPER_OFFICER }],
  });
  // A pending higher-command review on a case OUTSIDE the super officer's
  // clearance (HIGHLY_CLASSIFIED). Super officers hold clearance level 2.
  const highClearance = mockCaseDoc({
    _id: 'case-hc',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
    superOfficerReviewRequired: true,
    superOfficerReviewReason: 'Extremely sensitive matter flagged for higher command.',
    superOfficerReviewRequestedBy: users.senior._id,
    superReviews: [superRoundFactory()],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
  });
  // A senior-approved case WITHOUT any escalation: the normal path must never
  // auto-require higher-command review.
  const seniorApproved = mockCaseDoc({
    _id: 'case-senior-approved',
    caseNumber: 'CASE-2026-000005',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
    superOfficerReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
    investigationReport: reportFactory(),
  });
  const escalatedNormal = mockCaseDoc({
    _id: 'case-escalated-normal',
    caseNumber: 'CASE-2026-000006',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: true,
    superOfficerReviewReason: 'Policy-defined escalation threshold for high-value fraud matters.',
    superOfficerReviewRequestedBy: users.senior._id,
    superReviews: [superRoundFactory({ requestedAt: new Date('2026-09-02T11:00:00.000Z') })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
    investigationReport: reportFactory(),
  });
  const requestableBySenior = mockCaseDoc({
    _id: 'case-req-senior',
    caseNumber: 'CASE-2026-000007',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.senior._id,
    investigationReport: reportFactory(),
  });
  const requestableBySuper = mockCaseDoc({
    _id: 'case-req-super',
    caseNumber: 'CASE-2026-000008',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.super2._id,
    investigationReport: reportFactory(),
  });
  const notFlagged = mockCaseDoc({
    _id: 'case-noflag',
    caseNumber: 'CASE-2026-000009',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.super._id, role: ROLES.SUPER_OFFICER }],
  });
  const closed = mockCaseDoc({
    _id: 'case-closed',
    caseNumber: 'CASE-2026-000010',
    status: CASE_STATUSES.CLOSED,
    closedAt: new Date(),
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: false,
    createdBy: users.senior._id,
  });
  const archivedPending = mockCaseDoc({
    _id: 'case-archived',
    caseNumber: 'CASE-2026-000011',
    status: CASE_STATUSES.ARCHIVED,
    archivedAt: new Date(),
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    superOfficerReviewRequired: true,
    superOfficerReviewRequestedBy: users.senior._id,
    superReviews: [superRoundFactory()],
    createdBy: users.otherIo._id,
  });
  allCases = [escalated, selfRequested, alreadyDecided, highClearance, seniorApproved, escalatedNormal, requestableBySenior, requestableBySuper, notFlagged, closed, archivedPending];
  return allCases;
}

function callsWithEvent(event) {
  return auditService.log.mock.calls.filter((call) => call[0] === event);
}

beforeEach(() => {
  jest.clearAllMocks();
  seedCases();
  Case.findById.mockImplementation((id) => asChain(allCases.find((c) => String(c._id) === String(id)) || null));
  Case.find.mockImplementation((query = {}) => asChain(caseDocsByFilter(query)));
  Case.countDocuments.mockResolvedValue(allCases.length);
  Document.find.mockImplementation(() => asChain([]));
  Document.updateMany.mockResolvedValue({ modifiedCount: 0 });
  Document.countDocuments.mockImplementation((query = {}) =>
    Promise.resolve(query['aiResults.verification.overallRisk'] === 'HIGH' ? 2 : 1)
  );
  Evidence.find.mockImplementation(() => asChain([]));
  Evidence.updateMany.mockResolvedValue({ modifiedCount: 0 });
  Evidence.countDocuments.mockResolvedValue(1);
  ForensicExaminationRequest.find.mockImplementation(() =>
    asChain([
      {
        requestNumber: 'FORE-2026-0001',
        status: 'COMPLETED',
        findings: [{ description: 'Examination confirmed the exhibit was not altered.' }],
        conclusion: 'No technical anomalies identified.',
        completedAt: new Date('2026-09-01T15:00:00.000Z'),
      },
    ])
  );
  AuditLog.find = jest.fn(() => asChain([]));
});

/* ------------------------------ constants ------------------------------ */

describe('Conditional super officer review: constants', () => {
  test('SUPER_OFFICER holds all five super.review permissions', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SUPER_OFFICER];
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_VIEW);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_REQUEST);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_APPROVE);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_SEND_BACK);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_REJECT);
  });

  test('SENIOR_OFFICER may VIEW and REQUEST (escalation) but never decide', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SENIOR_OFFICER];
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_VIEW);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_REQUEST);
    expect(perms).not.toContain(PERMISSIONS.SUPER_REVIEW_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.SUPER_REVIEW_SEND_BACK);
    expect(perms).not.toContain(PERMISSIONS.SUPER_REVIEW_REJECT);
  });

  test('INVESTIGATION_OFFICER and AUDITOR hold no super.review permissions', () => {
    [ROLES.INVESTIGATION_OFFICER, ROLES.AUDITOR].forEach((role) => {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms.some((p) => p.startsWith('super.review'))).toBe(false);
    });
  });

  test('SUPER_ADMIN has every permission in the platform', () => {
    Object.values(PERMISSIONS).forEach((perm) => {
      expect(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN]).toContain(perm);
    });
  });

  test('PENDING is the only open state; every decision terminates the round', () => {
    expect(SUPER_REVIEW_STATUS_TRANSITIONS[SUPER_REVIEW_STATUSES.PENDING]).toEqual([
      SUPER_REVIEW_STATUSES.APPROVED,
      SUPER_REVIEW_STATUSES.SENT_BACK,
      SUPER_REVIEW_STATUSES.REJECTED,
    ]);
    expect(SUPER_REVIEW_STATUS_TRANSITIONS[SUPER_REVIEW_STATUSES.APPROVED]).toEqual([]);
    expect(SUPER_REVIEW_STATUS_TRANSITIONS[SUPER_REVIEW_STATUSES.SENT_BACK]).toEqual([]);
    expect(SUPER_REVIEW_STATUS_TRANSITIONS[SUPER_REVIEW_STATUSES.REJECTED]).toEqual([]);
  });

  test('super review audit events are workflow events; unauthorized attempts are HIGH severity', () => {
    [AUDIT_EVENTS.SUPER_REVIEW_REQUESTED, AUDIT_EVENTS.SUPER_REVIEW_OPENED, AUDIT_EVENTS.SUPER_REVIEW_APPROVED, AUDIT_EVENTS.SUPER_REVIEW_SENT_BACK, AUDIT_EVENTS.SUPER_REVIEW_REJECTED].forEach((event) => {
      expect(CATEGORY_BY_EVENT[event]).toBe(EVENT_CATEGORIES.WORKFLOW_MANAGEMENT);
    });
    expect(CATEGORY_BY_EVENT[AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT]).toBe(EVENT_CATEGORIES.AUTHORIZATION);
    expect(SEVERITY_BY_EVENT[AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT]).toBe(SEVERITY.HIGH);
  });
});

/* ------------------------------ engine flag ------------------------------ */

describe('Conditional super officer review: engine flag', () => {
  test('requiresSuperReview derives ONLY from the explicit escalation flag', () => {
    // HIGHLY_CLASSIFIED + legal-flagged + high-risk signals still never imply it.
    const normal = engine.buildContext({
      entityType: 'DOCUMENT',
      caseDoc: mockCaseDoc({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED, legalReviewRequired: true }),
      entityDoc: { aiResults: { verification: { overallRisk: 'HIGH' } } },
    });
    expect(normal.flags.requiresSuperReview).toBe(false);
    expect(normal.flags.requiresLegalReview).toBe(true);

    const escalated = engine.buildContext({
      entityType: 'CASE',
      caseDoc: mockCaseDoc({ sensitivity: SENSITIVITY_LEVELS.NORMAL, superOfficerReviewRequired: true }),
    });
    expect(escalated.flags.requiresSuperReview).toBe(true);
  });
});

/* ------------------------------ queue ------------------------------ */

describe('Conditional super officer review: queue', () => {
  test('returns only escalated cases with a pending super round within clearance', async () => {
    const data = await superReviewService.getSuperReviewQueue(superOf(), createMockReq());
    expect(data.status).toBe(SUPER_REVIEW_STATUSES.PENDING);
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-super');
    expect(ids).toContain('case-selfreq');
    expect(ids).toContain('case-escalated-normal');
    // decided round and HIGHLY_CLASSIFIED (outside clearance) excluded
    expect(ids).not.toContain('case-decided');
    expect(ids).not.toContain('case-hc');
    // never auto-required: a senior-approved case with no escalation is absent
    expect(ids).not.toContain('case-senior-approved');
    expect(ids).not.toContain('case-noflag');
  });

  test('orders pending escalations oldest request first (FIFO)', async () => {
    const data = await superReviewService.getSuperReviewQueue(superOf(), createMockReq());
    expect(data.items[0]._id).toBe('case-super');
    expect(data.items[data.items.length - 1]._id).toBe('case-escalated-normal');
    // self-request was requested after the senior escalation
    expect(data.items.map((i) => i._id)).toEqual(['case-super', 'case-selfreq', 'case-escalated-normal']);
  });

  test('flags eligible when the requester is not the viewer, unless SUPER_ADMIN', async () => {
    const asSuper = await superReviewService.getSuperReviewQueue(superOf(), createMockReq());
    const byId = Object.fromEntries(asSuper.items.map((i) => [i._id, i]));
    expect(byId['case-super'].eligible).toBe(true);
    expect(byId['case-selfreq'].eligible).toBe(false);

    const asSa = await superReviewService.getSuperReviewQueue(sa(), createMockReq());
    const saById = Object.fromEntries(asSa.items.map((i) => [i._id, i]));
    expect(saById['case-selfreq'].eligible).toBe(true);
  });

  test('SUPER_ADMIN backlog covers every escalated pending case including HIGHLY_CLASSIFIED', async () => {
    const data = await superReviewService.getSuperReviewQueue(sa(), createMockReq());
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-super');
    expect(ids).toContain('case-selfreq');
    expect(ids).toContain('case-hc');
    expect(ids).not.toContain('case-decided');
    // not auto-required even for the admin on a non-escalated senior-approved case
    expect(ids).not.toContain('case-senior-approved');
  });

  test('queue items carry the escalation reason and prior review context', async () => {
    const data = await superReviewService.getSuperReviewQueue(superTwo(), createMockReq());
    const item = data.items.find((i) => i._id === 'case-super');
    expect(item.superOfficerReviewReason).toContain('case complexity');
    expect(item.seniorReviewStatus).toBe('APPROVED');
    expect(item.legalReviewStatus).toBe('APPROVED');
    expect(item.legalReviewRequired).toBe(true);
  });
});

/* ------------------------------ context ------------------------------ */

describe('Conditional super officer review: context', () => {
  test('returns escalation, senior/legal results, forensic findings and advisory signals', async () => {
    const ctx = await superReviewService.getSuperReviewContext('case-super', superOf(), createMockReq());
    expect(ctx.superOfficerReviewRequired).toBe(true);
    expect(ctx.superOfficerReviewReason).toContain('case complexity');
    expect(ctx.superReviews.length).toBe(1);
    expect(ctx.latestRound.status).toBe(SUPER_REVIEW_STATUSES.PENDING);
    expect(ctx.seniorReview.status).toBe('APPROVED');
    expect(ctx.legalReview.status).toBe('APPROVED');
    expect(ctx.packageSummary).toBeTruthy();
    expect(ctx.packageSummary.documentCount).toBe(1);
    expect(ctx.packageSummary.evidenceCount).toBe(1);
    expect(ctx.packageSummary.forensic.totalRequests).toBe(1);
    expect(ctx.packageSummary.forensic.completedRequests).toBe(1);
    expect(ctx.packageSummary.forensic.items[0].conclusion).toContain('No technical anomalies');
    // AI advisory is information only — surfaced, never setting the flag.
    expect(ctx.packageSummary.aiAdvisory.highRiskDocuments).toBe(2);
    expect(ctx.canDecide).toBe(true);
    expect(ctx.canView).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_OPENED).length).toBe(1);
  });

  test('logs an unauthorized attempt and blocks callers without the view permission', async () => {
    await expect(superReviewService.getSuperReviewContext('case-super', auditor(), createMockReq())).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('IDOR: a super officer cannot open a case beyond their clearance', async () => {
    await expect(superReviewService.getSuperReviewContext('case-hc', superOf(), createMockReq())).rejects.toThrow('do not have access to this case');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('404 on an unknown case', async () => {
    await expect(superReviewService.getSuperReviewContext('missing-case', superOf(), createMockReq())).rejects.toThrow('Case not found');
  });
});

/* ------------------------------ request ------------------------------ */

describe('Conditional super officer review: explicit escalation', () => {
  test('SENIOR_OFFICER escalates an approved case to higher command with a reason', async () => {
    const ctx = await superReviewService.requestSuperReview('case-req-senior', senior(), createMockReq(), { reason: 'Escalation: complexity threshold requires higher-command oversight.' });
    expect(ctx.superOfficerReviewRequired).toBe(true);
    expect(ctx.superOfficerReviewReason).toContain('complexity threshold');
    expect(ctx.latestRound.round).toBe(1);
    expect(ctx.latestRound.status).toBe(SUPER_REVIEW_STATUSES.PENDING);
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_REQUESTED).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-req-senior');
    expect(caseDoc.superOfficerReviewRequired).toBe(true);
    expect(String(caseDoc.superOfficerReviewRequestedBy)).toBe(users.senior._id);
  });

  test('SUPER_OFFICER can also request higher-command review', async () => {
    const ctx = await superReviewService.requestSuperReview('case-req-super', superTwo(), createMockReq(), { reason: 'Higher-command request for a second-command review on record.' });
    expect(ctx.superOfficerReviewRequired).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_REQUESTED).length).toBe(1);
  });

  test('an escalation request requires a meaningful reason', async () => {
    await expect(superReviewService.requestSuperReview('case-req-senior', senior(), createMockReq(), { reason: 'short' })).rejects.toThrow('A meaningful reason');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_REQUESTED).length).toBe(0);
  });

  test('a second pending escalation is rejected', async () => {
    await expect(superReviewService.requestSuperReview('case-super', sa(), createMockReq(), { reason: 'This case is already under higher-command review pending decision.' })).rejects.toThrow('already pending');
  });

  test('cannot escalate a closed case', async () => {
    await expect(superReviewService.requestSuperReview('case-closed', senior(), createMockReq(), { reason: 'This should never succeed on a closed case.' })).rejects.toThrow('closed or archived');
  });

  test('callers without the request permission are blocked and audited (IO)', async () => {
    await expect(superReviewService.requestSuperReview('case-req-senior', io(), createMockReq(), { reason: 'Investigation officers cannot escalate a case under direct supervision.' })).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('escalation is independent of sensitivity: a NORMAL case can require it by policy', async () => {
    const ctx = await superReviewService.getSuperReviewContext('case-escalated-normal', superTwo(), createMockReq());
    expect(ctx.sensitivity).toBe(SENSITIVITY_LEVELS.NORMAL);
    expect(ctx.superOfficerReviewRequired).toBe(true);
  });
});

/* ------------------------------ approve ------------------------------ */

describe('Conditional super officer review: approve', () => {
  test('approves the pending round; supervisory approval NEVER closes or archives the case', async () => {
    const ctx = await superReviewService.approveSuperReview('case-super', superOf(), createMockReq(), 'Higher-command review complete. Supervisory approval of the package only.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    const round = ctx.latestRound;
    expect(round.status).toBe(SUPER_REVIEW_STATUSES.APPROVED);
    expect(String(round.reviewer)).toBe(users.super._id);
    expect(round.comment).toContain('Supervisory');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_APPROVED).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-super');
    expect(caseDoc.status).toBe(CASE_STATUSES.APPROVED);
    // Never closed / archived / rejected, and no closure fields are set.
    expect([CASE_STATUSES.CLOSED, CASE_STATUSES.ARCHIVED, CASE_STATUSES.REJECTED]).not.toContain(caseDoc.status);
    expect(caseDoc.closedAt).toBeUndefined();
    expect(caseDoc.archivedAt).toBeUndefined();
    expect(caseDoc.closingSummary).toBeUndefined();
    // No legal / guilt / verdict constructs exist on the surface.
    expect(Object.keys(ctx)).not.toEqual(expect.arrayContaining(['guilt', 'verdict', 'courtDecision', 'conviction']));
  });

  test('approval with an empty comment is allowed', async () => {
    const ctx = await superReviewService.approveSuperReview('case-super', superOf(), createMockReq(), '');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    expect(ctx.latestRound.comment).toBeNull();
  });

  test('cannot approve a case that was never escalated', async () => {
    await expect(superReviewService.approveSuperReview('case-noflag', superTwo(), createMockReq(), 'nope')).rejects.toThrow('Higher-command (super officer) review has not been requested');
  });

  test('cannot act on an already-decided super round', async () => {
    await expect(superReviewService.approveSuperReview('case-decided', superOf(), createMockReq(), 'nope')).rejects.toThrow('no pending super officer review round');
  });

  test('enforces separation of duties: the requester cannot decide their own escalation', async () => {
    await expect(superReviewService.approveSuperReview('case-selfreq', superOf(), createMockReq(), 'nope')).rejects.toThrow('cannot decide a super officer review you requested');
  });

  test('SUPER_ADMIN is exempt from the separation of duties rule', async () => {
    const ctx = await superReviewService.approveSuperReview('case-selfreq', sa(), createMockReq(), 'Administrative override of an own escalation on record.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    expect(ctx.latestRound.reviewer).toBeTruthy();
  });

  test('an officer without decision permission cannot approve (SENIOR has no decide rights)', async () => {
    await expect(superReviewService.approveSuperReview('case-super', senior(), createMockReq(), 'nope')).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('archived cases cannot be reviewed for higher-command approval', async () => {
    await expect(superReviewService.approveSuperReview('case-archived', superOf(), createMockReq(), 'nope')).rejects.toThrow('closed or archived');
  });
});

/* ------------------------------ send back ------------------------------ */

describe('Conditional super officer review: send back', () => {
  test('sends the package back for correction with a meaningful comment', async () => {
    const ctx = await superReviewService.sendBackSuperReview('case-super', superOf(), createMockReq(), 'Please address the outstanding financial disclosure gaps in the report.');
    expect(ctx.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
    expect(ctx.latestRound.status).toBe(SUPER_REVIEW_STATUSES.SENT_BACK);
    expect(ctx.latestRound.comment).toContain('financial disclosure');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_SENT_BACK).length).toBe(1);
  });

  test('rejects a send-back without a meaningful comment', async () => {
    await expect(superReviewService.sendBackSuperReview('case-super', superOf(), createMockReq(), 'short')).rejects.toThrow('A meaningful comment');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_SENT_BACK).length).toBe(0);
  });

  test('an officer without decision permission cannot send back', async () => {
    await expect(superReviewService.sendBackSuperReview('case-super', auditor(), createMockReq(), 'Auditors cannot route packages back for correction.')).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });
});

/* ------------------------------ reject ------------------------------ */

describe('Conditional super officer review: reject', () => {
  test('rejects the package and moves the case to REJECTED', async () => {
    const ctx = await superReviewService.rejectSuperReview('case-super', superOf(), createMockReq(), 'The package does not meet higher-command standards for oversight sign-off.');
    expect(ctx.status).toBe(CASE_STATUSES.REJECTED);
    expect(ctx.latestRound.status).toBe(SUPER_REVIEW_STATUSES.REJECTED);
    expect(ctx.latestRound.comment).toContain('oversight sign-off');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_REJECTED).length).toBe(1);
  });

  test('rejects a reject without a meaningful reason', async () => {
    await expect(superReviewService.rejectSuperReview('case-super', superOf(), createMockReq(), 'bad')).rejects.toThrow('A meaningful reason');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_REJECTED).length).toBe(0);
  });

  test('unauthorized rejection is blocked and audited', async () => {
    await expect(superReviewService.rejectSuperReview('case-super', senior(), createMockReq(), 'Seniors cannot reject under higher-command authority.')).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });
});

/* --------------------- end-to-end & integrity safeguards --------------------- */

describe('Conditional super officer review: end-to-end and non-interference', () => {
  test('send-back then re-submission re-opens super round 2, decided by a different officer', async () => {
    const req = createMockReq();
    const escalatedNormal = allCases.find((c) => c._id === 'case-escalated-normal');
    // NORMAL-sensitivity case so the IO owner can re-submit after send-back.
    const sentBack = await superReviewService.sendBackSuperReview('case-escalated-normal', superOf(), req, 'Missing higher-command documentation for the overseas asset trail.');
    expect(sentBack.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);

    await caseService.submitInvestigation('case-escalated-normal', otherIo(), req);

    const approved = await superReviewService.approveSuperReview('case-escalated-normal', superTwo(), req, 'Resubmission satisfies higher-command review requirements.');
    expect(approved.status).toBe(CASE_STATUSES.APPROVED);
    expect(approved.latestRound.round).toBe(2);
    expect(approved.latestRound.status).toBe(SUPER_REVIEW_STATUSES.APPROVED);
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_APPROVED).length).toBe(1);
  });

  test('decisions never write to Document/Evidence/Forensic storage; hashes and chain stay untouched', async () => {
    const req = createMockReq();
    const ctx = await superReviewService.getSuperReviewContext('case-super', superOf(), req);
    expect(ctx.packageSummary).toBeTruthy();
    await superReviewService.approveSuperReview('case-super', superOf(), req, 'Supervisory approval recorded.');
    // The review path is read-only on evidence/document storage.
    expect(Document.find).not.toHaveBeenCalled();
    expect(Document.updateMany).not.toHaveBeenCalled();
    expect(Evidence.find).not.toHaveBeenCalled();
    expect(Evidence.updateMany).not.toHaveBeenCalled();
    expect(ForensicExaminationRequest.findById).not.toHaveBeenCalled();
    // No case document was left partially modified.
    const caseDoc = allCases.find((c) => c._id === 'case-super');
    expect(caseDoc.superReviews[0].reviewer).toBeTruthy();
    expect(caseDoc.superReviews[0].reviewedAt).toBeInstanceOf(Date);
  });

  test('every decision writes an auditable round and a tamper-evident audit entry', async () => {
    await superReviewService.approveSuperReview('case-super', superOf(), createMockReq(), 'Authorized.');
    const caseDoc = allCases.find((c) => c._id === 'case-super');
    expect(caseDoc.superReviews[0].reviewer).toBeTruthy();
    expect(callsWithEvent(AUDIT_EVENTS.SUPER_REVIEW_APPROVED).length).toBe(1);
  });

  test('prior review history stays intact through the super review', async () => {
    await superReviewService.approveSuperReview('case-super', superOf(), createMockReq(), 'Approved.');
    const caseDoc = allCases.find((c) => c._id === 'case-super');
    expect(caseDoc.seniorReviews[0].status).toBe('APPROVED');
    expect(caseDoc.legalReviews[0].status).toBe('APPROVED');
    expect(caseDoc.superReviews[0].round).toBe(1);
    expect(caseDoc.timeline.some((t) => t.type === 'SUPER_REVIEW_APPROVED')).toBe(true);
  });

  test('cross-case references are never pulled into the decision surface', async () => {
    const ctx = await superReviewService.getSuperReviewContext('case-super', superOf(), createMockReq());
    // The package summary is scoped strictly to the reviewed case.
    const countCall = Document.countDocuments.mock.calls.find(([q]) => q && !q['aiResults.verification.overallRisk']);
    expect(countCall[0]).toEqual({ caseId: 'case-super' });
    expect(ctx.packageSummary.aiAdvisory.highRiskDocuments).toBe(2);
    // The decision path never reads document records by reference.
    expect(Document.find).not.toHaveBeenCalled();
  });
});

function otherSuperOwnerIo() {
  return { id: users.super2._id, role: ROLES.SUPER_OFFICER, email: users.super2.email, permissions: [] };
}