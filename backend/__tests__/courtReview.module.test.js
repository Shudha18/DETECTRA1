/* ============================================================================
   PART 8 — CONDITIONAL COURT USER REVIEW & CONTROLLED COURT-SIDE ACCESS
   ============================================================================
   COURT_USER is a controlled court-side access/review role. Court review is
   CONDITIONAL: engaged only by an explicit, audited courtReviewRequired flag +
   meaningful reason, never automatically by document type, sensitivity, or AI.
   COURT_USER case access is assignment-scoped to an active review round on a
   court-ready case and every court-side action is audited. Completion of a
   court-side review NEVER closes or archives the case.
   ========================================================================== */

const { ROLES, PERMISSIONS, ROLE_PERMISSIONS, CASE_STATUSES, SENSITIVITY_LEVELS,
  COURT_REVIEW_STATUSES, COURT_REVIEW_STATUS_TRANSITIONS, AUDIT_EVENTS,
  DOCUMENT_TYPES, WORKFLOW_ENTITY_TYPES } = require('../src/utils/constants');
const engine = require('../src/workflows/engine');

jest.mock('../src/models/Case');
jest.mock('../src/models/Document', () => ({
  countDocuments: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  updateMany: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/Evidence', () => ({
  countDocuments: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  updateMany: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/ForensicExaminationRequest', () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../src/models/User', () => ({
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
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const courtReviewService = require('../src/services/courtReview.service');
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
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
  court2: { _id: 'u-court2', name: 'Court User Two', email: 'court2@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
};

const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const superOf = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const io = () => ({ id: users.io._id, role: ROLES.INVESTIGATION_OFFICER, email: users.io.email, permissions: [] });
const otherIo = () => ({ id: users.otherIo._id, role: ROLES.INVESTIGATION_OFFICER, email: users.otherIo.email, permissions: [] });
const legal = () => ({ id: users.legal._id, role: ROLES.LEGAL_OFFICER, email: users.legal.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });
const court2 = () => ({ id: users.court2._id, role: ROLES.COURT_USER, email: users.court2.email, permissions: [] });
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
    reviewer: users.legal._id,
    reviewedAt: new Date('2026-09-01T14:00:00.000Z'),
    comment: 'Legal evaluation of the package reviewed and verified.',
    ...overrides,
  };
}

function superRound(overrides = {}) {
  return {
    round: 1,
    status: 'APPROVED',
    requester: users.senior._id,
    requestedAt: new Date('2026-09-02T09:00:00.000Z'),
    requestReason: 'Escalation: case complexity requires higher-command review.',
    reviewer: users.super._id,
    reviewedAt: new Date('2026-09-02T10:00:00.000Z'),
    comment: 'Package reviewed and verified under higher command.',
    ...overrides,
  };
}

function courtRound(overrides = {}) {
  return {
    round: 1,
    status: COURT_REVIEW_STATUSES.REQUESTED,
    requester: users.sa._id,
    requestedAt: new Date('2026-09-02T11:00:00.000Z'),
    requestReason: 'Admissibility of the evidence package requires a court-side review.',
    assignedTo: null,
    assignedAt: null,
    assignedBy: null,
    accessedAt: null,
    response: null,
    respondedBy: null,
    respondedAt: null,
    completedBy: null,
    completedAt: null,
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
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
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
    if (query.courtReviewRequired !== undefined && c.courtReviewRequired !== query.courtReviewRequired) return false;
    if (query.sensitivity && query.sensitivity.$in && !query.sensitivity.$in.includes(c.sensitivity)) return false;
    if (query.status) {
      if (query.status.$in && !(query.status.$in || []).includes(c.status)) return false;
      if (typeof query.status === 'string' && c.status !== query.status) return false;
    }
    if (query.courtReviews && query.courtReviews.$elemMatch) {
      const sub = query.courtReviews.$elemMatch;
      const rounds = c.courtReviews || [];
      const allowedStatus = sub.status && sub.status.$nin ? sub.status.$nin : [];
      if (!rounds.some((r) => String(r.assignedTo || '') === String(sub.assignedTo || '') && !allowedStatus.includes(r.status))) return false;
    }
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
  // Fully reviewed package awaiting/undergoing the conditional court-side round.
  const inFlight = mockCaseDoc({
    _id: 'case-court',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: true,
    courtReviewReason: 'Evidence admissibility requires a controlled court-side review.',
    courtReviewRequestedBy: users.sa._id,
    courtReviews: [courtRound()],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    legalReviews: [legalRound()],
    legalReviewRequired: true,
    superReviews: [superRound()],
    superOfficerReviewRequired: true,
    investigationReport: reportFactory(),
    createdBy: users.sa._id,
    assignedOfficers: [{ userId: users.io._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  // A round already assigned to `court`; opening the context advances to ACCESSED.
  const assigned = mockCaseDoc({
    _id: 'case-assigned',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: true,
    courtReviewReason: 'Handover of the sealed package for court-side review.',
    courtReviewRequestedBy: users.sa._id,
    courtReviews: [courtRound({ status: COURT_REVIEW_STATUSES.ASSIGNED, assignedTo: users.court._id, assignedAt: new Date(), assignedBy: users.sa._id })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    investigationReport: reportFactory(),
    createdBy: users.sa._id,
  });
  // Completed round: access must be revoked for the court user.
  const completed = mockCaseDoc({
    _id: 'case-completed',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: true,
    courtReviewReason: 'Post-review archival copy retained for audit purposes.',
    courtReviewRequestedBy: users.sa._id,
    courtReviews: [courtRound({
      status: COURT_REVIEW_STATUSES.COMPLETED,
      assignedTo: users.court._id,
      assignedAt: new Date(),
      assignedBy: users.sa._id,
      accessedAt: new Date(),
      response: 'The sealed package was reviewed; the court-side response is recorded.',
      respondedBy: users.court._id,
      respondedAt: new Date(),
      completedBy: users.court._id,
      completedAt: new Date(),
    })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    investigationReport: reportFactory(),
    createdBy: users.sa._id,
  });
  // Assigned but out of the court user's clearance -> IDOR must still fail.
  const highClearance = mockCaseDoc({
    _id: 'case-court-hc',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
    courtReviewRequired: true,
    courtReviewReason: 'Highly classified matter surfaced for court-side review.',
    courtReviewRequestedBy: users.sa._id,
    courtReviews: [courtRound({ status: COURT_REVIEW_STATUSES.ASSIGNED, assignedTo: users.court._id, assignedAt: new Date(), assignedBy: users.sa._id })],
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    investigationReport: reportFactory(),
    createdBy: users.sa._id,
  });
  // Eligible for the first court review request.
  const needRequest = mockCaseDoc({
    _id: 'case-need',
    caseNumber: 'CASE-2026-000005',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    investigationReport: reportFactory(),
    createdBy: users.io._id,
    assignedOfficers: [{ userId: users.io._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  // Never flagged: must not appear in any court review queue.
  const noFlag = mockCaseDoc({
    _id: 'case-noflag',
    caseNumber: 'CASE-2026-000006',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: false,
    seniorReviews: [SENIOR_REVIEW_APPROVED_ROUND],
    investigationReport: reportFactory(),
    createdBy: users.sa._id,
  });
  const closed = mockCaseDoc({
    _id: 'case-closed',
    caseNumber: 'CASE-2026-000007',
    status: CASE_STATUSES.CLOSED,
    closedAt: new Date(),
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    courtReviewRequired: false,
    createdBy: users.senior._id,
  });
  allCases = [inFlight, assigned, completed, highClearance, needRequest, noFlag, closed];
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
  Document.create.mockResolvedValue({});
  Document.countDocuments.mockImplementation((query = {}) => Promise.resolve(query['aiResults.verification.overallRisk'] === 'HIGH' ? 2 : 1));
  Evidence.find.mockImplementation(() => asChain([]));
  Evidence.updateMany.mockResolvedValue({ modifiedCount: 0 });
  Evidence.create.mockResolvedValue({});
  Evidence.countDocuments.mockResolvedValue(1);
  ForensicExaminationRequest.find.mockImplementation(() =>
    asChain([
      {
        requestNumber: 'FORE-2026-0001',
        status: 'COMPLETED',
        findings: [{ description: 'The exhibit was not altered during handling.' }],
        conclusion: 'No technical anomalies identified.',
        completedAt: new Date('2026-09-01T15:00:00.000Z'),
      },
    ])
  );
  User.findById.mockImplementation((id) => Promise.resolve(allUsers().find((u) => String(u._id) === String(id)) || null));
  AuditLog.find = jest.fn(() => asChain([]));
});

let allUsersCache = null;
function allUsers() {
  if (!allUsersCache) allUsersCache = Object.values(users);
  return allUsersCache;
}

/* ────────────────────────── constants & role policy ───────────────────────── */

describe('PART 8 · COURT_USER role policy', () => {
  test('COURT_USER is a controlled read/review role: respond + view only', () => {
    const perms = ROLE_PERMISSIONS[ROLES.COURT_USER];
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_VIEW);
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_RESPOND);
    expect(perms).not.toContain(PERMISSIONS.COURT_REVIEW_REQUEST);
    expect(perms).not.toContain(PERMISSIONS.COURT_REVIEW_ASSIGN);
    // No investigation / custody modification surface.
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.EVIDENCE_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.EVIDENCE_RELEASE);
    expect(perms).not.toContain(PERMISSIONS.EVIDENCE_TRANSFER);
    // Per requirement: never a replacement for Legal/Senior/Super/Super-Admin.
    expect(perms).not.toContain(PERMISSIONS.LEGAL_REVIEW_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.SENIOR_REVIEW_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.SUPER_REVIEW_APPROVE);
  });

  test('officers with the request surface hold view/request/assign, never respond', () => {
    for (const role of [ROLES.INVESTIGATION_OFFICER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER, ROLES.LEGAL_OFFICER]) {
      const perms = ROLE_PERMISSIONS[role];
      expect(perms).toContain(PERMISSIONS.COURT_REVIEW_VIEW);
      expect(perms).toContain(PERMISSIONS.COURT_REVIEW_REQUEST);
      expect(perms).toContain(PERMISSIONS.COURT_REVIEW_ASSIGN);
      expect(perms).not.toContain(PERMISSIONS.COURT_REVIEW_RESPOND);
    }
  });

  test('COURT_USER is a distinct role, never merged with LEGAL_OFFICER', () => {
    expect(ROLES.COURT_USER).not.toBe(ROLES.LEGAL_OFFICER);
    expect(ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER]).not.toContain(PERMISSIONS.COURT_REVIEW_RESPOND);
    expect(ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER]).toContain(PERMISSIONS.LEGAL_REVIEW_APPROVE);
  });

  test('court review lifecycle is a linear status machine ending in COMPLETED', () => {
    expect(COURT_REVIEW_STATUS_TRANSITIONS[COURT_REVIEW_STATUSES.REQUESTED]).toEqual([COURT_REVIEW_STATUSES.ASSIGNED]);
    expect(COURT_REVIEW_STATUS_TRANSITIONS[COURT_REVIEW_STATUSES.ASSIGNED]).toEqual([COURT_REVIEW_STATUSES.ACCESSED]);
    expect(COURT_REVIEW_STATUS_TRANSITIONS[COURT_REVIEW_STATUSES.ACCESSED]).toEqual([COURT_REVIEW_STATUSES.RESPONSE_RECORDED]);
    expect(COURT_REVIEW_STATUS_TRANSITIONS[COURT_REVIEW_STATUSES.RESPONSE_RECORDED]).toEqual([COURT_REVIEW_STATUSES.COMPLETED]);
    expect(COURT_REVIEW_STATUS_TRANSITIONS[COURT_REVIEW_STATUSES.COMPLETED]).toEqual([]);
  });

  test('HIGHLY_CLASSIFIED alone or AI HIGH alone never auto-engages court review', () => {
    const ctx = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: mockCaseDoc({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }),
      entityDoc: { documentType: DOCUMENT_TYPES.COURT_DOCUMENT, aiResults: { verification: { overallRisk: 'HIGH' }, anomaly: { indicators: ['X'] } } },
    });
    expect(ctx.flags.requiresCourtReview).toBe(false);
    expect(ctx.flags.requiresLegalReview).toBe(false);
    expect(ctx.flags.requiresSuperReview).toBe(false);
    // The explicit, audited flag is the ONLY trigger.
    const flagged = engine.buildContext({
      entityType: WORKFLOW_ENTITY_TYPES.DOCUMENT,
      caseDoc: mockCaseDoc({ courtReviewRequired: true }),
      entityDoc: { documentType: DOCUMENT_TYPES.COURT_DOCUMENT },
    });
    expect(flagged.flags.requiresCourtReview).toBe(true);
  });
});

/* ────────────────────────────── queue ─────────────────────────────────────── */

describe('PART 8 · court review queue', () => {
  test('COURT_USER sees ONLY cases assigned to them with an active round', async () => {
    const data = await courtReviewService.getCourtReviewQueue(court(), createMockReq());
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-assigned');
    expect(ids).not.toContain('case-court'); // REQUESTED, not assigned to court
    expect(ids).not.toContain('case-completed'); // access revoked after completion
    expect(ids).not.toContain('case-court-hc'); // outside clearance
    expect(ids).not.toContain('case-noflag'); // never flagged
    expect(data.items.find((i) => i._id === 'case-assigned').canRespond).toBe(true);
  });

  test('officers (queue managers) see every flagged case with an active round in clearance', async () => {
    const data = await courtReviewService.getCourtReviewQueue(sa(), createMockReq());
    const ids = data.items.map((i) => i._id);
    expect(ids).toContain('case-court');
    expect(ids).toContain('case-assigned');
    expect(ids).not.toContain('case-completed'); // completed rounds hidden
    expect(ids).not.toContain('case-noflag'); // conditional: unrequested never appears
    expect(ids).not.toContain('case-closed'); // closed cases excluded from the active queue
  });

  test('queue item carries reason, senior/legal/super context, and round id', async () => {
    const data = await courtReviewService.getCourtReviewQueue(sa(), createMockReq());
    const item = data.items.find((i) => i._id === 'case-court');
    expect(item.courtReviewReason).toContain('admissibility');
    expect(item.seniorReviewStatus).toBe('APPROVED');
    expect(item.legalReviewStatus).toBe('APPROVED');
    expect(item.superReviewStatus).toBe('APPROVED');
    expect(item.legalReviewRequired).toBe(true);
    expect(item.superOfficerReviewRequired).toBe(true);
    expect(item.roundStatus).toBe(COURT_REVIEW_STATUSES.REQUESTED);
    expect(item.round).toBe(1);
  });
});

/* ────────────────────────────── request ───────────────────────────────────── */

describe('PART 8 · request court review (the condition)', () => {
  test('court user lacks the request permission -> 403 + unauthorized audit', async () => {
    await expect(
      courtReviewService.requestCourtReview('case-need', court(), createMockReq(court()), { reason: 'The package must be sent to the court side for review.' })
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('a meaningful reason is required (10+ chars)', async () => {
    await expect(
      courtReviewService.requestCourtReview('case-need', io(), createMockReq(io()), { reason: 'short' })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_REQUESTED).length).toBe(0);
  });

  test('cannot request on a closed case', async () => {
    await expect(
      courtReviewService.requestCourtReview('case-closed', sa(), createMockReq(sa()), { reason: 'Review of the closed matter is not permitted for court review.' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('IO on the case requests review: flag + reason + round 1 REQUESTED + audit', async () => {
    const data = await courtReviewService.requestCourtReview('case-need', io(), createMockReq(io()), { reason: 'Witness evidence admissibility requires a controlled court-side review.' });
    expect(data.courtReviewRequired).toBe(true);
    expect(data.courtReviewReason).toContain('Witness evidence admissibility');
    expect(data.courtReviewRequestedBy).toBe(users.io._id);
    expect(data.latestRound.status).toBe(COURT_REVIEW_STATUSES.REQUESTED);
    expect(data.latestRound.round).toBe(1);
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_REQUESTED).length).toBe(1);
    const doc = allCases.find((c) => c._id === 'case-need');
    expect(doc.courtReviews[0].requester).toBe(users.io._id);
  });

  test('a second active round cannot be requested while one is open', async () => {
    await expect(
      courtReviewService.requestCourtReview('case-court', sa(), createMockReq(sa()), { reason: 'A follow-up court-side review is now required for the revised package.' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('round 2 opens only after the previous round completed', async () => {
    const already = allCases.find((c) => c._id === 'case-completed');
    already.status = CASE_STATUSES.APPROVED;
    const result = await courtReviewService.requestCourtReview('case-completed', sa(), createMockReq(sa()), { reason: 'A renewed court-side review of the resubmitted package is required.' });
    expect(result.latestRound.round).toBe(2);
    expect(result.latestRound.status).toBe(COURT_REVIEW_STATUSES.REQUESTED);
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_REQUESTED).length).toBe(1);
  });
});

/* ────────────────────────────── assign ────────────────────────────────────── */

describe('PART 8 · assign court review (the control gate)', () => {
  test('only a COURT_USER may be the assigned reviewer', async () => {
    await expect(
      courtReviewService.assignCourtReview('case-court', sa(), createMockReq(sa()), { assignedTo: users.io._id })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_ASSIGNED).length).toBe(0);
  });

  test('assigning an unknown user -> 404', async () => {
    User.findById.mockResolvedValueOnce(null);
    await expect(
      courtReviewService.assignCourtReview('case-court', sa(), createMockReq(sa()), { assignedTo: 'u-missing' })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  test('only a REQUESTED round can be assigned', async () => {
    await expect(
      courtReviewService.assignCourtReview('case-assigned', sa(), createMockReq(sa()), { assignedTo: users.court2._id })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('assigning the court user flips round to ASSIGNED and audits', async () => {
    const data = await courtReviewService.assignCourtReview('case-court', sa(), createMockReq(sa()), { assignedTo: users.court._id });
    expect(data.latestRound.status).toBe(COURT_REVIEW_STATUSES.ASSIGNED);
    expect(String(data.latestRound.assignedTo)).toBe(users.court._id);
    expect(data.latestRound.assignedBy).toBe(users.sa._id);
    expect(data.canRespond).toBe(false); // sa holds no respond permission contextually
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_ASSIGNED).length).toBe(1);
    const doc = allCases.find((c) => c._id === 'case-court');
    expect(doc.courtReviews[0].assignedTo).toBe(users.court._id);
  });

  test('an unassigned round cannot be responded to', async () => {
    await expect(
      courtReviewService.respondCourtReview('case-court', court(), createMockReq(court()), { response: 'The court-side review of the sealed package is complete.' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

/* ────────────────────────────── context / access ──────────────────────────── */

describe('PART 8 · court review context (controlled, scoped, audited access)', () => {
  test('opening the context by the assigned court user advances ASSIGNED -> ACCESSED', async () => {
    const ctx = await courtReviewService.getCourtReviewContext('case-assigned', court(), createMockReq(court()));
    expect(ctx.latestRound.status).toBe(COURT_REVIEW_STATUSES.ACCESSED);
    expect(ctx.latestRound.accessedAt).toBeTruthy();
    expect(ctx.canView).toBe(true);
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_ACCESSED).length).toBe(1);
    const doc = allCases.find((c) => c._id === 'case-assigned');
    expect(doc.courtReviews[0].status).toBe(COURT_REVIEW_STATUSES.ACCESSED);
  });

  test('context surfaces the sealed package: senior/legal/super results, forensic findings, AI advisory', async () => {
    const ctx = await courtReviewService.getCourtReviewContext('case-court', sa(), createMockReq(sa()));
    expect(ctx.courtReviewRequired).toBe(true);
    expect(ctx.courtReviewReason).toContain('admissibility');
    expect(ctx.seniorReview.status).toBe('APPROVED');
    expect(ctx.legalReview.status).toBe('APPROVED');
    expect(ctx.superReview.status).toBe('APPROVED');
    expect(ctx.investigationReport.summary).toContain('Investigation completed');
    expect(ctx.packageSummary.documentCount).toBe(1);
    expect(ctx.packageSummary.evidenceCount).toBe(1);
    expect(ctx.packageSummary.forensic.totalRequests).toBe(1);
    expect(ctx.packageSummary.forensic.completedRequests).toBe(1);
    expect(ctx.packageSummary.aiAdvisory.highRiskDocuments).toBe(2);
    expect(ctx.canView).toBe(true);
    expect(ctx.canRequest).toBe(false); // sa holds the permission but canModifyCase is gated
  });

  test('IDOR: an unassigned court user cannot open an assigned round -> 403 + audit', async () => {
    await expect(
      courtReviewService.getCourtReviewContext('case-assigned', court2(), createMockReq(court2()))
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('IDOR: clearance still applies even to the assigned reviewer', async () => {
    await expect(
      courtReviewService.getCourtReviewContext('case-court-hc', court(), createMockReq(court()))
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });

  test('a completed round has revoked the court user access', async () => {
    await expect(
      courtReviewService.getCourtReviewContext('case-completed', court(), createMockReq(court()))
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_UNAUTHORIZED_ATTEMPT).length).toBe(1);
  });
});

/* ────────────────────────────── respond ───────────────────────────────────── */

describe('PART 8 · record court-side response', () => {
  test('only the assigned court reviewer may respond', async () => {
    await expect(
      courtReviewService.respondCourtReview('case-assigned', court2(), createMockReq(court2()), { response: 'This review belongs to the other court reviewer.' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('a meaningful response is required', async () => {
    await expect(
      courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'brief' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('respond advances ACCESSED -> RESPONSE_RECORDED and audits', async () => {
    await courtReviewService.getCourtReviewContext('case-assigned', court(), createMockReq(court()));
    const data = await courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'The court-side review confirms the evidence package is consistent with the handed-over records.' });
    expect(data.latestRound.status).toBe(COURT_REVIEW_STATUSES.RESPONSE_RECORDED);
    expect(data.latestRound.response).toContain('consistent');
    expect(String(data.latestRound.respondedBy)).toBe(users.court._id);
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_RESPONSE_RECORDED).length).toBe(1);
  });

  test('completing does NOT close or archive the case and records no verdict', async () => {
    await courtReviewService.getCourtReviewContext('case-assigned', court(), createMockReq(court()));
    await courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'The court-side review is complete and recorded for the file.' });
    const data = await courtReviewService.completeCourtReview('case-assigned', court(), createMockReq(court()));
    expect(data.latestRound.status).toBe(COURT_REVIEW_STATUSES.COMPLETED);
    expect(data.latestRound.completedAt).toBeTruthy();
    expect(data.canView).toBe(false); // access revoked by completion
    const doc = allCases.find((c) => c._id === 'case-assigned');
    expect(doc.status).toBe(CASE_STATUSES.APPROVED); // untouched, no closure/archival
    expect(doc.courtReviewRequired).toBe(true); // the flag remains for audit continuity
    expect(callsWithEvent(AUDIT_EVENTS.COURT_REVIEW_COMPLETED).length).toBe(1);
  });

  test('respond/complete require the round to be in the exact prior state', async () => {
    await expect(
      courtReviewService.completeCourtReview('case-assigned', court(), createMockReq(court()))
    ).rejects.toMatchObject({ statusCode: 400 }); // ASSIGNED, not a finalized response
    await courtReviewService.getCourtReviewContext('case-assigned', court(), createMockReq(court()));
    await courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'The response is recorded for the court-side file.' });
    await expect(
      courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'A second response is not permitted after the response was recorded.' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

/* ────────────────────────────── no fake integration ───────────────────────── */

describe('PART 8 · court side is read-only with no fake court integration', () => {
  test('context building never writes to Document/Evidence or custody', async () => {
    await courtReviewService.getCourtReviewContext('case-court', sa(), createMockReq(sa()));
    expect(Document.create).not.toHaveBeenCalled();
    expect(Document.updateMany).not.toHaveBeenCalled();
    expect(Evidence.create).not.toHaveBeenCalled();
    expect(Evidence.updateMany).not.toHaveBeenCalled();
  });

  test('recording + completing a court response writes no evidence/document data', async () => {
    await courtReviewService.getCourtReviewContext('case-assigned', court(), createMockReq(court()));
    await courtReviewService.respondCourtReview('case-assigned', court(), createMockReq(court()), { response: 'The court-side review of the handed-over package is recorded.' });
    await courtReviewService.completeCourtReview('case-assigned', court(), createMockReq(court()));
    expect(Document.create).not.toHaveBeenCalled();
    expect(Document.updateMany).not.toHaveBeenCalled();
    expect(Evidence.create).not.toHaveBeenCalled();
    expect(Evidence.updateMany).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────── integration ───────────────────────────────── */

describe('PART 8 · senior/legal/super integration & case-level access', () => {
  test('case.service getCaseById still enforces scoped court access', async () => {
    // Unassigned case is 403 even though it is court-ready.
    await expect(
      caseService.getCaseById('case-court', court(), createMockReq(court()))
    ).rejects.toMatchObject({ statusCode: 403 });
    // Assigned case is visible; after completion it is 403 again.
    const visible = await caseService.getCaseById('case-assigned', court(), createMockReq(court()));
    expect(visible).toHaveProperty('status', CASE_STATUSES.APPROVED);
  });

  test('SUPER_ADMIN may drive the whole lifecycle for any assigned role (separation preserved)', async () => {
    const data = await courtReviewService.assignCourtReview('case-court', sa(), createMockReq(sa()), { assignedTo: users.court._id });
    expect(data.latestRound.status).toBe(COURT_REVIEW_STATUSES.ASSIGNED);
    // SUPER_ADMIN overrides assignment for respond/complete (matches super review).
    await courtReviewService.getCourtReviewContext('case-court', sa(), createMockReq(sa()));
    const responded = await courtReviewService.respondCourtReview('case-court', sa(), createMockReq(sa()), { response: 'The court-side review of the sealed package is recorded.' });
    expect(responded.latestRound.status).toBe(COURT_REVIEW_STATUSES.RESPONSE_RECORDED);
    const completed = await courtReviewService.completeCourtReview('case-court', sa(), createMockReq(sa()));
    expect(completed.latestRound.status).toBe(COURT_REVIEW_STATUSES.COMPLETED);
    const doc = allCases.find((c) => c._id === 'case-court');
    expect(doc.status).toBe(CASE_STATUSES.APPROVED);
  });
});