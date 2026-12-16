const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CASE_STATUSES,
  SENSITIVITY_LEVELS,
  AUDIT_EVENTS,
  SENIOR_REVIEW_STATUSES,
  SENIOR_REVIEW_STATUS_TRANSITIONS,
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
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const seniorReviewService = require('../src/services/seniorReview.service');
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
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
};

const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const superOf = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const io = () => ({ id: users.io._id, role: ROLES.INVESTIGATION_OFFICER, email: users.io.email, permissions: [] });
const otherIo = () => ({ id: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER, email: users.otherIo.email, permissions: [] });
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
    submittedBy: users.io._id,
    submittedAt: new Date('2026-09-01T10:00:00.000Z'),
    ...overrides,
  };
}

function roundFactory(overrides = {}) {
  const base = {
    round: 1,
    status: SENIOR_REVIEW_STATUSES.PENDING,
    assignedTo: users.senior._id,
    reviewer: null,
    reviewedAt: null,
    comment: null,
    reportVersion: 1,
    submittedBy: users.io._id,
    submittedAt: new Date('2026-09-01T10:00:00.000Z'),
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
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    priority: 'MEDIUM',
    createdBy: users.io._id,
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
let submissions = [];

const caseDocsByFilter = (query = {}) => {
  const filtered = allCases.filter((c) => {
    if (query['deleted.isDeleted'] === false && c.deleted && c.deleted.isDeleted) return false;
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
  const pendingByIo = mockCaseDoc({
    _id: 'case-pending',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.PENDING_REVIEW,
    createdBy: users.io._id,
    seniorOfficer: users.senior._id,
    investigationReport: reportFactory(),
    seniorReviews: [roundFactory()],
  });
  const pendingSelfAuthored = mockCaseDoc({
    _id: 'case-selfauthored',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.PENDING_REVIEW,
    createdBy: users.senior._id,
    seniorOfficer: users.senior._id,
    investigationReport: reportFactory({ submittedBy: users.senior._id }),
    seniorReviews: [roundFactory({ submittedBy: users.senior._id })],
  });
  const pendingNoRound = mockCaseDoc({
    _id: 'case-noround',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.PENDING_REVIEW,
    createdBy: users.otherIo._id,
    seniorOfficer: users.super._id,
    investigationReport: reportFactory({ submittedBy: users.otherIo._id }),
    seniorReviews: [],
  });
  const underInvestigation = mockCaseDoc({
    _id: 'case-underway',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    createdBy: users.otherIo._id,
    seniorOfficer: users.senior._id,
    investigationReport: reportFactory({ submittedBy: users.otherIo._id }),
    seniorReviews: [],
  });
  allCases = [pendingByIo, pendingSelfAuthored, pendingNoRound, underInvestigation];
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

describe('Senior Review permission matrix', () => {
  test('SENIOR_OFFICER and SUPER_OFFICER hold all four senior.review permissions', () => {
    [ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER].forEach((role) => {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms).toContain(PERMISSIONS.SENIOR_REVIEW_VIEW);
      expect(perms).toContain(PERMISSIONS.SENIOR_REVIEW_APPROVE);
      expect(perms).toContain(PERMISSIONS.SENIOR_REVIEW_SEND_BACK);
      expect(perms).toContain(PERMISSIONS.SENIOR_REVIEW_REJECT);
    });
  });

  test('AUDITOR and INVESTIGATION_OFFICER cannot approve senior review', () => {
    [ROLES.AUDITOR, ROLES.INVESTIGATION_OFFICER].forEach((role) => {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms).not.toContain(PERMISSIONS.SENIOR_REVIEW_APPROVE);
      expect(perms).not.toContain(PERMISSIONS.SENIOR_REVIEW_SEND_BACK);
      expect(perms).not.toContain(PERMISSIONS.SENIOR_REVIEW_REJECT);
    });
  });

  test('SUPER_ADMIN has every senior.review permission', () => {
    Object.values(PERMISSIONS).forEach((perm) => {
      expect(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN]).toContain(perm);
    });
  });
});

describe('Senior Review statuses', () => {
  test('PENDING is the only open state and terminates upon decision', () => {
    expect(SENIOR_REVIEW_STATUS_TRANSITIONS[SENIOR_REVIEW_STATUSES.PENDING]).toEqual([
      SENIOR_REVIEW_STATUSES.APPROVED,
      SENIOR_REVIEW_STATUSES.SENT_BACK,
      SENIOR_REVIEW_STATUSES.REJECTED,
    ]);
    expect(SENIOR_REVIEW_STATUS_TRANSITIONS[SENIOR_REVIEW_STATUSES.APPROVED]).toEqual([]);
    expect(SENIOR_REVIEW_STATUS_TRANSITIONS[SENIOR_REVIEW_STATUSES.SENT_BACK]).toEqual([]);
    expect(SENIOR_REVIEW_STATUS_TRANSITIONS[SENIOR_REVIEW_STATUSES.REJECTED]).toEqual([]);
  });
});

describe('Senior Review queue', () => {
  test('returns only PENDING_REVIEW cases accessible to the caller', async () => {
    const data = await seniorReviewService.getSeniorReviewQueue(senior(), createMockReq());
    expect(data.status).toBe(CASE_STATUSES.PENDING_REVIEW);
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-pending');
    expect(ids).toContain('case-selfauthored');
    expect(ids).toContain('case-noround');
    expect(ids).not.toContain('case-underway');
  });

  test('flags self-authored / self-created cases as not eligible', async () => {
    const data = await seniorReviewService.getSeniorReviewQueue(senior(), createMockReq());
    const byId = Object.fromEntries(data.items.map((i) => [i._id, i]));
    expect(byId['case-pending'].eligible).toBe(true);
    expect(byId['case-selfauthored'].eligible).toBe(false);
  });

  test('SUPER_ADMIN is always eligible regardless of authorship', async () => {
    const data = await seniorReviewService.getSeniorReviewQueue(sa(), createMockReq());
    const byId = Object.fromEntries(data.items.map((i) => [i._id, i]));
    expect(byId['case-selfauthored'].eligible).toBe(true);
  });

  test('exposes live pending round state on each item', async () => {
    const data = await seniorReviewService.getSeniorReviewQueue(senior(), createMockReq());
    const item = data.items.find((i) => i._id === 'case-pending');
    expect(item.round).toBe(1);
    expect(item.roundStatus).toBe(SENIOR_REVIEW_STATUSES.PENDING);
    expect(item.reportVersion).toBe(1);
  });
});

describe('Senior Review context', () => {
  test('returns rounds, pending state and decision capability', async () => {
    const ctx = await seniorReviewService.getSeniorReviewContext('case-pending', senior(), createMockReq());
    expect(ctx.status).toBe(CASE_STATUSES.PENDING_REVIEW);
    expect(ctx.seniorReviews.length).toBe(1);
    expect(ctx.latestRound.status).toBe(SENIOR_REVIEW_STATUSES.PENDING);
    expect(ctx.canDecide).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_OPENED).length).toBe(1);
  });

  test('logs an unauthorized attempt and blocks callers without the view permission', async () => {
    await expect(seniorReviewService.getSeniorReviewContext('case-pending', io(), createMockReq())).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('404 on unknown case', async () => {
    await expect(seniorReviewService.getSeniorReviewContext('missing-case', senior(), createMockReq())).rejects.toThrow('Case not found');
  });
});

describe('Senior Review approve', () => {
  test('approves a pending submission and moves the case to APPROVED', async () => {
    const req = createMockReq();
    const ctx = await seniorReviewService.approveSeniorReview('case-pending', senior(), req, 'Package reviewed and verified.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    const round = ctx.latestRound;
    expect(round.status).toBe(SENIOR_REVIEW_STATUSES.APPROVED);
    expect(String(round.reviewer)).toBe(users.senior._id);
    expect(round.comment).toBe('Package reviewed and verified.');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_APPROVED).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-pending');
    expect(caseDoc.status).toBe(CASE_STATUSES.APPROVED);
    expect(caseDoc.approvedAt).toBeInstanceOf(Date);
  });

  test('approval with an empty comment is allowed', async () => {
    const ctx = await seniorReviewService.approveSeniorReview('case-pending', senior(), createMockReq(), '');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
    expect(ctx.latestRound.comment).toBeNull();
  });

  test('blocks callers lacking the approve permission', async () => {
    await expect(seniorReviewService.approveSeniorReview('case-pending', io(), createMockReq(), 'nope')).rejects.toThrow('do not have permission');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBeGreaterThanOrEqual(1);
  });

  test('enforces separation of duties for a self-submitted case', async () => {
    await expect(seniorReviewService.approveSeniorReview('case-selfauthored', senior(), createMockReq(), 'nope')).rejects.toThrow('cannot review an investigation you submitted');
  });

  test('SUPER_ADMIN is exempt from the separation of duties rule', async () => {
    const ctx = await seniorReviewService.approveSeniorReview('case-selfauthored', sa(), createMockReq(), 'Overriding approval on record.');
    expect(ctx.status).toBe(CASE_STATUSES.APPROVED);
  });

  test('cannot approve a case that is not PENDING_REVIEW', async () => {
    await expect(seniorReviewService.approveSeniorReview('case-underway', senior(), createMockReq(), 'nope')).rejects.toThrow('Only PENDING_REVIEW cases are reviewable');
  });

  test('approval lazy-creates a pending round for cases left in PENDING_REVIEW by the direct update path', async () => {
    const ctx = await seniorReviewService.approveSeniorReview('case-noround', superOf(), createMockReq(), 'Round 1 approved from the direct update path.');
    expect(ctx.seniorReviews.length).toBe(1);
    expect(ctx.latestRound.round).toBe(1);
    expect(ctx.latestRound.status).toBe(SENIOR_REVIEW_STATUSES.APPROVED);
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_APPROVED).length).toBe(1);
  });
});

describe('Senior Review send back', () => {
  test('sends the case back for correction with a meaningful comment', async () => {
    const ctx = await seniorReviewService.sendBackSeniorReview('case-pending', senior(), createMockReq(), 'Please address the outstanding CCTV timeline questions.');
    expect(ctx.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
    expect(ctx.latestRound.status).toBe(SENIOR_REVIEW_STATUSES.SENT_BACK);
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_SENT_BACK).length).toBe(1);
    const caseDoc = allCases.find((c) => c._id === 'case-pending');
    expect(caseDoc.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
  });

  test('rejects a send-back without a meaningful comment', async () => {
    await expect(seniorReviewService.sendBackSeniorReview('case-pending', senior(), createMockReq(), 'short')).rejects.toThrow('A meaningful comment');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_SENT_BACK).length).toBe(0);
  });

  test('rejects a send-back on a case that has already been decided', async () => {
    await seniorReviewService.approveSeniorReview('case-pending', senior(), createMockReq(), 'done');
    await expect(seniorReviewService.sendBackSeniorReview('case-pending', senior(), createMockReq(), 'Something was actually wrong here.')).rejects.toThrow('Only PENDING_REVIEW cases are reviewable');
  });
});

describe('Senior Review reject', () => {
  test('rejects a pending submission and moves the case to REJECTED', async () => {
    const ctx = await seniorReviewService.rejectSeniorReview('case-pending', senior(), createMockReq(), 'The submission is incomplete and must be reworked.');
    expect(ctx.status).toBe(CASE_STATUSES.REJECTED);
    expect(ctx.latestRound.status).toBe(SENIOR_REVIEW_STATUSES.REJECTED);
    expect(ctx.latestRound.comment).toBe('The submission is incomplete and must be reworked.');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_REJECTED).length).toBe(1);
  });

  test('rejects a reject without a meaningful reason', async () => {
    await expect(seniorReviewService.rejectSeniorReview('case-pending', senior(), createMockReq(), 'bad')).rejects.toThrow('A meaningful reason');
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_REJECTED).length).toBe(0);
  });
});

describe('Senior Review end-to-end with re-submission', () => {
  test('send-back then re-submission opens round 2 which can be approved', async () => {
    await seniorReviewService.sendBackSeniorReview('case-pending', senior(), createMockReq(), 'Please include the missing interview transcripts.');

    const req = createMockReq();
    const submitted = await caseService.submitInvestigation('case-pending', io(), req);
    expect(submitted.status).toBe(CASE_STATUSES.PENDING_REVIEW);
    expect(submitted.seniorReviews.length).toBe(2);
    expect(submitted.seniorReviews[0].round).toBe(2);
    expect(submitted.seniorReviews[0].status).toBe(SENIOR_REVIEW_STATUSES.PENDING);
    expect(callsWithEvent(AUDIT_EVENTS.INVESTIGATION_REPORT_SUBMITTED).length).toBe(1);

    const approved = await seniorReviewService.approveSeniorReview('case-pending', senior(), createMockReq(), 'Resubmission verified and accepted.');
    expect(approved.status).toBe(CASE_STATUSES.APPROVED);
    expect(approved.latestRound.round).toBe(2);
    expect(approved.latestRound.status).toBe(SENIOR_REVIEW_STATUSES.APPROVED);
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_APPROVED).length).toBe(1);
    expect(callsWithEvent(AUDIT_EVENTS.SENIOR_REVIEW_OPENED).length).toBeGreaterThanOrEqual(1);
  });
});