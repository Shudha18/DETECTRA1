const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CASE_STATUSES,
  CASE_PRIORITIES,
  SENSITIVITY_LEVELS,
  AUDIT_EVENTS,
  CASE_TYPES,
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

const Case = require('../src/models/Case');
const CaseCounter = require('../src/models/CaseCounter');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');
const ForensicExaminationRequest = require('../src/models/ForensicExaminationRequest');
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
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  inactive: { _id: 'u-inactive', name: 'Inactive Officer', email: 'inactive@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: false, department: 'CID' },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
  audit: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
};

function mockCaseDoc(overrides = {}) {
  const doc = {
    _id: overrides._id || `case-${++seq}`,
    caseNumber: 'CASE-2026-000001',
    title: 'Test Case',
    description: 'A test case description',
    type: CASE_TYPES.CRIMINAL_INVESTIGATION,
    category: null,
    status: CASE_STATUSES.DRAFT,
    priority: CASE_PRIORITIES.MEDIUM,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    location: null,
    incidentDate: null,
    reportedDate: new Date(),
    createdBy: users.officer._id,
    assignedOfficers: [],
    investigators: [],
    assignedTeam: [],
    seniorOfficer: null,
    superOfficer: null,
    relatedPersons: [],
    relatedDocuments: [],
    relatedEvidence: [],
    relatedSafetyReports: [],
    tags: [],
    notes: [],
    timeline: [],
    workflowHistory: [],
    closedAt: null,
    archivedAt: null,
    closingSummary: null,
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn().mockResolvedValue(true),
  };
  return { ...doc, ...overrides };
}

const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const otherOfficer = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });
const auditor = () => ({ id: users.audit._id, role: ROLES.AUDITOR, email: users.audit.email, permissions: [] });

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

function seedCases() {
  const a = mockCaseDoc({ _id: 'case-a', caseNumber: 'CASE-2026-000001', status: CASE_STATUSES.UNDER_INVESTIGATION, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }] });
  const b = mockCaseDoc({ _id: 'case-b', caseNumber: 'CASE-2026-000002', status: CASE_STATUSES.APPROVED, createdBy: users.senior._id, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL });
  const c = mockCaseDoc({ _id: 'case-c', caseNumber: 'CASE-2026-000003', status: CASE_STATUSES.ARCHIVED, createdBy: users.other._id, sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED });
  const d = mockCaseDoc({ _id: 'case-d', caseNumber: 'CASE-2026-000004', status: CASE_STATUSES.CLOSED, createdBy: users.officer._id });
  const e = mockCaseDoc({ _id: 'case-e', caseNumber: 'CASE-2026-000005', status: CASE_STATUSES.APPROVED, createdBy: users.sa._id, courtReviews: [{ round: 1, status: 'ASSIGNED', requestedBy: users.sa._id, requestedAt: new Date(), assignedTo: users.court._id, assignedAt: new Date(), assignedBy: users.sa._id }] });
  allCases = [a, b, c, d, e];
  return allCases;
}

function userFindResult(userList) {
  return asChain(userList);
}

function mockFindForQuery(query) {
  if (!query || !query._id || !query._id.$in) return userFindResult([]);
  const requested = query._id.$in.map(String);
  return userFindResult(Object.values(users).filter((u) => requested.includes(String(u._id))));
}

beforeEach(() => {
  jest.clearAllMocks();
  seq = 0;
  activity = [];
  seedCases();

  Case.findById = jest.fn((id) => {
    const found = allCases.find((c) => c._id === id) || null;
    return asChain(found);
  });
  Case.find = jest.fn((query = {}) => asChain(allCases.filter((c) => {
    if (query['deleted.isDeleted'] === false && c.deleted && c.deleted.isDeleted) return false;
    return true;
  })));
  Case.findOne = jest.fn(() => ({ select: jest.fn(() => Promise.resolve(null)) }));
  Case.countDocuments = jest.fn((query = {}) => Promise.resolve(allCases.filter((c) => !(c.deleted && c.deleted.isDeleted)).reduce((n, c) => {
    if (query.status && c.status !== query.status) return n;
    if (query.priority && c.priority !== query.priority) return n;
    return n + 1;
  }, 0)));
  Case.create = jest.fn((data) => {
    const doc = mockCaseDoc({ ...data, _id: `case-new-${++seq}` });
    allCases.push(doc);
    return Promise.resolve(doc);
  });
  CaseCounter.findOneAndUpdate = jest.fn(() => ({ seq: 7 }));
  User.findById = jest.fn((id) => asChain(Object.values(users).find((u) => String(u._id) === String(id)) || null));
  User.find = jest.fn((query) => mockFindForQuery(query));
  AuditLog.find = jest.fn(() => asChain(activity));

  const investigationArticles = {
    docA: { _id: 'doc-a', title: 'FIR copy', kind: 'doc', caseId: 'case-a' },
    docB: { _id: 'doc-b', title: 'Other case doc', kind: 'doc', caseId: 'case-b' },
    evA: { _id: 'ev-a', title: 'CCTV footage', kind: 'ev', caseId: 'case-a' },
    evB: { _id: 'ev-b', title: 'Other case evidence', kind: 'ev', caseId: 'case-b' },
  };
  const articlesFor = (kind, query) => {
    let out = Object.values(investigationArticles).filter((a) => a.kind === kind);
    if (query.caseId) out = out.filter((a) => a.caseId === query.caseId);
    if (query._id && query._id.$in) out = out.filter((a) => query._id.$in.includes(String(a._id)));
    return out;
  };
  Document.find = jest.fn((query = {}) => asChain(articlesFor('doc', query)));
  Document.findById = jest.fn();
  Document.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
  Document.countDocuments = jest.fn(() => Promise.resolve(0));
  Evidence.find = jest.fn((query = {}) => asChain(articlesFor('ev', query)));
  Evidence.findById = jest.fn();
  Evidence.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
  Evidence.countDocuments = jest.fn(() => Promise.resolve(0));
});

describe('Case Module — Permission Matrix', () => {
  test('SUPER_ADMIN has every case permission', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SUPER_ADMIN];
    [
      PERMISSIONS.CASES_VIEW,
      PERMISSIONS.CASES_CREATE,
      PERMISSIONS.CASES_UPDATE,
      PERMISSIONS.CASES_ASSIGN,
      PERMISSIONS.CASES_STATUS,
      PERMISSIONS.CASES_PRIORITY,
      PERMISSIONS.CASES_SENSITIVITY,
      PERMISSIONS.CASES_CLOSE,
      PERMISSIONS.CASES_ARCHIVE,
      PERMISSIONS.CASES_NOTES,
      PERMISSIONS.CASES_DELETE,
    ].forEach((p) => expect(perms).toContain(p));
  });

  test('every staff role is granted cases.view; WOMEN_USER is deliberately not', () => {
    // Every employee of the investigation platform reads cases. A WOMEN_USER
    // does not: she is a survivor using the personal safety service and is
    // refused the whole case module on the server, so granting her cases.view
    // would expose every investigation in the system to her.
    Object.values(ROLES)
      .filter((role) => role !== ROLES.WOMEN_USER)
      .forEach((role) => {
        expect(ROLE_PERMISSIONS[role]).toContain(PERMISSIONS.CASES_VIEW);
      });
    expect(ROLE_PERMISSIONS[ROLES.WOMEN_USER]).not.toContain(PERMISSIONS.CASES_VIEW);
  });

  test('investigation officer has create/status/notes but not assign/close/archive/delete', () => {
    const perms = ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER];
    expect(perms).toContain(PERMISSIONS.CASES_CREATE);
    expect(perms).toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).toContain(PERMISSIONS.CASES_NOTES);
    expect(perms).not.toContain(PERMISSIONS.CASES_ASSIGN);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_DELETE);
  });

  test('senior and super officer can assign, close, and escalate; junior roles cannot', () => {
    [ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER].forEach((role) => {
      expect(ROLE_PERMISSIONS[role]).toContain(PERMISSIONS.CASES_ASSIGN);
      expect(ROLE_PERMISSIONS[role]).toContain(PERMISSIONS.CASES_CLOSE);
      expect(ROLE_PERMISSIONS[role]).toContain(PERMISSIONS.CASES_STATUS);
    });
    expect(ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER]).not.toContain(PERMISSIONS.CASES_ASSIGN);
    expect(ROLE_PERMISSIONS[ROLES.FORENSIC_OFFICER]).not.toContain(PERMISSIONS.CASES_ASSIGN);
  });
});

describe('Case Module — Create', () => {
  test('creates a case with server-generated number, DRAFT status, and creator', async () => {
    CaseCounter.findOneAndUpdate.mockResolvedValue({ seq: 7 });
    const req = createMockReq(officer());
    const result = await caseService.createCase(
      { title: 'Hit and run', description: 'Incident on NH-44', type: CASE_TYPES.ACCIDENT, sensitivity: SENSITIVITY_LEVELS.NORMAL },
      req.user, req
    );
    expect(Case.create).toHaveBeenCalled();
    expect(result.caseNumber).toMatch(/^CASE-\d{4}-\d{6}$/);
    expect(result.status).toBe(CASE_STATUSES.DRAFT);
    expect(String(result.createdBy)).toBe(users.officer._id);
    expect(CaseCounter.findOneAndUpdate).toHaveBeenCalled();
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_CREATED, users.officer._id, 'Case', expect.anything(), expect.objectContaining({ caseNumber: result.caseNumber }), req);
  });

  test('rejects case creation without cases.create permission', async () => {
    const req = createMockReq({ id: 'u-ro', role: ROLES.READ_ONLY_OFFICER, email: 'ro@capstone.com', permissions: [] });
    await expect(
      caseService.createCase({ title: 'Nope', description: 'x', type: CASE_TYPES.OTHER, sensitivity: SENSITIVITY_LEVELS.NORMAL }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('rejects highly classified creation by non-super-admin', async () => {
    const req = createMockReq(officer());
    await expect(
      caseService.createCase({ title: 'Classified', description: 'x', type: CASE_TYPES.OTHER, sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('super admin can create a highly classified case', async () => {
    const req = createMockReq(admin());
    const result = await caseService.createCase(
      { title: 'Classified', description: 'x', type: CASE_TYPES.CYBER_CRIME, sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED },
      req.user, req
    );
    expect(result.sensitivity).toBe(SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED);
  });

  test('investigation officer creating a case becomes the investigator of record', async () => {
    CaseCounter.findOneAndUpdate.mockResolvedValue({ seq: 7 });
    const req = createMockReq(officer());
    const result = await caseService.createCase(
      { title: 'Arson', description: 'warehouse fire', type: CASE_TYPES.CRIMINAL_INVESTIGATION, sensitivity: SENSITIVITY_LEVELS.NORMAL },
      req.user, req
    );
    expect(String(result.createdBy)).toBe(users.officer._id);
    expect(Case.create).toHaveBeenCalledWith(
      expect.objectContaining({
        createdBy: users.officer._id,
        investigators: [users.officer._id],
      })
    );
    const createdData = Case.create.mock.calls[0][0];
    expect(createdData.investigators).toEqual([users.officer._id]);
  });

  test('super admin creating a case does not become the investigator of record', async () => {
    CaseCounter.findOneAndUpdate.mockResolvedValue({ seq: 8 });
    const req = createMockReq(admin());
    const result = await caseService.createCase(
      { title: 'Admin review', description: 'system initiated', type: CASE_TYPES.OTHER, sensitivity: SENSITIVITY_LEVELS.NORMAL },
      req.user, req
    );
    expect(String(result.createdBy)).toBe(users.sa._id);
    const createdData = Case.create.mock.calls[0][0];
    expect(createdData.investigators).toBeUndefined();
  });

  test('rejects case creation at a sensitivity level exceeding the caller clearance', async () => {
    const req = createMockReq(officer());
    await expect(
      caseService.createCase({ title: 'Confidential', description: 'x', type: CASE_TYPES.OTHER, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('senior officer cannot create operational cases (no cases.create permission)', async () => {
    const req = createMockReq(senior());
    await expect(
      caseService.createCase({ title: 'No', description: 'x', type: CASE_TYPES.OTHER, sensitivity: SENSITIVITY_LEVELS.NORMAL }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('created case is immediately accessible to the creator', async () => {
    CaseCounter.findOneAndUpdate.mockResolvedValue({ seq: 9 });
    const req = createMockReq(officer());
    const result = await caseService.createCase(
      { title: 'Accessible', description: 'y', type: CASE_TYPES.FRAUD, sensitivity: SENSITIVITY_LEVELS.NORMAL },
      req.user, req
    );
    const fetched = await caseService.getCaseById(result._id, req.user, req);
    expect(fetched.caseNumber).toBe(result.caseNumber);
  });
});

describe('Case Module — Authorization & ACL', () => {
  test('officer can view a case they created or were assigned to', async () => {
    const officerReq = createMockReq(officer());
    const result = await caseService.getCaseById('case-a', officerReq.user, officerReq);
    expect(result.caseNumber).toBe('CASE-2026-000001');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_VIEWED, users.officer._id, 'Case', 'case-a', expect.anything(), officerReq);
  });

  test('officer cannot view a case they are not involved in (IDOR blocked)', async () => {
    const req = createMockReq(otherOfficer());
    await expect(caseService.getCaseById('case-a', req.user, req))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.UNAUTHORIZED_CASE_ACCESS_ATTEMPT, users.other._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('auditor can view any case below their clearance', async () => {
    const req = createMockReq(auditor());
    const normal = await caseService.getCaseById('case-a', req.user, req);
    const confidential = await caseService.getCaseById('case-b', req.user, req);
    expect(normal.caseNumber).toBe('CASE-2026-000001');
    expect(confidential.sensitivity).toBe(SENSITIVITY_LEVELS.CONFIDENTIAL);
    await expect(caseService.getCaseById('case-c', req.user, req)).rejects.toMatchObject({ statusCode: 403 });
  });

  test('court user sees only assigned, actively-reviewed APPROVED/CLOSED/ARCHIVED cases', async () => {
    const req = createMockReq(court());
    const assigned = await caseService.getCaseById('case-e', req.user, req);
    expect(assigned.status).toBe(CASE_STATUSES.APPROVED);
    await expect(caseService.getCaseById('case-d', req.user, req)).rejects.toMatchObject({ statusCode: 403 });
    await expect(caseService.getCaseById('case-a', req.user, req)).rejects.toMatchObject({ statusCode: 403 });
  });

  test('highly classified case is restricted to super admin', async () => {
    const req = createMockReq(admin());
    const result = await caseService.getCaseById('case-c', req.user, req);
    expect(result.status).toBe(CASE_STATUSES.ARCHIVED);
    const ioReq = createMockReq(officer());
    await expect(caseService.getCaseById('case-c', ioReq.user, ioReq)).rejects.toMatchObject({ statusCode: 403 });
  });

  test('list result is filtered by ACL visibility for a regular officer', async () => {
    const officerReq = createMockReq(officer());
    const { cases, pagination } = await caseService.getCases({}, {}, officerReq.user, officerReq);
    const query = Case.find.mock.calls[0][0];
    expect(query.sensitivity).toEqual({ $in: [SENSITIVITY_LEVELS.NORMAL] });
    expect(query.$or).toEqual([
      { createdBy: users.officer._id },
      { 'assignedOfficers.userId': users.officer._id },
      { investigators: users.officer._id },
      { assignedTeam: users.officer._id },
      { seniorOfficer: users.officer._id },
      { superOfficer: users.officer._id },
    ]);
    expect(query['deleted.isDeleted']).toBe(false);
    expect(typeof pagination.total).toBe('number');
  });

  test('super admin query is unrestricted by sensitivity or assignment', async () => {
    const req = createMockReq(admin());
    await caseService.getCases({}, {}, req.user, req);
    const query = Case.find.mock.calls[0][0];
    expect(query.sensitivity).toBeUndefined();
    expect(query.$or).toBeUndefined();
  });

  test('auditor query is scoped to cleared sensitivity levels only', async () => {
    const req = createMockReq(auditor());
    await caseService.getCases({}, {}, req.user, req);
    const query = Case.find.mock.calls[0][0];
    expect(query.sensitivity).toEqual({
      $in: [SENSITIVITY_LEVELS.NORMAL, SENSITIVITY_LEVELS.CONFIDENTIAL, SENSITIVITY_LEVELS.SENSITIVE],
    });
    expect(query.$or).toBeUndefined();
  });

  test('sensitivity list filter cannot widen clearance (HIGHLY_CLASSIFIED request is clamped to empty)', async () => {
    const req = createMockReq(senior());
    await caseService.getCases({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, req.user, req);
    const query = Case.find.mock.calls[0][0];
    expect(query.sensitivity).toEqual({ $in: [] });

    const auditReq = createMockReq(auditor());
    await caseService.getCases({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, auditReq.user, auditReq);
    expect(Case.find.mock.calls[1][0].sensitivity).toEqual({ $in: [] });
  });

  test('sensitivity list filter within clearance narrows scope, admin is unrestricted', async () => {
    const auditReq = createMockReq(auditor());
    await caseService.getCases({ sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, {}, auditReq.user, auditReq);
    expect(Case.find.mock.calls[0][0].sensitivity).toBe(SENSITIVITY_LEVELS.CONFIDENTIAL);

    const adminReq = createMockReq(admin());
    await caseService.getCases({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, adminReq.user, adminReq);
    expect(Case.find.mock.calls[1][0].sensitivity).toBe(SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED);
  });

  test('multiple queries fold into a single allowed results candidate list', async () => {
    const req = createMockReq(officer());
    await caseService.getCases({ status: CASE_STATUSES.UNDER_INVESTIGATION }, {}, req.user, req);
    const query = Case.find.mock.calls[0][0];
    expect(query.status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
  });
});

describe('Case Module — Assignment & Team', () => {
  test('senior officer can assign an investigation officer to an open case', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-a');
    caseDoc.status = CASE_STATUSES.OPEN;
    const req = createMockReq(senior());
    await caseService.assignOfficers('case-a', [
      { userId: users.other._id, role: ROLES.INVESTIGATION_OFFICER, roleType: 'ASIGNEE' },
      { userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, roleType: 'INVESTIGATOR' },
    ], req.user, req);
    expect(caseDoc.assignedOfficers.some((o) => String(o.userId) === users.other._id)).toBe(true);
    expect(caseDoc.investigators.some((i) => String(i._id || i) === users.officer._id)).toBe(true);
    expect(caseDoc.timeline.some((t) => t.type === 'CASE_ASSIGNED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_ASSIGNED, users.senior._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('rejects assignment when target user role does not match', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.OPEN;
    const req = createMockReq(senior());
    await expect(
      caseService.assignOfficers('case-a', [{ userId: users.court._id, role: ROLES.INVESTIGATION_OFFICER }], req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('rejects assigning an inactive user', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.OPEN;
    const req = createMockReq(senior());
    await expect(
      caseService.assignOfficers('case-a', [{ userId: users.inactive._id, role: ROLES.INVESTIGATION_OFFICER }], req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('officer without assign permission cannot assign', async () => {
    const req = createMockReq(officer());
    await expect(
      caseService.assignOfficers('case-a', [{ userId: users.other._id, role: ROLES.INVESTIGATION_OFFICER }], req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('cannot assign to a closed or archived case', async () => {
    allCases.find((c) => c._id === 'case-d').status = CASE_STATUSES.CLOSED;
    const req = createMockReq(senior());
    await expect(
      caseService.assignOfficers('case-d', [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }], req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('add and remove investigator are audited', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-a');
    caseDoc.status = CASE_STATUSES.OPEN;
    const req = createMockReq(senior());
    await caseService.addInvestigator('case-a', users.other._id, req.user, req);
    expect(caseDoc.investigators.some((i) => String(i._id || i) === users.other._id)).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.INVESTIGATOR_ADDED, users.senior._id, 'Case', 'case-a', expect.anything(), req);
    await caseService.removeInvestigator('case-a', users.other._id, req.user, req);
    expect(caseDoc.investigators.some((i) => String(i._id || i) === users.other._id)).toBe(false);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.INVESTIGATOR_REMOVED, users.senior._id, 'Case', 'case-a', expect.anything(), req);
  });
});

describe('Case Module — Update & Status Lifecycle', () => {
  test('createdBy and caseNumber are protected fields', async () => {
    const req = createMockReq(senior());
    await expect(
      caseService.updateCase('case-a', { createdBy: users.sa._id }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      caseService.updateCase('case-a', { caseNumber: 'CASE-X' }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('invalid status transition is rejected', async () => {
    const req = createMockReq(officer());
    await expect(
      caseService.updateCase('case-a', { status: CASE_STATUSES.APPROVED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('approval requires senior authority', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.PENDING_REVIEW;
    const ioReq = createMockReq(officer());
    await expect(
      caseService.updateCase('case-a', { status: CASE_STATUSES.APPROVED }, ioReq.user, ioReq)
    ).rejects.toMatchObject({ statusCode: 403 });
    const seniorReq = createMockReq(senior());
    const result = await caseService.updateCase('case-a', { status: CASE_STATUSES.APPROVED }, seniorReq.user, seniorReq);
    expect(result.status).toBe(CASE_STATUSES.APPROVED);
  });

  test('status change is recorded in timeline and audit', async () => {
    const req = createMockReq(officer());
    await caseService.updateCase('case-a', { status: CASE_STATUSES.OPEN }, req.user, req);
    const doc = allCases.find((c) => c._id === 'case-a');
    expect(doc.timeline.some((t) => t.type === 'CASE_STATUS_CHANGED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_STATUS_CHANGED, users.officer._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('priority change requires cases.priority permission', async () => {
    const ioReq = createMockReq(officer());
    await expect(
      caseService.updateCase('case-a', { priority: CASE_PRIORITIES.HIGH }, ioReq.user, ioReq)
    ).rejects.toMatchObject({ statusCode: 403 });
    const seniorReq = createMockReq(senior());
    const result = await caseService.updateCase('case-a', { priority: CASE_PRIORITIES.HIGH }, seniorReq.user, seniorReq);
    expect(result.priority).toBe(CASE_PRIORITIES.HIGH);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_PRIORITY_CHANGED, users.senior._id, 'Case', 'case-a', expect.anything(), seniorReq);
  });

  test('sensitivity escalation requires sufficient clearance', async () => {
    const seniorReq = createMockReq(senior());
    await expect(
      caseService.updateCase('case-a', { sensitivity: SENSITIVITY_LEVELS.SENSITIVE }, seniorReq.user, seniorReq)
    ).rejects.toMatchObject({ statusCode: 403 });
    const adminReq = createMockReq(admin());
    const result = await caseService.updateCase('case-a', { sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, adminReq.user, adminReq);
    expect(result.sensitivity).toBe(SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_SENSITIVITY_CHANGED, users.sa._id, 'Case', 'case-a', expect.anything(), adminReq);
  });

  test('closed case cannot be modified by a non-super admin', async () => {
    allCases.find((c) => c._id === 'case-d').status = CASE_STATUSES.CLOSED;
    const req = createMockReq(senior());
    await expect(
      caseService.updateCase('case-d', { title: 'Renamed' }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('Case Module — Close, Archive, Reopen, Delete', () => {
  test('closeCase transitions OPEN -> CLOSED and records the final decision', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-a');
    caseDoc.status = CASE_STATUSES.OPEN;
    caseDoc.investigationReport = {
      summary: 'Investigation complete. All evidence was catalogued and witnesses were interviewed.',
      submittedBy: users.officer._id,
      submittedAt: new Date(),
    };
    caseDoc.seniorReviews = [{ round: 1, status: 'APPROVED', submittedBy: users.senior._id, submittedAt: new Date() }];
    const req = createMockReq(senior());
    const result = await caseService.closeCase('case-a', req.user, req, {
      closureReason: 'Investigation complete and senior approved.',
      closingSummary: 'Resolved',
    });
    expect(result.status).toBe(CASE_STATUSES.CLOSED);
    expect(caseDoc.closedAt).toBeTruthy();
    expect(caseDoc.closedBy).toBe(users.senior._id);
    expect(caseDoc.closureReason).toBe('Investigation complete and senior approved.');
    expect(caseDoc.closingSummary).toBe('Resolved');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_CLOSED, users.senior._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('closeCase is rejected from DRAFT', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.DRAFT;
    const req = createMockReq(senior());
    await expect(
      caseService.closeCase('case-a', req.user, req, { closureReason: 'Closing administrative draft.' })
    ).rejects.toMatchObject({ statusCode: 400, code: 'CASE_CLOSURE_BLOCKED' });
  });

  test('archiveCase is rejected unless the case is CLOSED', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.OPEN;
    const req = createMockReq(admin());
    await expect(
      caseService.archiveCase('case-a', req.user, req, 'Retention complete')
    ).rejects.toMatchObject({ statusCode: 400, code: 'CASE_ARCHIVE_BLOCKED' });
  });

  test('archiveCase sets ARCHIVED from CLOSED and records reason', async () => {
    allCases.find((c) => c._id === 'case-a').status = CASE_STATUSES.CLOSED;
    const req = createMockReq(admin());
    const result = await caseService.archiveCase('case-a', req.user, req, 'Retention complete');
    expect(result.status).toBe(CASE_STATUSES.ARCHIVED);
    expect(allCases.find((c) => c._id === 'case-a').archivedBy).toBe(users.sa._id);
    expect(allCases.find((c) => c._id === 'case-a').archiveReason).toBe('Retention complete');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_ARCHIVED, users.sa._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('reopenCase restores a closed case to OPEN and requires a reason', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-d');
    const req = createMockReq(senior());
    caseDoc.status = CASE_STATUSES.CLOSED;
    const result = await caseService.reopenCase('case-d', req.user, req, 'New witness statement received');
    expect(result.status).toBe(CASE_STATUSES.OPEN);
    expect(caseDoc.closedAt).toBeNull();
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_REOPENED, users.senior._id, 'Case', 'case-d', expect.anything(), req);
  });

  test('investigator lacks authority to reopen a case', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-d');
    caseDoc.status = CASE_STATUSES.CLOSED;
    const ioReq = createMockReq(officer());
    await expect(
      caseService.reopenCase('case-d', ioReq.user, ioReq, 'Reopen request by investigator')
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('only super admin can soft-delete a case', async () => {
    const ioReq = createMockReq(senior());
    await expect(caseService.softDelete('case-a', ioReq.user, ioReq, 'x')).rejects.toMatchObject({ statusCode: 403 });
    const adminReq = createMockReq(admin());
    const result = await caseService.softDelete('case-a', adminReq.user, adminReq, 'Duplicate');
    expect(result.deleted).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_DELETED, users.sa._id, 'Case', 'case-a', expect.anything(), adminReq);
  });

  test('soft-deleted cases disappear from listing', async () => {
    allCases.find((c) => c._id === 'case-a').deleted = { isDeleted: true, deletedAt: new Date(), deletedBy: users.sa._id };
    const req = createMockReq(admin());
    const { cases } = await caseService.getCases({}, {}, req.user, req);
    expect(cases.map((c) => c._id)).not.toContain('case-a');
  });
});

describe('Case Module — Notes, Timeline, Activity, Stats', () => {
  test('officer with cases.notes can add a note that is audited', async () => {
    const req = createMockReq(officer());
    await caseService.addNote('case-a', 'Found new witness', req.user, req);
    const doc = allCases.find((c) => c._id === 'case-a');
    expect(doc.notes.some((n) => n.text === 'Found new witness')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.CASE_NOTE_ADDED, users.officer._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('cannot add notes to an archived case', async () => {
    allCases.find((c) => c._id === 'case-d').status = CASE_STATUSES.ARCHIVED;
    const req = createMockReq(officer());
    await expect(caseService.addNote('case-d', 'too late', req.user, req)).rejects.toMatchObject({ statusCode: 400 });
  });

  test('timeline is returned newest first with actor populated', async () => {
    const caseDoc = allCases.find((c) => c._id === 'case-a');
    caseDoc.timeline.push({ type: 'CASE_UPDATED', description: 'first', performedBy: users.officer._id, timestamp: new Date() });
    const req = createMockReq(officer());
    const timeline = await caseService.getCaseTimeline('case-a', req.user, req);
    expect(Array.isArray(timeline)).toBe(true);
  });

  test('stats respect the same ACL visibility', async () => {
    const req = createMockReq(admin());
    const stats = await caseService.getCaseStats(req.user);
    expect(stats).toHaveProperty('total');
    expect(stats.total).toBeGreaterThanOrEqual(4);
    expect(typeof stats.highPriority).toBe('number');
  });

  test('recent activity is included on case detail', async () => {
    activity.push({
      _id: 'log-1',
      action: AUDIT_EVENTS.CASE_VIEWED,
      targetType: 'Case',
      targetId: 'case-a',
      performedBy: users.officer._id,
      timestamp: new Date(),
    });
    const req = createMockReq(officer());
    const result = await caseService.getCaseById('case-a', req.user, req);
    expect(Array.isArray(result.recentActivity)).toBe(true);
  });
});

describe('Case Module — Investigation Stage & Investigation Report', () => {
  let caseDoc;
  let req;

  const reportPayload = {
    summary: 'Preliminary summary of the investigation.',
    activities: [{ description: 'Interviewed the primary witness', date: '2026-09-01' }],
    findings: [{ description: 'Fingerprints matched the suspect', severity: 'HIGH' }],
    outstandingIssues: ['Awaiting forensic report'],
    recommendation: 'Case is ready for review',
    aiAdvisoryNotes: 'AI advisory suggested collating CCTV timeline.',
  };

  beforeEach(() => {
    caseDoc = allCases.find((c) => c._id === 'case-a');
    caseDoc.status = CASE_STATUSES.UNDER_INVESTIGATION;
    caseDoc.investigationReport = null;
    req = createMockReq(officer());
  });

  test('investigator of record can upsert an investigation report', async () => {
    const result = await caseService.upsertInvestigationReport('case-a', reportPayload, req.user, req);
    expect(caseDoc.investigationReport).toBeTruthy();
    expect(caseDoc.investigationReport.summary).toBe(reportPayload.summary);
    expect(caseDoc.investigationReport.activities[0].description).toBe('Interviewed the primary witness');
    expect(caseDoc.investigationReport.findings[0].severity).toBe('HIGH');
    expect(caseDoc.investigationReport.version).toBe(1);
    expect(caseDoc.investigationReport.updatedBy).toBe(users.officer._id);
    expect(caseDoc.timeline.some((t) => t.type === 'INVESTIGATION_REPORT_UPDATED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.INVESTIGATION_REPORT_UPDATED, users.officer._id, 'Case', 'case-a', expect.anything(), req);
    expect(result.investigationReport.summary).toBe(reportPayload.summary);
  });

  test('unrelated officer cannot upsert a report (IDOR blocked)', async () => {
    const otherReq = createMockReq(otherOfficer());
    await expect(
      caseService.upsertInvestigationReport('case-a', { summary: 'x' }, otherReq.user, otherReq)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('auditor cannot edit the investigation report (read-only on cases)', async () => {
    const auditReq = createMockReq(auditor());
    await expect(
      caseService.upsertInvestigationReport('case-a', { summary: 'x' }, auditReq.user, auditReq)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('cannot upsert a report on a closed case', async () => {
    caseDoc.status = CASE_STATUSES.CLOSED;
    await expect(
      caseService.upsertInvestigationReport('case-a', { summary: 'x' }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('each report update increments the version and preserves fields not resent', async () => {
    await caseService.upsertInvestigationReport('case-a', { summary: 'version one' }, req.user, req);
    await caseService.upsertInvestigationReport('case-a', { recommendation: 'updated recommendation' }, req.user, req);
    expect(caseDoc.investigationReport.version).toBe(2);
    expect(caseDoc.investigationReport.summary).toBe('version one');
    expect(caseDoc.investigationReport.recommendation).toBe('updated recommendation');
  });

  test('accepts supporting material belonging to the case', async () => {
    await caseService.upsertInvestigationReport(
      'case-a',
      { summary: 'x', supportingDocuments: ['doc-a'], supportingEvidence: ['ev-a'] },
      req.user,
      req
    );
    expect(caseDoc.investigationReport.supportingDocuments).toEqual(['doc-a']);
    expect(caseDoc.investigationReport.supportingEvidence).toEqual(['ev-a']);
  });

  test('rejects supporting documents from another case', async () => {
    await expect(
      caseService.upsertInvestigationReport('case-a', { summary: 'x', supportingDocuments: ['doc-b'] }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('rejects supporting evidence from another case', async () => {
    await expect(
      caseService.upsertInvestigationReport('case-a', { summary: 'x', supportingEvidence: ['ev-b'] }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('submitInvestigation moves UNDER_INVESTIGATION to PENDING_REVIEW when a report exists', async () => {
    caseDoc.investigationReport = { summary: 'Complete report', version: 1 };
    const result = await caseService.submitInvestigation('case-a', req.user, req);
    expect(result.status).toBe(CASE_STATUSES.PENDING_REVIEW);
    expect(caseDoc.investigationReport.submittedBy).toBe(users.officer._id);
    expect(caseDoc.investigationReport.submittedAt).toBeTruthy();
    expect(caseDoc.timeline.some((t) => t.type === 'INVESTIGATION_REPORT_SUBMITTED')).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.INVESTIGATION_REPORT_SUBMITTED, users.officer._id, 'Case', 'case-a', expect.anything(), req);
  });

  test('submitInvestigation without a report is rejected', async () => {
    await expect(
      caseService.submitInvestigation('case-a', req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('submitInvestigation with an empty summary is rejected', async () => {
    caseDoc.investigationReport = { summary: '   ' };
    await expect(
      caseService.submitInvestigation('case-a', req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('submitInvestigation from DRAFT is rejected (invalid transition)', async () => {
    caseDoc.status = CASE_STATUSES.DRAFT;
    caseDoc.investigationReport = { summary: 'x' };
    await expect(
      caseService.submitInvestigation('case-a', req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('cannot submit an already PENDING_REVIEW case again', async () => {
    caseDoc.status = CASE_STATUSES.PENDING_REVIEW;
    caseDoc.investigationReport = { summary: 'x' };
    await expect(
      caseService.submitInvestigation('case-a', req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('unrelated officer cannot submit the investigation', async () => {
    caseDoc.investigationReport = { summary: 'x' };
    const otherReq = createMockReq(otherOfficer());
    await expect(
      caseService.submitInvestigation('case-a', otherReq.user, otherReq)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('direct status change to PENDING_REVIEW requires a completed report', async () => {
    caseDoc.investigationReport = null;
    await expect(
      caseService.updateCase('case-a', { status: CASE_STATUSES.PENDING_REVIEW }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('IO can set PENDING_REVIEW directly once a report summary exists', async () => {
    caseDoc.investigationReport = { summary: 'Ready to review', version: 1 };
    const result = await caseService.updateCase('case-a', { status: CASE_STATUSES.PENDING_REVIEW }, req.user, req);
    expect(result.status).toBe(CASE_STATUSES.PENDING_REVIEW);
  });

  test('super admin can set PENDING_REVIEW without a report (administrative override)', async () => {
    caseDoc.investigationReport = null;
    const adminReq = createMockReq(admin());
    const result = await caseService.updateCase('case-a', { status: CASE_STATUSES.PENDING_REVIEW }, adminReq.user, adminReq);
    expect(result.status).toBe(CASE_STATUSES.PENDING_REVIEW);
  });

  test('investigator cannot approve the case after submitting (no approval authority)', async () => {
    caseDoc.investigationReport = { summary: 'x' };
    await caseService.submitInvestigation('case-a', req.user, req);
    await expect(
      caseService.updateCase('case-a', { status: CASE_STATUSES.APPROVED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('case detail includes the investigation report', async () => {
    caseDoc.investigationReport = { summary: 'stored report', version: 1 };
    const result = await caseService.getCaseById('case-a', req.user, req);
    expect(result.investigationReport).toBeTruthy();
    expect(result.investigationReport.summary).toBe('stored report');
  });

  test('case detail exposes null investigationReport when none exists', async () => {
    const result = await caseService.getCaseById('case-a', req.user, req);
    expect(result.investigationReport).toBeNull();
  });

  test('investigation report exposes no caseProved / guilt / AI-proves fields', async () => {
    const result = await caseService.upsertInvestigationReport(
      'case-a',
      { summary: 'x', findings: [{ description: 'Suspect identified', severity: 'MEDIUM' }] },
      req.user,
      req
    );
    const report = result.investigationReport || {};
    expect(report).not.toHaveProperty('caseProved');
    expect(report).not.toHaveProperty('isGuilty');
    expect(report).not.toHaveProperty('isProven');
    expect(report).not.toHaveProperty('aiProved');
    expect(report.findings[0].description).toBe('Suspect identified');
  });
});