const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CASE_STATUSES,
  CASE_PRIORITIES,
  SENSITIVITY_LEVELS,
  AUDIT_EVENTS,
  CASE_TYPES,
  SENIOR_REVIEW_STATUSES,
  LEGAL_REVIEW_STATUSES,
  SUPER_REVIEW_STATUSES,
  COURT_REVIEW_STATUSES,
  FORENSIC_REQUEST_STATUSES,
} = require('../src/utils/constants');

jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/CaseCounter', () => ({
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  find: jest.fn(),
}));
jest.mock('../src/models/AuditLog', () => ({
  find: jest.fn(),
}));
jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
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
  findOne: jest.fn().mockResolvedValue(null),
  find: jest.fn().mockResolvedValue([]),
  findById: jest.fn(),
  countDocuments: jest.fn(),
}));
jest.mock('../src/config/db', () => ({
  isDBConnected: jest.fn().mockReturnValue(false),
}));

const Case = require('../src/models/Case');
const CaseCounter = require('../src/models/CaseCounter');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');
const ForensicExaminationRequest = require('../src/models/ForensicExaminationRequest');
const { isDBConnected } = require('../src/config/db');
const auditService = require('../src/services/audit.service');
const caseService = require('../src/services/case.service');

function asChain(value) {
  if (!value || typeof value !== 'object') return value;
  ['select', 'lean', 'populate', 'sort', 'skip', 'limit', 'catch'].forEach((m) => {
    Object.defineProperty(value, m, { value: jest.fn(() => value), writable: true, configurable: true });
  });
  return value;
}

let allCases = [];
let seq = 0;
let activity = [];

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, isActive: true, department: 'HQ' },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, isActive: true, department: 'CID' },
  super: { _id: 'u-super', name: 'Super Officer', email: 'super@capstone.com', role: ROLES.SUPER_OFFICER, isActive: true, department: 'HQ' },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
  audit: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
};

function mockCaseDoc(overrides = {}) {
  const doc = {
    _id: overrides._id || `case-${++seq}`,
    caseNumber: `CASE-2026-${String(seq).padStart(6, '0')}`,
    title: 'Closure Test Case',
    description: 'A test case for the closure gate',
    type: CASE_TYPES.CRIMINAL_INVESTIGATION,
    category: null,
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    priority: CASE_PRIORITIES.MEDIUM,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    location: null,
    incidentDate: null,
    reportedDate: new Date(),
    createdBy: users.officer._id,
    assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }],
    investigators: [users.officer._id],
    assignedTeam: [],
    seniorOfficer: null,
    superOfficer: null,
    relatedPersons: [],
    relatedDocuments: [],
    relatedEvidence: [],
    relatedSafetyReports: [],
    tags: [],
    notes: [],
    investigationReport: null,
    seniorReviews: [],
    legalReviewRequired: false,
    legalReviewReason: null,
    legalReviewRequestedBy: null,
    legalReviews: [],
    superOfficerReviewRequired: false,
    superOfficerReviewReason: null,
    superOfficerReviewRequestedBy: null,
    superReviews: [],
    courtReviewRequired: false,
    courtReviewReason: null,
    courtReviewRequestedBy: null,
    courtReviews: [],
    timeline: [],
    workflowHistory: [],
    closedAt: null,
    closedBy: null,
    closureReason: null,
    archivedAt: null,
    archivedBy: null,
    archiveReason: null,
    closingSummary: null,
    legalHold: false,
    legalHoldReason: null,
    legalHoldPlacedBy: null,
    legalHoldPlacedAt: null,
    retentionPolicy: null,
    retentionUntil: null,
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn().mockResolvedValue(true),
  };
  return { ...doc, ...overrides };
}

const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const superOfficer = () => ({ id: users.super._id, role: ROLES.SUPER_OFFICER, email: users.super.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const otherOfficer = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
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

const approvedReport = {
  summary: 'Investigation complete. Forensic artefacts were examined, witnesses were interviewed and the timeline was reconstructed.',
  submittedBy: users.officer._id,
  submittedAt: new Date(),
};

// A case that satisfies every closure requirement except possibly the ones a
// given test overrides.
function closureSeed(overrides = {}) {
  const doc = mockCaseDoc({
    _id: 'case-ready',
    status: CASE_STATUSES.OPEN,
    investigationReport: approvedReport,
    seniorReviews: [{ round: 1, status: SENIOR_REVIEW_STATUSES.APPROVED, submittedBy: users.senior._id, submittedAt: new Date() }],
    ...overrides,
  });
  return doc;
}

function seedCases() {
  const ready = closureSeed();
  const noSenior = closureSeed({ _id: 'case-nosenior', seniorReviews: [] });
  const pendingSenior = closureSeed({ _id: 'case-pending', seniorReviews: [{ round: 1, status: SENIOR_REVIEW_STATUSES.PENDING, submittedBy: users.senior._id, submittedAt: new Date() }] });
  const legalPending = closureSeed({
    _id: 'case-legal',
    legalReviewRequired: true,
    legalReviews: [{ round: 1, status: LEGAL_REVIEW_STATUSES.PENDING, requestedBy: users.officer._id, requestedAt: new Date() }],
  });
  const superPending = closureSeed({
    _id: 'case-super',
    superOfficerReviewRequired: true,
    superReviews: [{ round: 1, status: SUPER_REVIEW_STATUSES.SENT_BACK, requestedBy: users.senior._id, requestedAt: new Date() }],
  });
  const courtAssigned = closureSeed({
    _id: 'case-court',
    courtReviewRequired: true,
    courtReviews: [{ round: 1, status: COURT_REVIEW_STATUSES.ASSIGNED, requestedBy: users.senior._id, requestedAt: new Date(), assignedTo: users.court._id }],
  });
  const draft = closureSeed({ _id: 'case-draft', status: CASE_STATUSES.DRAFT });
  const closed = closureSeed({ _id: 'case-closed', status: CASE_STATUSES.CLOSED, closedAt: new Date(), closedBy: users.senior._id, closureReason: 'Investigation complete and senior approved.' });
  const archived = closureSeed({
    _id: 'case-archived',
    status: CASE_STATUSES.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: users.sa._id,
    archiveReason: 'Retention complete',
  });
  const sodCreator = closureSeed({
    _id: 'case-sod-creator',
    createdBy: users.senior._id,
    investigationReport: { ...approvedReport },
  });
  const sodSubmitter = closureSeed({
    _id: 'case-sod-submitter',
    investigationReport: { ...approvedReport, submittedBy: users.senior._id },
  });
  const held = closureSeed({
    _id: 'case-held',
    legalHold: true,
    legalHoldReason: 'Pending court order',
    legalHoldPlacedBy: users.sa._id,
    legalHoldPlacedAt: new Date(),
  });
  const offLimits = closureSeed({
    _id: 'case-offlimits',
    createdBy: users.other._id,
    assignedOfficers: [{ userId: users.other._id, role: ROLES.INVESTIGATION_OFFICER }],
    investigators: [users.other._id],
  });
  allCases = [ready, noSenior, pendingSenior, legalPending, superPending, courtAssigned, draft, closed, archived, sodCreator, sodSubmitter, held, offLimits];
  return allCases;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  seq = 0;
  activity = [];
  seedCases();

  Case.findById = jest.fn((id) => asChain(allCases.find((c) => c._id === id) || null));
  Case.find = jest.fn((query = {}) => asChain(allCases.filter((c) => !(c.deleted && c.deleted.isDeleted))));
  Case.findOne = jest.fn(() => ({ select: jest.fn(() => Promise.resolve(null)) }));
  Case.countDocuments = jest.fn((query = {}) => Promise.resolve(allCases.filter((c) => !(c.deleted && c.deleted.isDeleted)).length));
  Case.create = jest.fn((data) => {
    const doc = mockCaseDoc({ ...data, _id: `case-new-${++seq}` });
    allCases.push(doc);
    return Promise.resolve(doc);
  });
  CaseCounter.findOneAndUpdate = jest.fn(() => ({ seq: 7 }));
  User.findById = jest.fn((id) => asChain(Object.values(users).find((u) => String(u._id) === String(id)) || null));
  User.find = jest.fn((query = {}) => asChain(Object.values(users)));
  AuditLog.find = jest.fn(() => asChain(activity));
  Document.find = jest.fn(() => asChain([]));
  Evidence.find = jest.fn(() => asChain([]));
  ForensicExaminationRequest.findOne.mockResolvedValue(null);
});

const closePayload = { closureReason: 'Investigation complete and senior approved.' };
const readyReq = () => createMockReq(senior());

// ---------------------------------------------------------------------------
describe('Case Closure — premature closure is blocked with structured errors', () => {
  test.each([
    ['no investigation report', 'case-ready', { investigationReport: null }],
    ['unsubmitted investigation report', 'case-ready', { investigationReport: { summary: 'Draft notes only.', submittedBy: null, submittedAt: null } }],
    ['empty report summary', 'case-ready', { investigationReport: { summary: '   ', submittedBy: users.officer._id, submittedAt: new Date() } }],
    ['missing senior review', 'case-nosenior', {}],
    ['senior review pending', 'case-pending', {}],
    ['senior review sent back', 'case-ready', { seniorReviews: [{ round: 1, status: SENIOR_REVIEW_STATUSES.SENT_BACK, submittedBy: users.senior._id, submittedAt: new Date() }] }],
    ['senior review rejected', 'case-ready', { seniorReviews: [{ round: 1, status: SENIOR_REVIEW_STATUSES.REJECTED, submittedBy: users.senior._id, submittedAt: new Date() }] }],
  ])('blocks closure when %s', async (_label, id, overrides) => {
    const doc = allCases.find((c) => c._id === id);
    Object.assign(doc, overrides);
    const req = readyReq();
    const err = await caseService.closeCase(id, req.user, req, closePayload).catch((e) => e);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(Array.isArray(err.blockers)).toBe(true);
    expect(err.blockers.length).toBeGreaterThan(0);
    expect(doc.status).toBe(CASE_STATUSES.OPEN);
    expect(doc.closedAt).toBeNull();
  });

  test('blocks closure while a conditional legal review is pending', async () => {
    const req = readyReq();
    const err = await caseService.closeCase('case-legal', req.user, req, closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('LEGAL_REVIEW');
  });

  test('blocks closure when legal review was rejected', async () => {
    const doc = allCases.find((c) => c._id === 'case-ready');
    doc.legalReviewRequired = true;
    doc.legalReviews = [{ round: 1, status: LEGAL_REVIEW_STATUSES.REJECTED, requestedBy: users.officer._id, requestedAt: new Date() }];
    const err = await caseService.closeCase('case-ready', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('LEGAL_REVIEW');
  });

  test('blocks closure while a conditional super-officer review is outstanding', async () => {
    const err = await caseService.closeCase('case-super', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('SUPER_REVIEW');
  });

  test('blocks closure while a conditional court-side review is not complete', async () => {
    const err = await caseService.closeCase('case-court', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('COURT_REVIEW');
  });

  test('blocks closure while a forensic examination request is outstanding', async () => {
    isDBConnected.mockReturnValue(true);
    ForensicExaminationRequest.findOne.mockResolvedValueOnce({ _id: 'fx-1', caseId: 'case-ready', status: FORENSIC_REQUEST_STATUSES.IN_EXAMINATION });
    const err = await caseService.closeCase('case-ready', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('FORENSIC');
    expect(ForensicExaminationRequest.findOne).toHaveBeenCalledWith({
      caseId: 'case-ready',
      status: { $ne: FORENSIC_REQUEST_STATUSES.COMPLETED },
    });
    isDBConnected.mockReturnValue(false);
  });

  test('allows closure once the outstanding forensic request is COMPLETED', async () => {
    isDBConnected.mockReturnValue(true);
    ForensicExaminationRequest.findOne
      .mockResolvedValueOnce({ _id: 'fx-1', caseId: 'case-ready', status: FORENSIC_REQUEST_STATUSES.IN_EXAMINATION })
      .mockResolvedValueOnce(null);
    const blockingErr = await caseService.closeCase('case-ready', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(blockingErr.code).toBe('CASE_CLOSURE_BLOCKED');
    ForensicExaminationRequest.findOne.mockResolvedValue(null);
    const result = await caseService.closeCase('case-ready', readyReq().user, readyReq(), closePayload);
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
    isDBConnected.mockReturnValue(false);
  });

  test('blocks closure when the final decision is missing a reason', async () => {
    const err = await caseService.closeCase('case-ready', readyReq().user, readyReq(), {}).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('CLOSURE_REASON');
  });

  test('blocks closure from DRAFT with a blocked status reason', async () => {
    const err = await caseService.closeCase('case-draft', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('CASE_STATUS');
  });

  test('audits every blocked closure attempt', async () => {
    const req = readyReq();
    await caseService.closeCase('case-nosenior', req.user, req, closePayload).catch(() => {});
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.CASE_CLOSURE_BLOCKED,
      users.senior._id,
      'Case',
      'case-nosenior',
      expect.objectContaining({ status: CASE_STATUSES.OPEN, reason: 'requirements_not_met' }),
      req,
      expect.objectContaining({ result: 'FAILURE' })
    );
  });

  test('blocks closure on a case where the provided case ID is missing (404)', async () => {
    const err = await caseService.closeCase('case-missing', readyReq().user, readyReq(), closePayload).catch((e) => e);
    expect(err.statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe('Case Closure — separation of duties and authority', () => {
  test('the investigation submitter cannot close their own case', async () => {
    const req = createMockReq(senior());
    const err = await caseService.closeCase('case-sod-submitter', req.user, req, closePayload).catch((e) => e);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('SOD');
  });

  test('the case creator cannot close their own case', async () => {
    const req = createMockReq(senior());
    const err = await caseService.closeCase('case-sod-creator', req.user, req, closePayload).catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('SOD');
  });

  test('SUPER_ADMIN is exempt from the separation-of-duties check', async () => {
    const req = createMockReq(admin());
    const result = await caseService.closeCase('case-sod-creator', req.user, req, closePayload);
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
  });

  test('closing requires the cases.close permission', async () => {
    const req = createMockReq(officer());
    const err = await caseService.closeCase('case-ready', req.user, req, closePayload).catch((e) => e);
    expect(err.statusCode).toBe(403);
  });
});

// ---------------------------------------------------------------------------
describe('Case Closure — successful closure records the final decision', () => {
  test('closes a fully-validated case and records the authorized decision', async () => {
    const req = readyReq();
    const doc = allCases.find((c) => c._id === 'case-ready');
    const result = await caseService.closeCase('case-ready', req.user, req, { ...closePayload, closingSummary: 'Closed after full approval chain.' });
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
    expect(doc.closedAt).toBeTruthy();
    expect(doc.closedBy).toBe(users.senior._id);
    expect(doc.closureReason).toBe(closePayload.closureReason);
    expect(doc.closingSummary).toBe('Closed after full approval chain.');
    expect(doc.archivedAt).toBeNull();
    expect(doc.timeline.some((t) => t.type === 'CASE_CLOSED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.CASE_CLOSED,
      users.senior._id,
      'Case',
      'case-ready',
      expect.objectContaining({ closedBy: users.senior._id, reason: closePayload.closureReason }),
      req
    );
  });

  test('SUPER_OFFICER can perform the final authorized decision', async () => {
    const req = createMockReq(superOfficer());
    const result = await caseService.closeCase('case-ready', req.user, req, closePayload);
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
  });

  test('closure is allowed for a case under legal hold', async () => {
    const req = createMockReq(admin());
    const result = await caseService.closeCase('case-held', req.user, req, closePayload);
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
  });

  test('getCaseById exposes closure readiness, closedBy and closureReason', async () => {
    const req = readyReq();
    await caseService.closeCase('case-ready', req.user, req, closePayload);
    const data = await caseService.getCaseById('case-ready', req.user, req, { auditView: false });
    expect(data.closedBy).toBe(users.senior._id);
    expect(data.closureReason).toBe(closePayload.closureReason);
    expect(data.closureReadiness.blocked).toBe(false);
    expect(data.access.canReopen).toBe(true);
    const adminData = await caseService.getCaseById('case-ready', admin(), createMockReq(admin()), { auditView: false });
    expect(adminData.access.canArchive).toBe(true);
  });

  test('blocked case exposes the exact unmet requirements in closureReadiness', async () => {
    const req = readyReq();
    const data = await caseService.getCaseById('case-court', req.user, req, { auditView: false });
    expect(data.closureReadiness.blocked).toBe(true);
    expect(data.closureReadiness.blockers.map((b) => b.key)).toContain('COURT_REVIEW');
    expect(data.access.canClose).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('Case Archival — CLOSED first, reasoned, non-destructive', () => {
  test('archives only from CLOSED and records the reason + archiver', async () => {
    const req = createMockReq(admin());
    const doc = allCases.find((c) => c._id === 'case-closed');
    const result = await caseService.archiveCase('case-closed', req.user, req, 'Retention complete');
    expect(result.status).toBe(CASE_STATUSES.ARCHIVED);
    expect(doc.archivedAt).toBeTruthy();
    expect(doc.archivedBy).toBe(users.sa._id);
    expect(doc.archiveReason).toBe('Retention complete');
    expect(doc.timeline.some((t) => t.type === 'CASE_ARCHIVED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_ARCHIVED, users.sa._id, 'Case', 'case-closed', expect.anything(), req);
  });

  test('rejects archival from a non-CLOSED status with CASE_ARCHIVE_BLOCKED', async () => {
    const req = createMockReq(admin());
    const err = await caseService.archiveCase('case-ready', req.user, req, 'Retention complete').catch((e) => e);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('CASE_ARCHIVE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('CASE_STATUS');
  });

  test('rejects archival without a reason', async () => {
    const req = createMockReq(admin());
    const err = await caseService.archiveCase('case-closed', req.user, req, '').catch((e) => e);
    expect(err.code).toBe('CASE_ARCHIVE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('ARCHIVE_REASON');
  });

  test('rejects archiving an already-archived case', async () => {
    const req = createMockReq(admin());
    const err = await caseService.archiveCase('case-archived', req.user, req, 'Again').catch((e) => e);
    expect(err.code).toBe('CASE_ARCHIVE_BLOCKED');
  });

  test('archival is allowed for a legally-held CLOSED case (non-destructive)', async () => {
    const doc = allCases.find((c) => c._id === 'case-held');
    doc.status = CASE_STATUSES.CLOSED;
    const req = createMockReq(admin());
    const result = await caseService.archiveCase('case-held', req.user, req, 'Retention complete');
    expect(result.status).toBe(CASE_STATUSES.ARCHIVED);
    expect(doc.legalHold).toBe(true);
  });

  test('archival requires the cases.archive permission', async () => {
    const req = createMockReq(senior());
    const err = await caseService.archiveCase('case-closed', req.user, req, 'Retention complete').catch((e) => e);
    expect(err.statusCode).toBe(403);
  });

  test('audits blocked archival attempts', async () => {
    const req = createMockReq(admin());
    await caseService.archiveCase('case-ready', req.user, req, 'Retention complete').catch(() => {});
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED,
      users.sa._id,
      'Case',
      'case-ready',
      expect.objectContaining({ reason: 'not_closed' }),
      req,
      expect.objectContaining({ result: 'FAILURE' })
    );
  });
});

// ---------------------------------------------------------------------------
describe('Case Reopen — reasoned, authorized, fixes archivedAt bug', () => {
  test('reopens a CLOSED case with a recorded reason and clears closedAt', async () => {
    const req = readyReq();
    const doc = allCases.find((c) => c._id === 'case-closed');
    const result = await caseService.reopenCase('case-closed', req.user, req, 'New witness statement received');
    expect(result.status).toBe(CASE_STATUSES.OPEN);
    expect(doc.closedAt).toBeNull();
    expect(doc.timeline.some((t) => t.type === 'CASE_REOPENED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_REOPENED, users.senior._id, 'Case', 'case-closed', expect.anything(), req);
  });

  test('reopening an ARCHIVED case clears archivedAt (regression for the dead-code bug)', async () => {
    const req = readyReq();
    const doc = allCases.find((c) => c._id === 'case-archived');
    doc.archivedAt = new Date();
    const result = await caseService.reopenCase('case-archived', req.user, req, 'Legal order vacated');
    expect(result.status).toBe(CASE_STATUSES.OPEN);
    expect(doc.archivedAt).toBeNull();
    expect(doc.closedAt).toBeNull();
  });

  test('requires a reopen reason', async () => {
    const req = readyReq();
    const err = await caseService.reopenCase('case-closed', req.user, req, '').catch((e) => e);
    expect(err.statusCode).toBe(400);
    expect(String(err.message)).toContain('reopen reason');
  });

  test('requires senior / command authority to reverse a final decision', async () => {
    const req = createMockReq(officer());
    const err = await caseService.reopenCase('case-closed', req.user, req, 'Reopen by investigator').catch((e) => e);
    expect(err.statusCode).toBe(403);
  });

  test('creator cannot reopen their own case unless SUPER_ADMIN', async () => {
    const doc = allCases.find((c) => c._id === 'case-sod-creator');
    doc.status = CASE_STATUSES.CLOSED;
    doc.closedAt = new Date();
    const seniorReq = createMockReq(senior());
    const err = await caseService.reopenCase('case-sod-creator', seniorReq.user, seniorReq, 'Fresh lead').catch((e) => e);
    expect(err.statusCode).toBe(403);
    const adminReq = createMockReq(admin());
    const ok = await caseService.reopenCase('case-sod-creator', adminReq.user, adminReq, 'Fresh lead');
    expect(ok.status).toBe(CASE_STATUSES.OPEN);
  });

  test('cannot reopen a case in a non-reopenable status', async () => {
    const req = readyReq();
    const err = await caseService.reopenCase('case-ready', req.user, req, 'Reopen open case').catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  test('getCaseById surfaces canReopen only for authorized roles on reopenable cases', async () => {
    const seniorReq = readyReq();
    const data = await caseService.getCaseById('case-closed', seniorReq.user, seniorReq, { auditView: false });
    expect(data.access.canReopen).toBe(true);
    const ioReq = createMockReq(officer());
    const ioData = await caseService.getCaseById('case-closed', ioReq.user, ioReq, { auditView: false });
    expect(ioData.access.canReopen).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('Case Closure — direct API manipulation cannot bypass the gate', () => {
  test('generic status update to CLOSED applies the same closure gate', async () => {
    const req = readyReq();
    const err = await caseService
      .updateCase('case-nosenior', { status: CASE_STATUSES.CLOSED, closureReason: closePayload.closureReason }, req.user, req)
      .catch((e) => e);
    expect(err.code).toBe('CASE_CLOSURE_BLOCKED');
    expect(err.blockers.map((b) => b.key)).toContain('SENIOR_REVIEW');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_CLOSURE_BLOCKED, users.senior._id, 'Case', 'case-nosenior', expect.anything(), req, expect.anything());
  });

  test('generic status update to CLOSED requires a closure reason', async () => {
    const req = readyReq();
    const err = await caseService
      .updateCase('case-ready', { status: CASE_STATUSES.CLOSED }, req.user, req)
      .catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  test('generic status update to ARCHIVED requires the case to be CLOSED', async () => {
    const req = createMockReq(admin());
    const err = await caseService
      .updateCase('case-ready', { status: CASE_STATUSES.ARCHIVED, archiveReason: 'Retention' }, req.user, req)
      .catch((e) => e);
    expect(err.code).toBe('CASE_ARCHIVE_BLOCKED');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_ARCHIVE_BLOCKED, users.sa._id, 'Case', 'case-ready', expect.anything(), req, expect.anything());
  });

  test('generic status update to ARCHIVED requires a reason', async () => {
    const doc = allCases.find((c) => c._id === 'case-closed');
    doc.status = CASE_STATUSES.CLOSED;
    const req = createMockReq(admin());
    const err = await caseService
      .updateCase('case-closed', { status: CASE_STATUSES.ARCHIVED }, req.user, req)
      .catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  test('generic status update to CLOSED records closedBy when the gate passes', async () => {
    const req = readyReq();
    const doc = allCases.find((c) => c._id === 'case-ready');
    const result = await caseService
      .updateCase('case-ready', { status: CASE_STATUSES.CLOSED, closureReason: closePayload.closureReason }, req.user, req);
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
    expect(doc.closedBy).toBe(users.senior._id);
    expect(doc.closureReason).toBe(closePayload.closureReason);
  });
});

// ---------------------------------------------------------------------------
describe('Case Closure — legal hold preserves data', () => {
  test('legal hold blocks destructive deletion but not closure/archival', async () => {
    const req = createMockReq(admin());
    const doc = allCases.find((c) => c._id === 'case-held');
    const delErr = await caseService.softDelete('case-held', req.user, req, 'Duplicate').catch((e) => e);
    expect(delErr.statusCode).toBe(403);
    const closeRes = await caseService.closeCase('case-held', req.user, req, closePayload);
    expect(closeRes.status).toBe(CASE_STATUSES.CLOSED);
    const archiveRes = await caseService.archiveCase('case-held', req.user, req, 'Retention complete');
    expect(archiveRes.status).toBe(CASE_STATUSES.ARCHIVED);
    expect(doc.deleted.isDeleted).toBe(false);
    expect(doc.legalHold).toBe(true);
  });
});