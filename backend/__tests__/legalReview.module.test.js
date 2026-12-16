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
  LEGAL_REVIEW_STATUSES,
  LEGAL_REVIEW_STATUS_TRANSITIONS,
} = require('../src/utils/constants');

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
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const legalReviewService = require('../src/services/legalReview.service');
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
  io: { _id: 'u-io', name: 'Investigation Officer', email: 'io@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  otherIo: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  legal: { _id: 'u-legal', name: 'Legal Officer', email: 'legal@capstone.com', role: ROLES.LEGAL_OFFICER, isActive: true, department: 'Legal' },
  otherLegal: { _id: 'u-legal2', name: 'Other Legal Officer', email: 'legal2@capstone.com', role: ROLES.LEGAL_OFFICER, isActive: true, department: 'Legal' },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
};

const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const superOf = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const io = () => ({ id: users.io._id, role: ROLES.INVESTIGATION_OFFICER, email: users.io.email, permissions: [] });
const otherIo = () => ({ id: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER, email: users.otherIo.email, permissions: [] });
const legal = () => ({ id: users.legal._id, role: ROLES.LEGAL_OFFICER, email: users.legal.email, permissions: [] });
const auditor = () => ({ id: users.auditor._id, role: ROLES.AUDITOR, email: users.auditor.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });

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

function legalRoundFactory(overrides = {}) {
  const base = {
    round: 1,
    status: LEGAL_REVIEW_STATUSES.PENDING,
    requester: users.otherIo._id,
    requestedAt: new Date('2026-09-02T09:00:00.000Z'),
    requestReason: 'Sanctioned cross-border elements require legal evaluation.',
    reviewer: null,
    reviewedAt: null,
    comment: null,
  };
  return { ...base, ...overrides };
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
    if (query.legalReviewRequired !== undefined && c.legalReviewRequired !== query.legalReviewRequired) return false;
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
  const pendingLegal = mockCaseDoc({
    _id: 'case-legal',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    legalReviewRequired: true,
    legalReviewReason: 'Sanctioned cross-border elements require legal evaluation.',
    legalReviewRequestedBy: users.otherIo._id,
    legalReviews: [legalRoundFactory()],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.legal._id, role: ROLES.LEGAL_OFFICER }],
    investigationReport: reportFactory(),
  });
  const requesterIsReviewer = mockCaseDoc({
    _id: 'case-selfrequest',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    legalReviewRequired: true,
    legalReviewReason: 'Requesting officer is also the deciding legal officer.',
    legalReviewRequestedBy: users.legal._id,
    legalReviews: [legalRoundFactory({ requester: users.legal._id })],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.legal._id, role: ROLES.LEGAL_OFFICER }],
  });
  const alreadyDecided = mockCaseDoc({
    _id: 'case-decided',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.APPROVED,
    legalReviewRequired: true,
    legalReviewReason: 'Routine legal confirmation of the approved package.',
    legalReviewRequestedBy: users.otherIo._id,
    legalReviews: [legalRoundFactory({ status: LEGAL_REVIEW_STATUSES.APPROVED, reviewer: users.legal._id, reviewedAt: new Date(), comment: 'Package reviewed and verified.' })],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.legal._id, role: ROLES.LEGAL_OFFICER }],
  });
  const foreignTeam = mockCaseDoc({
    _id: 'case-other-team',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    legalReviewRequired: true,
    legalReviewReason: 'Cross-team legal matter outside this officer team.',
    legalReviewRequestedBy: users.otherIo._id,
    legalReviews: [legalRoundFactory()],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.otherLegal._id, role: ROLES.LEGAL_OFFICER }],
  });
  const requestableByIo = mockCaseDoc({
    _id: 'case-req-io',
    caseNumber: 'CASE-2026-000005',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    legalReviewRequired: false,
    createdBy: users.io._id,
    assignedOfficers: [{ userId: users.io._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  const notFlagged = mockCaseDoc({
    _id: 'case-noflag',
    caseNumber: 'CASE-2026-000006',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    legalReviewRequired: false,
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER }, { userId: users.legal._id, role: ROLES.LEGAL_OFFICER }],
  });
  const requestableBySenior = mockCaseDoc({
    _id: 'case-req-senior',
    caseNumber: 'CASE-2026-000007',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    legalReviewRequired: false,
    createdBy: users.senior._id,
  });
  const closed = mockCaseDoc({
    _id: 'case-closed',
    caseNumber: 'CASE-2026-000008',
    status: CASE_STATUSES.CLOSED,
    closedAt: new Date(),
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    legalReviewRequired: false,
    createdBy: users.io._id,
    assignedOfficers: [{ userId: users.io._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  const archived = mockCaseDoc({
    _id: 'case-archived',
    caseNumber: 'CASE-2026-000009',
    status: CASE_STATUSES.ARCHIVED,
    archivedAt: new Date(),
    legalReviewRequired: true,
    legalReviewRequestedBy: users.otherIo._id,
    legalReviews: [legalRoundFactory()],
    createdBy: users.otherIo._id,
    assignedOfficers: [{ userId: users.legal._id, role: ROLES.LEGAL_OFFICER }],
  });
  allCases = [pendingLegal, requesterIsReviewer, alreadyDecided, foreignTeam, requestableByIo, notFlagged, requestableBySenior, closed, archived];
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
  AuditLog.find = jest.fn(() => asChain([]));
});

/* ------------------------------ constants ------------------------------ */

describe('Conditional legal review: constants', () => {
  test('LEGAL_OFFICER holds all five legal.review permissions', () => {
    const perms = ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER];
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_VIEW);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_REQUEST);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_APPROVE);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_SEND_BACK);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_REJECT);
  });

  test('IO, SENIOR and SUPER may VIEW and REQUEST but never decide', () => {
    [ROLES.INVESTIGATION_OFFICER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER].forEach((role) => {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_VIEW);
      expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_REQUEST);
      expect(perms).not.toContain(PERMISSIONS.LEGAL_REVIEW_APPROVE);
      expect(perms).not.toContain(PERMISSIONS.LEGAL_REVIEW_SEND_BACK);
      expect(perms).not.toContain(PERMISSIONS.LEGAL_REVIEW_REJECT);
    });
  });

  test('AUDITOR and COURT_USER hold no legal.review permissions', () => {
    [ROLES.AUDITOR, ROLES.COURT_USER].forEach((role) => {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms.some((p) => p.startsWith('legal.review'))).toBe(false);
    });
  });

  test('SUPER_ADMIN has every permission in the platform', () => {
    Object.values(PERMISSIONS).forEach((perm) => {
      expect(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN]).toContain(perm);
    });
  });

  test('PENDING is the only open legal state; decisions terminate it', () => {
    expect(LEGAL_REVIEW_STATUS_TRANSITIONS[LEGAL_REVIEW_STATUSES.PENDING]).toEqual([
      LEGAL_REVIEW_STATUSES.APPROVED,
      LEGAL_REVIEW_STATUSES.SENT_BACK,
      LEGAL_REVIEW_STATUSES.REJECTED,
    ]);
    expect(LEGAL_REVIEW_STATUS_TRANSITIONS[LEGAL_REVIEW_STATUSES.APPROVED]).toEqual([]);
    expect(LEGAL_REVIEW_STATUS_TRANSITIONS[LEGAL_REVIEW_STATUSES.SENT_BACK]).toEqual([]);
    expect(LEGAL_REVIEW_STATUS_TRANSITIONS[LEGAL_REVIEW_STATUSES.REJECTED]).toEqual([]);
  });

  test('legal review audit events are categorized and the unauthorized attempt is HIGH severity', () => {
    [AUDIT_EVENTS.LEGAL_REVIEW_REQUESTED, AUDIT_EVENTS.LEGAL_REVIEW_OPENED, AUDIT_EVENTS.LEGAL_REVIEW_APPROVED, AUDIT_EVENTS.LEGAL_REVIEW_SENT_BACK, AUDIT_EVENTS.LEGAL_REVIEW_REJECTED].forEach((event) => {
      expect(CATEGORY_BY_EVENT[event]).toBe(EVENT_CATEGORIES.WORKFLOW_MANAGEMENT);
    });
    expect(CATEGORY_BY_EVENT[AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT]).toBe(EVENT_CATEGORIES.AUTHORIZATION);
    expect(SEVERITY_BY_EVENT[AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT]).toBe(SEVERITY.HIGH);
  });
});

/* ------------------------------ queue ------------------------------ */

describe('Conditional legal review: queue', () => {
  test('returns only flagged cases with a pending legal round that are in the caller team', async () => {
    const data = await legalReviewService.getLegalReviewQueue(legal(), createMockReq());
    expect(data.status).toBe(LEGAL_REVIEW_STATUSES.PENDING);
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-legal');
    expect(ids).toContain('case-selfrequest');
    // decided round or foreign team excluded
    expect(ids).not.toContain('case-decided');
    expect(ids).not.toContain('case-other-team');
    expect(ids).not.toContain('case-req-io');
  });

  test('orders pending cases oldest request first (FIFO)', async () => {
    const early = allCases.find((c) => c._id === 'case-legal');
    const later = allCases.find((c) => c._id === 'case-selfrequest');
    later.legalReviews[0].requestedAt = new Date('2026-09-03T09:00:00.000Z');
    const data = await legalReviewService.getLegalReviewQueue(legal(), createMockReq());
    expect(data.items[0]._id).toBe(early._id);
    expect(data.items[data.items.length - 1]._id).toBe(later._id);
  });

  test('flags eligible when the requester is not the viewer, unless SUPER_ADMIN', async () => {
    const asLegal = await legalReviewService.getLegalReviewQueue(legal(), createMockReq());
    const legalById = Object.fromEntries(asLegal.items.map((i) => [i._id, i]));
    expect(legalById['case-legal'].eligible).toBe(true);
    expect(legalById['case-selfrequest'].eligible).toBe(false);

    const asSa = await legalReviewService.getLegalReviewQueue(sa(), createMockReq());
    const saById = Object.fromEntries(asSa.items.map((i) => [i._id, i]));
    expect(saById['case-selfrequest'].eligible).toBe(true);
  });

  test('SUPER_ADMIN backlog covers every flagged pending case including foreign teams', async () => {
    const data = await legalReviewService.getLegalReviewQueue(sa(), createMockReq());
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-legal');
    expect(ids).toContain('case-selfrequest');
    expect(ids).toContain('case-other-team');
    expect(ids).not.toContain('case-decided');
  });
});

/* ------------------------------ context ------------------------------ */

describe('Conditional legal review: context', () => {
  test('returns the flag, reason and round history with decision capability', async () => {
    const ctx = await legalReviewService.getLegalReviewContext('case-legal', legal(), createMockReq());
    expect(ctx.legalReviewRequired).toBe(true);
    expect(ctx.legalReviewReason).toContain('cross-border');
    expect(ctx.legalReviews.length).toBe(1);
    expect(ctx.latestRound.status).toBe(LEGAL_REVIEW_STATUSES.PENDING);
    expect(ctx.canDecide).toBe(true);
    expect(ctx.canView).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_OPENED).length).toBe(1);
  });

  test('logs an unauthorized attempt and blocks callers without the view permission', async () => {
    await expect(legalReviewService.getLegalReviewContext('case-legal', auditor(), createMockReq())).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('IDOR: a legal officer outside the case team is denied the context', async () => {
    await expect(legalReviewService.getLegalReviewContext('case-other-team', legal(), createMockReq())).rejects.toThrow('do not have access to this case');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('404 on an unknown case', async () => {
    await expect(legalReviewService.getLegalReviewContext('missing-case', legal(), createMockReq())).rejects.toThrow('Case not found');
  });
});

/* ------------------------------ request ------------------------------ */

describe('Conditional legal review: explicit request', () => {
  test('INVESTIGATION_OFFICER requests legal review with a reason and opens round 1', async () => {
    const ctx = await legalReviewService.requestLegalReview('case-req-io', io(), createMockReq(), { reason: 'Sanctioned overseas transfers require legal sign-off.' });
    expect(ctx.legalReviewRequired).toBe(true);
    expect(ctx.legalReviewReason).toContain('Sanctioned overseas');
    expect(ctx.latestRound.round).toBe(1);
    expect(ctx.latestRound.status).toBe(LEGAL_REVIEW_STATUSES.PENDING);
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_REQUESTED).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-req-io');
    expect(caseDoc.legalReviewRequired).toBe(true);
    expect(String(caseDoc.legalReviewRequestedBy)).toBe(users.io._id);
  });

  test('SENIOR_OFFICER can also request legal review', async () => {
    const ctx = await legalReviewService.requestLegalReview('case-req-senior', senior(), createMockReq(), { reason: 'International dimension requires senior-flagged legal review.' });
    expect(ctx.legalReviewRequired).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_REQUESTED).length).toBe(1);
  });

  test('a request requires a meaningful reason', async () => {
    await expect(legalReviewService.requestLegalReview('case-req-io', io(), createMockReq(), { reason: 'short' })).rejects.toThrow('A meaningful reason');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_REQUESTED).length).toBe(0);
  });

  test('a second pending request is rejected', async () => {
    await expect(legalReviewService.requestLegalReview('case-legal', sa(), createMockReq(), { reason: 'This case is already under legal review pending decision.' })).rejects.toThrow('already pending');
  });

  test('cannot request legal review on a closed case', async () => {
    await expect(legalReviewService.requestLegalReview('case-closed', io(), createMockReq(), { reason: 'This should never succeed on a closed case.' })).rejects.toThrow('closed or archived');
  });

  test('callers without the request permission are blocked and audited', async () => {
    await expect(legalReviewService.requestLegalReview('case-req-io', auditor(), createMockReq(), { reason: 'Auditors cannot trigger legal review for a case.' })).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });
});

/* ------------------------------ approve ------------------------------ */

describe('Conditional legal review: approve', () => {
  test('approves the pending round and moves the case to APPROVED (never closes it)', async () => {
    const ctx = await legalReviewService.approveLegalReview('case-legal', legal(), createMockReq(), 'Package reviewed and verified.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    const round = ctx.latestRound;
    expect(round.status).toBe(LEGAL_REVIEW_STATUSES.APPROVED);
    expect(String(round.reviewer)).toBe(users.legal._id);
    expect(round.comment).toBe('Package reviewed and verified.');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_APPROVED).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-legal');
    expect(caseDoc.status).toBe(CASE_STATUSES.APPROVED);
    expect(caseDoc.approvedAt).toBeInstanceOf(Date);
    // Legal approval never closes or archives the case.
    expect(caseDoc.status).not.toBe(CASE_STATUSES.CLOSED);
    expect(caseDoc.status).not.toBe(CASE_STATUSES.ARCHIVED);
    expect(caseDoc.closedAt).toBeUndefined();
    expect(caseDoc.archivedAt).toBeUndefined();
  });

  test('approval with an empty comment is allowed', async () => {
    const ctx = await legalReviewService.approveLegalReview('case-legal', legal(), createMockReq(), '');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    expect(ctx.latestRound.comment).toBeNull();
  });

  test('cannot approve a legal review that was never requested', async () => {
    await expect(legalReviewService.approveLegalReview('case-noflag', legal(), createMockReq(), 'nope')).rejects.toThrow('Legal review has not been requested');
  });

  test('cannot act on an already-decided legal round', async () => {
    await expect(legalReviewService.approveLegalReview('case-decided', legal(), createMockReq(), 'nope')).rejects.toThrow('no pending legal review round');
  });

  test('enforces separation of duties: the requester cannot decide their own request', async () => {
    await expect(legalReviewService.approveLegalReview('case-selfrequest', legal(), createMockReq(), 'nope')).rejects.toThrow('cannot decide a legal review you requested');
  });

  test('SUPER_ADMIN is exempt from the separation of duties rule', async () => {
    const ctx = await legalReviewService.approveLegalReview('case-selfrequest', sa(), createMockReq(), 'Administrative override of an own request on record.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    expect(ctx.latestRound.reviewer).toBeTruthy();
  });

  test('archived cases cannot be reviewed', async () => {
    await expect(legalReviewService.approveLegalReview('case-archived', legal(), createMockReq(), 'nope')).rejects.toThrow('closed or archived');
  });
});

/* ------------------------------ send back ------------------------------ */

describe('Conditional legal review: send back', () => {
  test('sends the case back for correction with a meaningful comment', async () => {
    const ctx = await legalReviewService.sendBackLegalReview('case-legal', legal(), createMockReq(), 'Please address the outstanding sanction exemptions in the report.');
    expect(ctx.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
    expect(ctx.latestRound.status).toBe(LEGAL_REVIEW_STATUSES.SENT_BACK);
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_SENT_BACK).length).toBe(1);
  });

  test('rejects a send-back without a meaningful comment', async () => {
    await expect(legalReviewService.sendBackLegalReview('case-legal', legal(), createMockReq(), 'short')).rejects.toThrow('A meaningful comment');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_SENT_BACK).length).toBe(0);
  });
});

/* ------------------------------ reject ------------------------------ */

describe('Conditional legal review: reject', () => {
  test('rejects the package and moves the case to REJECTED', async () => {
    const ctx = await legalReviewService.rejectLegalReview('case-legal', legal(), createMockReq(), 'The package does not meet the evidentiary standards for legal clearance.');
    expect(ctx.status).toBe(CASE_STATUSES.REJECTED);
    expect(ctx.latestRound.status).toBe(LEGAL_REVIEW_STATUSES.REJECTED);
    expect(ctx.latestRound.comment).toContain('evidentiary standards');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_REJECTED).length).toBe(1);
  });

  test('rejects a reject without a meaningful reason', async () => {
    await expect(legalReviewService.rejectLegalReview('case-legal', legal(), createMockReq(), 'bad')).rejects.toThrow('A meaningful reason');
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_REJECTED).length).toBe(0);
  });
});

/* ------------------------- end-to-end & integrity ------------------------- */

describe('Conditional legal review: end-to-end and non-interference', () => {
  test('send-back then re-submission opens legal round 2; hashes are never touched', async () => {
    const req = createMockReq();
    const sentBack = await legalReviewService.sendBackLegalReview('case-legal', legal(), req, 'Missing legal authority documentation for the transferred exhibits.');
    expect(sentBack.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);

    await caseService.submitInvestigation('case-legal', otherIo(), req);
    expect(callsWithEvent(AUDIT_EVENTS.INVESTIGATION_REPORT_SUBMITTED).length).toBe(1);

    const approved = await legalReviewService.approveLegalReview('case-legal', legal(), req, 'Resubmission meets legal clearance requirements.');
    expect(approved.status).toBe(CASE_STATUSES.APPROVED);
    expect(approved.latestRound.round).toBe(2);
    expect(approved.latestRound.status).toBe(LEGAL_REVIEW_STATUSES.APPROVED);
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_APPROVED).length).toBe(1);

    // The legal action path never writes to Document/Evidence storage.
    expect(Document.find).not.toHaveBeenCalled();
    expect(Document.updateMany).not.toHaveBeenCalled();
    expect(Evidence.find).not.toHaveBeenCalled();
    expect(Evidence.updateMany).not.toHaveBeenCalled();
  });

  test('every decision writes an auditable round and an audit log entry', async () => {
    await legalReviewService.approveLegalReview('case-legal', legal(), createMockReq(), 'Authorized.');
    const caseDoc = allCases.find((c) => c._id === 'case-legal');
    expect(caseDoc.legalReviews[0].reviewer).toBeTruthy();
    expect(callsWithEvent(AUDIT_EVENTS.LEGAL_REVIEW_APPROVED).length).toBe(1);
  });
});