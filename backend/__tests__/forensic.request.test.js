const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  CASE_STATUSES,
  SENSITIVITY_LEVELS,
  AUDIT_EVENTS,
  FORENSIC_REQUEST_STATUSES,
} = require('../src/utils/constants');

jest.mock('../src/models/ForensicExaminationRequest', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/ForensicRequestCounter', () => ({
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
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

const ForensicExaminationRequest = require('../src/models/ForensicExaminationRequest');
const ForensicRequestCounter = require('../src/models/ForensicRequestCounter');
const Case = require('../src/models/Case');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');
const auditService = require('../src/services/audit.service');
const forensicService = require('../src/services/forensic.service');

function asChain(value) {
  if (!value || typeof value !== 'object') return value;
  ['select', 'lean', 'populate', 'sort', 'skip', 'limit', 'catch'].forEach((m) => {
    Object.defineProperty(value, m, { value: jest.fn(() => value), writable: true, configurable: true });
  });
  return value;
}

let allCases = [];
let requests = [];
let frSeq = 0;

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, isActive: true, department: 'HQ' },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, isActive: true, department: 'CID' },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  forensic: { _id: 'u-forensic', name: 'Forensic Officer', email: 'forensic@capstone.com', role: ROLES.FORENSIC_OFFICER, isActive: true, department: 'Forensics' },
  forensicOther: { _id: 'u-fother', name: 'Other Forensic Officer', email: 'fother@capstone.com', role: ROLES.FORENSIC_OFFICER, isActive: true, department: 'Forensics' },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, isActive: true, department: 'Audit' },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, isActive: true, department: 'Court' },
};

function mockCaseDoc(overrides = {}) {
  return {
    _id: overrides._id,
    caseNumber: 'CASE-2026-000001',
    title: 'Test Case',
    description: 'A test case description',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    createdBy: users.officer._id,
    assignedOfficers: [],
    investigators: [],
    assignedTeam: [],
    seniorOfficer: null,
    superOfficer: null,
    tags: [],
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

const sa = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const other = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
const forensic = () => ({ id: users.forensic._id, role: ROLES.FORENSIC_OFFICER, email: users.forensic.email, permissions: [] });
const forensicOther = () => ({ id: users.forensicOther._id, role: ROLES.FORENSIC_OFFICER, email: users.forensicOther.email, permissions: [] });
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

function requestFactory(overrides = {}) {
  const base = {
    _id: `fr-${++frSeq}`,
    forensicRequestId: `uuid-${frSeq}`,
    requestNumber: 'FOR-2026-000001',
    caseId: 'case-a',
    requestedBy: users.officer._id,
    requestedAt: new Date(),
    assignedTo: null,
    assignedAt: null,
    assignedBy: null,
    requestedEvidence: [],
    requestedDocuments: [],
    reason: 'Authenticity of the CCTV footage must be examined.',
    examinationScope: null,
    status: FORENSIC_REQUEST_STATUSES.REQUESTED,
    findings: [],
    limitations: [],
    conclusion: null,
    artifacts: [],
    completedAt: null,
    completedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn().mockResolvedValue(true),
  };
  return { ...base, ...overrides };
}

function seedCases() {
  const a = mockCaseDoc({
    _id: 'case-a',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    createdBy: users.officer._id,
    assignedOfficers: [
      { userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER },
      { userId: users.forensic._id, role: ROLES.FORENSIC_OFFICER },
    ],
  });
  const b = mockCaseDoc({
    _id: 'case-b',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    createdBy: users.other._id,
    assignedOfficers: [{ userId: users.other._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  allCases = [a, b];
  return allCases;
}

const caseDocsByFilter = (query = {}) => {
  const filtered = allCases.filter((c) => {
    if (query['deleted.isDeleted'] === false && c.deleted && c.deleted.isDeleted) return false;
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
  if (query._id) filtered.push(allCases.find((c) => String(c._id) === String(query._id)));
  return filtered.filter(Boolean);
};

function articlesFor(kind, query) {
  const items = [
    { _id: 'ev-a', kind: 'ev', caseId: 'case-a', fileHash: 'sha256-aaa' },
    { _id: 'ev-b', kind: 'ev', caseId: 'case-b', fileHash: 'sha256-bbb' },
    { _id: 'doc-a', kind: 'doc', caseId: 'case-a' },
    { _id: 'doc-b', kind: 'doc', caseId: 'case-b' },
  ];
  let out = items.filter((a) => a.kind === kind);
  if (query.caseId) out = out.filter((a) => a.caseId === query.caseId);
  if (query._id && query._id.$in) out = out.filter((a) => query._id.$in.map(String).includes(String(a._id)));
  return out;
}

beforeEach(() => {
  jest.clearAllMocks();
  frSeq = 0;
  requests = [];
  seedCases();

  Case.findById = jest.fn((id) => asChain(allCases.find((c) => String(c._id) === String(id)) || null));
  Case.find = jest.fn((query = {}) => asChain(caseDocsByFilter(query)));
  Case.countDocuments = jest.fn(() => Promise.resolve(allCases.length));

  User.findById = jest.fn((id) => asChain(Object.values(users).find((u) => String(u._id) === String(id)) || null));
  User.find = jest.fn(() => asChain([]));
  AuditLog.find = jest.fn(() => asChain([]));

  ForensicExaminationRequest.findById = jest.fn((id) => {
    const found = requests.find((r) => String(r._id) === String(id)) || null;
    return asChain(found);
  });
  ForensicExaminationRequest.find = jest.fn((query = {}) => {
    let out = requests.filter((r) => {
      if (query.isActive === true && r.isActive === false) return false;
      if (query.status && r.status !== query.status) return false;
      if (query.caseId && (query.caseId.$in ? !query.caseId.$in.map(String).includes(String(r.caseId)) : String(query.caseId) !== String(r.caseId))) return false;
      return true;
    });
    return asChain(out);
  });
  ForensicExaminationRequest.findOne = jest.fn(() => ({ select: jest.fn(() => Promise.resolve(null)) }));
  ForensicExaminationRequest.countDocuments = jest.fn((query = {}) => Promise.resolve(requests.filter((r) => {
    if (query.status && r.status !== query.status) return false;
    return true;
  }).length));
  ForensicExaminationRequest.create = jest.fn((data) => {
    const doc = requestFactory({ ...data, caseId: String(data.caseId) });
    requests.push(doc);
    return Promise.resolve(doc);
  });

  ForensicRequestCounter.findOneAndUpdate = jest.fn(() => ({ seq: 3 }));

  Document.find = jest.fn((query = {}) => asChain(articlesFor('doc', query)));
  Document.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
  Evidence.find = jest.fn((query = {}) => asChain(articlesFor('ev', query)));
  Evidence.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
});

const callsWithEvent = (event) =>
  auditService.log.mock.calls.filter((c) => c[0] === event);

describe('Forensic Module — Permission Matrix', () => {
  test('SUPER_ADMIN has every forensic permission', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SUPER_ADMIN];
    [
      PERMISSIONS.FORENSIC_REQUEST_CREATE,
      PERMISSIONS.FORENSIC_REQUEST_VIEW,
      PERMISSIONS.FORENSIC_REQUEST_ASSIGN,
      PERMISSIONS.FORENSIC_REQUEST_WORK,
    ].forEach((p) => expect(perms).toContain(p));
  });

  test('IO / SENIOR / SUPER can create, view and assign; FORENSIC can view and work; AUDITOR can view', () => {
    const assertRoles = (roles, names) => names.forEach((p) => {
      roles.forEach((role) => {
        expect(ROLE_PERMISSIONS[role]).toContain(p);
      });
    });
    assertRoles([ROLES.INVESTIGATION_OFFICER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER], [
      PERMISSIONS.FORENSIC_REQUEST_CREATE,
      PERMISSIONS.FORENSIC_REQUEST_VIEW,
      PERMISSIONS.FORENSIC_REQUEST_ASSIGN,
    ]);
    assertRoles([ROLES.FORENSIC_OFFICER], [
      PERMISSIONS.FORENSIC_REQUEST_VIEW,
      PERMISSIONS.FORENSIC_REQUEST_WORK,
    ]);
    expect(ROLE_PERMISSIONS[ROLES.AUDITOR]).toContain(PERMISSIONS.FORENSIC_REQUEST_VIEW);
    expect(ROLE_PERMISSIONS[ROLES.COURT_USER]).not.toContain(PERMISSIONS.FORENSIC_REQUEST_CREATE);
  });
});

describe('Forensic Module — Request Lifecycle', () => {
  test('IO creates a forensic request on their case (REQUESTED + FOR- number + audit event)', async () => {
    const req = createMockReq(officer());
    const result = await forensicService.createForensicRequest('case-a', {
      reason: 'CCTV footage authenticity must be examined.',
      examinationScope: 'Hash verification and integrity review.',
      requestedEvidence: ['ev-a'],
      requestedDocuments: ['doc-a'],
    }, officer(), req);

    expect(result.status).toBe(FORENSIC_REQUEST_STATUSES.REQUESTED);
    expect(result.requestNumber).toBe('FOR-2026-000003');
    expect(result.requestedBy).toBe(users.officer._id);
    expect(result.requestedEvidence).toEqual(['ev-a']);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_CREATED).length).toBe(1);
  });

  test('A reason is required — a caller cannot create a request without one', async () => {
    await expect(forensicService.createForensicRequest('case-a', {}, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(ForensicExaminationRequest.create).not.toHaveBeenCalled();
  });

  test('COURT_USER (no permission) cannot request a forensic review', async () => {
    await expect(forensicService.createForensicRequest('case-a', { reason: 'x' }, court(), createMockReq(court())))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  test('AUDITOR (view only) cannot create a forensic request', async () => {
    await expect(forensicService.createForensicRequest('case-a', { reason: 'x' }, auditor(), createMockReq(auditor())))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  test('An IO who is not assigned to the case cannot request forensic review', async () => {
    await expect(forensicService.createForensicRequest('case-b', { reason: 'x' }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  test('Cross-case evidence/document references are rejected (IDOR-safe case scoping)', async () => {
    await expect(forensicService.createForensicRequest('case-a', {
      reason: 'x',
      requestedEvidence: ['ev-a', 'ev-b'],
    }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });

    await expect(forensicService.createForensicRequest('case-a', {
      reason: 'x',
      requestedDocuments: ['doc-b'],
    }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });

    expect(ForensicExaminationRequest.create).not.toHaveBeenCalled();
  });

  test('A case-member officer and a case-member forensic officer can view a request; unrelated IO is denied with an audit trail', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    const byOfficer = await forensicService.getForensicRequest(created._id, officer(), createMockReq(officer()));
    expect(byOfficer.requestNumber).toBe(created.requestNumber);

    const byForensic = await forensicService.getForensicRequest(created._id, forensic(), createMockReq(forensic()));
    expect(byForensic.requestNumber).toBe(created.requestNumber);

    await expect(forensicService.getForensicRequest(created._id, other(), createMockReq(other())))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_UNAUTHORIZED_ATTEMPT).length).toBeGreaterThanOrEqual(1);
  });

  test('An unrelated forensic officer (not on the case) cannot view or accept the request', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    await expect(forensicService.getForensicRequest(created._id, forensicOther(), createMockReq(forensicOther())))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(forensicService.acceptForensicRequest(created._id, forensicOther(), createMockReq(forensicOther())))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  test('IO assigns a case-authorized forensic officer -> ASSIGNED with audit event', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));
    expect(assigned.status).toBe(FORENSIC_REQUEST_STATUSES.ASSIGNED);
    expect(String(assigned.assignedTo)).toBe(users.forensic._id);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_ASSIGNED).length).toBe(1);
  });

  test('Assignment validates the assignee: must be FORENSIC_OFFICER and authorized on the case', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    await expect(forensicService.assignForensicRequest(created._id, { assignedTo: users.court._id }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });

    await expect(forensicService.assignForensicRequest(created._id, { assignedTo: users.forensicOther._id }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  test('A case-authorized forensic officer self-claims an unassigned request -> ASSIGNED + ACCEPTED audit', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    const accepted = await forensicService.acceptForensicRequest(created._id, forensic(), createMockReq(forensic()));
    expect(accepted.status).toBe(FORENSIC_REQUEST_STATUSES.ASSIGNED);
    expect(String(accepted.assignedTo)).toBe(users.forensic._id);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_ACCEPTED).length).toBe(1);
  });

  test('Only the assigned forensic officer can start the examination', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));

    await expect(forensicService.startForensicExamination(assigned._id, forensicOther(), createMockReq(forensicOther())))
      .rejects.toMatchObject({ statusCode: 403 });

    const started = await forensicService.startForensicExamination(assigned._id, forensic(), createMockReq(forensic()));
    expect(started.status).toBe(FORENSIC_REQUEST_STATUSES.IN_EXAMINATION);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_EXAMINATION_STARTED).length).toBe(1);
  });

  test('The assigned forensic officer records findings, limitations and conclusion (technical, advisory)', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x', requestedEvidence: ['ev-a'] }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));
    await forensicService.startForensicExamination(assigned._id, forensic(), createMockReq(forensic()));

    const recorded = await forensicService.recordForensicFindings(assigned._id, {
      findings: [{
        description: 'SHA-256 hash was recomputed and matches the recorded hash; file checksum is consistent.',
        evidenceId: 'ev-a',
        toolOrMethod: 'hash verification utility',
      }],
      limitations: ['Verification was limited to the provided file copy.'],
      conclusion: 'The examined copy is consistent with the recorded integrity hash.',
    }, forensic(), createMockReq(forensic()));

    expect(recorded.status).toBe(FORENSIC_REQUEST_STATUSES.FINDINGS_RECORDED);
    expect(recorded.findings).toHaveLength(1);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_FINDINGS_UPDATED).length).toBe(1);
  });

  test('Findings cannot be recorded before the examination starts', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));

    await expect(forensicService.recordForensicFindings(assigned._id, { findings: [{ description: 'x' }] }, forensic(), createMockReq(forensic())))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  test('An IO cannot perform forensic work (separation of duties)', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));

    await expect(forensicService.startForensicExamination(assigned._id, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(forensicService.recordForensicFindings(assigned._id, { findings: [{ description: 'x' }] }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(forensicService.completeForensicReview(assigned._id, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  test('The assigned forensic officer completes the review; the case is never closed by forensic completion', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));
    await forensicService.startForensicExamination(assigned._id, forensic(), createMockReq(forensic()));
    await forensicService.recordForensicFindings(assigned._id, { findings: [{ description: 'Findings recorded.' }] }, forensic(), createMockReq(forensic()));

    const statusBefore = allCases[0].status;

    const completed = await forensicService.completeForensicReview(assigned._id, forensic(), createMockReq(forensic()));

    expect(completed.status).toBe(FORENSIC_REQUEST_STATUSES.COMPLETED);
    expect(completed.completedBy).toBe(users.forensic._id);
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_COMPLETED).length).toBe(1);
    expect(allCases[0].status).toBe(statusBefore);
    expect(allCases[0].status).toBe(CASE_STATUSES.UNDER_INVESTIGATION);
  });

  test('A review cannot be completed without recorded findings or a conclusion', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));
    await forensicService.startForensicExamination(assigned._id, forensic(), createMockReq(forensic()));

    await expect(forensicService.completeForensicReview(assigned._id, forensic(), createMockReq(forensic())))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  test('Evidence integrity is preserved end-to-end: hashes and chain-of-custody are never modified', async () => {
    const created = await forensicService.createForensicRequest('case-a', { reason: 'x', requestedEvidence: ['ev-a'] }, officer(), createMockReq(officer()));
    const assigned = await forensicService.assignForensicRequest(created._id, { assignedTo: users.forensic._id }, officer(), createMockReq(officer()));
    await forensicService.startForensicExamination(assigned._id, forensic(), createMockReq(forensic()));
    await forensicService.recordForensicFindings(assigned._id, {
      findings: [{ description: 'Hash verified. Copy is consistent.', evidenceId: 'ev-a', toolOrMethod: 'hash utility' }],
      conclusion: 'The copy is consistent with the recorded integrity hash.',
    }, forensic(), createMockReq(forensic()));
    await forensicService.completeForensicReview(assigned._id, forensic(), createMockReq(forensic()));

    expect(Evidence.findById).not.toHaveBeenCalled();
    expect(Evidence.updateMany).not.toHaveBeenCalled();
    expect(Document.updateMany).not.toHaveBeenCalled();
    expect(articlesFor('ev', { _id: { $in: ['ev-a'] } })[0].fileHash).toBe('sha256-aaa');
  });

  test('AI HIGH-RISK signals alone never auto-create a forensic request (conditional by design)', async () => {
    const aiCase = allCases.find((c) => c._id === 'case-a');

    await expect(forensicService.createForensicRequest(aiCase._id, { status: 'HIGH_RISK' }, officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(ForensicExaminationRequest.create).not.toHaveBeenCalled();
    expect(callsWithEvent(AUDIT_EVENTS.FORENSIC_REQUEST_CREATED).length).toBe(0);
  });

  test('List visibility respects case access: an IO only sees requests on their cases', async () => {
    await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    const forOfficer = await forensicService.listForensicRequests({}, {}, officer(), createMockReq(officer()));
    expect(forOfficer.requests).toHaveLength(1);
    expect(forOfficer.requests[0].caseId).toBe('case-a');

    const forOther = await forensicService.listForensicRequests({}, {}, other(), createMockReq(other()));
    expect(forOther.requests).toHaveLength(0);
  });

  test('List supports status filtering for a case-authorized viewer', async () => {
    await forensicService.createForensicRequest('case-a', { reason: 'x' }, officer(), createMockReq(officer()));

    const opened = await forensicService.listForensicRequests({ status: FORENSIC_REQUEST_STATUSES.ASSIGNED }, {}, officer(), createMockReq(officer()));
    expect(opened.requests).toHaveLength(0);

    const pending = await forensicService.listForensicRequests({ status: FORENSIC_REQUEST_STATUSES.REQUESTED }, {}, officer(), createMockReq(officer()));
    expect(pending.requests).toHaveLength(1);
  });
});