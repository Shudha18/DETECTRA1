// Part 10 — RBAC, Permissions & Dashboard Business-Logic Audit.
// Focused regression tests for the Part 10 fixes:
//  1. permission matrix contract (11 fixed roles, no accidental authority)
//  2. preventSelfModification ObjectId/string normalization (rbac middleware)
//  3. GET /users/assignable route gating + scoped payload (dashboard fix)
//  4. separation of duties on the generic status path (approve/reject self)
//  5. AI indexing authorization scoping (indexDocument / indexCase)
// Written in the house styles of auth.middleware / case.management /
// emergency.route.contract so all existing patterns are preserved.

process.env.JWT_SECRET = 'ci-part10-rbac-audit-secret';

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/CaseCounter', () => ({ findOneAndUpdate: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn(), find: jest.fn() }));
jest.mock('../src/models/AuditLog', () => ({ find: jest.fn() }));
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

const { ROLES, PERMISSIONS, ROLE_PERMISSIONS, ROLE_HIERARCHY, CLEARANCE_BY_ROLE, CASE_STATUSES, AUTHORITY_TRANSITIONS } = require('../src/utils/constants');
const auditService = require('../src/services/audit.service');

const ASSIGNABLE_ROLES = [
  ROLES.INVESTIGATION_OFFICER,
  ROLES.SENIOR_OFFICER,
  ROLES.SUPER_OFFICER,
  ROLES.FORENSIC_OFFICER,
  ROLES.LEGAL_OFFICER,
  ROLES.COURT_USER,
];

describe('Part 10 — Role & permission matrix contract', () => {
  test('exactly the 11 fixed roles exist (no 12th pseudo-role)', () => {
    expect(Object.keys(ROLES).sort()).toEqual([
      'AUDITOR',
      'COURT_USER',
      'FORENSIC_OFFICER',
      'INVESTIGATION_OFFICER',
      'LEGAL_OFFICER',
      'READ_ONLY_OFFICER',
      'SAFETY_RESPONDER',
      'SENIOR_OFFICER',
      'SUPER_ADMIN',
      'SUPER_OFFICER',
      'WOMEN_USER',
    ].sort());
  });

  test('roles are functional domains, not a single sequential chain', () => {
    // SUPER_ADMIN and SUPER_OFFICER are distinct; SUPER_OFFICER is not a level
    // above SUPER_ADMIN and never inherits administrative permissions.
    expect(ROLES.SUPER_ADMIN).not.toBe(ROLES.SUPER_OFFICER);
    expect(ROLE_PERMISSIONS[ROLES.SUPER_OFFICER]).not.toContain(PERMISSIONS.USERS_MANAGE_ROLES);
    expect(ROLE_PERMISSIONS[ROLES.SUPER_OFFICER]).not.toContain(PERMISSIONS.USERS_VIEW);
  });

  test('SUPER_ADMIN holds every permission', () => {
    expect(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN]).toEqual(Object.values(PERMISSIONS));
  });

  test('INVESTIGATION_OFFICER is an investigator, never a closer/assigner', () => {
    const perms = ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER];
    expect(perms).toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_ASSIGN);
    expect(perms).not.toContain(PERMISSIONS.CASES_PRIORITY);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
    expect(perms).not.toContain(PERMISSIONS.CASES_SENSITIVITY);
    // ...but may request forensic / court / legal review for their own cases.
    expect(perms).toContain(PERMISSIONS.FORENSIC_REQUEST_CREATE);
    expect(perms).toContain(PERMISSIONS.FORENSIC_REQUEST_ASSIGN);
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_REQUEST);
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_ASSIGN);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_REQUEST);
  });

  test('SENIOR_OFFICER may assign/close but cannot archive', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SENIOR_OFFICER];
    expect(perms).toContain(PERMISSIONS.CASES_ASSIGN);
    expect(perms).toContain(PERMISSIONS.CASES_PRIORITY);
    expect(perms).toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
    expect(perms).toContain(PERMISSIONS.SENIOR_REVIEW_APPROVE);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_REQUEST);
    // Senior officer sees team emergency operational controls.
    expect(perms).toContain(PERMISSIONS.EMERGENCY_VIEW);
  });

  test('SUPER_OFFICER inherits senior authority plus forensic-request workflow and super review', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SUPER_OFFICER];
    expect(perms).toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).toContain(PERMISSIONS.FORENSIC_REQUEST_ASSIGN);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_APPROVE);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_SEND_BACK);
    expect(perms).toContain(PERMISSIONS.SUPER_REVIEW_REJECT);
    expect(perms).toContain(PERMISSIONS.EVIDENCE_SEAL);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
  });

  test('FORENSIC_OFFICER examines assigned work only', () => {
    const perms = ROLE_PERMISSIONS[ROLES.FORENSIC_OFFICER];
    expect(perms).toContain(PERMISSIONS.FORENSIC_REQUEST_VIEW);
    expect(perms).toContain(PERMISSIONS.FORENSIC_REQUEST_WORK);
    expect(perms).not.toContain(PERMISSIONS.FORENSIC_REQUEST_CREATE);
    expect(perms).not.toContain(PERMISSIONS.FORENSIC_REQUEST_ASSIGN);
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_APPROVE);
  });

  test('LEGAL_OFFICER reviews and requests court review; no case status authority', () => {
    const perms = ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER];
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_APPROVE);
    expect(perms).toContain(PERMISSIONS.LEGAL_REVIEW_REJECT);
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_REQUEST);
    expect(perms).toContain(PERMISSIONS.COURT_REVIEW_ASSIGN);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
  });

  test('COURT_USER is a controlled, assignment-scoped court-side role', () => {
    const perms = ROLE_PERMISSIONS[ROLES.COURT_USER];
    expect(perms).toEqual([PERMISSIONS.CASES_VIEW, PERMISSIONS.DOCUMENTS_VIEW, PERMISSIONS.DOCUMENTS_DOWNLOAD, PERMISSIONS.WORKFLOW_VIEW, PERMISSIONS.COURT_REVIEW_VIEW, PERMISSIONS.COURT_REVIEW_RESPOND]);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
  });

  test('AUDITOR is strictly read-only across the investigation surface', () => {
    const perms = ROLE_PERMISSIONS[ROLES.AUDITOR];
    expect(perms).toContain(PERMISSIONS.AUDIT_VIEW);
    expect(perms).toContain(PERMISSIONS.CASES_VIEW);
    expect(perms).toContain(PERMISSIONS.DOCUMENTS_VIEW);
    expect(perms).toContain(PERMISSIONS.WORKFLOW_VIEW);
    expect(perms).toContain(PERMISSIONS.EVIDENCE_VIEW);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_CLOSE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ARCHIVE);
    expect(perms).not.toContain(PERMISSIONS.CASES_ASSIGN);
  });

  test('SAFETY_RESPONDER is emergency-scoped, no investigation write authority', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SAFETY_RESPONDER];
    expect(perms).toContain(PERMISSIONS.SAFETY_RESPOND);
    expect(perms).toContain(PERMISSIONS.EMERGENCY_RESPOND);
    expect(perms).toContain(PERMISSIONS.CASES_VIEW);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
    expect(perms).not.toContain(PERMISSIONS.CASES_ASSIGN);
  });

  test('WOMEN_USER is survivor-scoped, no investigation authority', () => {
    const perms = ROLE_PERMISSIONS[ROLES.WOMEN_USER];
    expect(perms).toContain(PERMISSIONS.EMERGENCY_TRIGGER);
    expect(perms).toContain(PERMISSIONS.JOURNEY_TRACK);
    expect(perms).toContain(PERMISSIONS.EMERGENCY_CONTACTS_MANAGE);
    expect(perms).not.toContain(PERMISSIONS.CASES_CREATE);
    expect(perms).not.toContain(PERMISSIONS.CASES_STATUS);
  });

  test('READ_ONLY_OFFICER literally cannot modify anything', () => {
    const perms = ROLE_PERMISSIONS[ROLES.READ_ONLY_OFFICER];
    expect(perms).toEqual([
      PERMISSIONS.CASES_VIEW,
      PERMISSIONS.DOCUMENTS_VIEW,
      PERMISSIONS.WORKFLOW_VIEW,
      PERMISSIONS.EVIDENCE_VIEW,
    ]);
    const writePerms = ROLE_PERMISSIONS[ROLES.READ_ONLY_OFFICER].filter((p) => /create|update|delete|close|archive|assign|status|approve|reject|verify|change/i.test(p));
    expect(writePerms).toEqual([]);
  });

  test('approve/reject (final decision) authority is restricted to admin + senior chain', () => {
    const allowed = [ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER];
    expect(AUTHORITY_TRANSITIONS[CASE_STATUSES.APPROVED]).toEqual(allowed);
    expect(AUTHORITY_TRANSITIONS[CASE_STATUSES.REJECTED]).toEqual(allowed);
  });

  test('every role has an explicit clearance mapping', () => {
    for (const role of Object.keys(ROLES)) {
      expect(CLEARANCE_BY_ROLE[role]).toBeDefined();
      expect(CLEARANCE_BY_ROLE[role]).toBeGreaterThanOrEqual(0);
    }
  });

  test('ROLE_HIERARCHY keeps SUPER_ADMIN and SUPER_OFFICER distinct levels', () => {
    expect(ROLE_HIERARCHY[ROLES.SUPER_ADMIN]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.SUPER_OFFICER]);
    expect(ROLE_HIERARCHY[ROLES.SUPER_OFFICER]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.SENIOR_OFFICER]);
    expect(ROLE_HIERARCHY[ROLES.SENIOR_OFFICER]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.INVESTIGATION_OFFICER]);
    // Non-officer/read roles sit at the bottom.
    expect(ROLE_HIERARCHY[ROLES.WOMEN_USER]).toBeLessThanOrEqual(ROLE_HIERARCHY[ROLES.INVESTIGATION_OFFICER]);
    expect(ROLE_HIERARCHY[ROLES.READ_ONLY_OFFICER]).toBeLessThanOrEqual(ROLE_HIERARCHY[ROLES.INVESTIGATION_OFFICER]);
  });
});

describe('Part 10 — rbac.preventSelfModification (ObjectId normalization)', () => {
  const { preventSelfModification } = require('../src/middleware/rbac');

  const mockRes = () => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
    };
    return res;
  };

  const objectId = (hex) => ({ toString: () => hex, _bsontype: 'ObjectID' });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('blocks self role change when req.params.id is a string and req.user.id is an ObjectId', () => {
    const req = { user: { id: objectId('64ab1234567890abcdef0001'), role: 'INVESTIGATION_OFFICER' }, params: { id: '64ab1234567890abcdef0001' }, body: { role: 'SUPER_ADMIN' } };
    const res = mockRes();
    const next = jest.fn();
    preventSelfModification(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks self isActive change under the same ObjectId/string mismatch', () => {
    const req = { user: { id: objectId('64ab1234567890abcdef0002'), role: 'SENIOR_OFFICER' }, params: { id: '64ab1234567890abcdef0002' }, body: { isActive: false } };
    const res = mockRes();
    const next = jest.fn();
    preventSelfModification(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('still allows editing ANOTHER user even with ObjectId ids', () => {
    const req = { user: { id: objectId('64ab1234567890abcdef0001') }, params: { id: '64ab9876543210fedcba9999' }, body: { role: 'SENIOR_OFFICER' } };
    const res = mockRes();
    const next = jest.fn();
    preventSelfModification(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(403);
  });

  test('does not audit-denial or throw for a benign self name update', () => {
    const req = { user: { id: objectId('64ab1234567890abcdef0001') }, params: { id: '64ab1234567890abcdef0001' }, body: { name: 'New Name' } };
    const res = mockRes();
    const next = jest.fn();
    preventSelfModification(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe('Part 10 — GET /users/assignable route contract (dashboard assignment fix)', () => {
  const request = require('supertest');
  const jwt = require('jsonwebtoken');
  const mongoose = require('mongoose');
  const User = require('../src/models/User');
  let app;

  const dirUser = (overrides = {}) => ({
    _id: overrides._id || 'u-officer-1',
    name: 'Officer One',
    email: 'officer1@capstone.com',
    role: ROLES.INVESTIGATION_OFFICER,
    department: 'CID',
    isActive: true,
    ...overrides,
  });

  const authed = (role) => {
    const token = jwt.sign({ id: `user-${role}` }, process.env.JWT_SECRET, { algorithm: 'HS256' });
    User.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: `user-${role}`,
        name: role,
        email: 'user@capstone.com',
        role,
        permissions: ROLE_PERMISSIONS[role] || [],
        isActive: true,
      }),
    });
    return token;
  };

  const stubAssignableDirectory = () => {
    const directory = [
      dirUser({ _id: 'u-senior', role: ROLES.SENIOR_OFFICER }),
      dirUser({ _id: 'u-super', role: ROLES.SUPER_OFFICER }),
      dirUser({ _id: 'u-forensic', role: ROLES.FORENSIC_OFFICER }),
      dirUser({ _id: 'u-legal', role: ROLES.LEGAL_OFFICER }),
      dirUser({ _id: 'u-court', role: ROLES.COURT_USER }),
      // Would-be rows the DB query must exclude: inactive + non-assignable roles.
      dirUser({ _id: 'u-inactive', role: ROLES.INVESTIGATION_OFFICER, isActive: false }),
      dirUser({ _id: 'u-women', role: ROLES.WOMEN_USER }),
    ];
    // Fakes the assignable-user query server-side (role $in + isActive), so the
    // payload provably only contains active, assignable functional roles.
    User.find.mockImplementation((query = {}) => {
      const roleIn = Array.isArray(query.role && query.role.$in) ? query.role.$in : [];
      const rows = directory.filter((u) => roleIn.includes(u.role) && u.isActive === true);
      // Mongoose-style chain so `.sort({ name: 1 })` resolves to the array itself.
      ['select', 'lean', 'populate', 'sort', 'skip', 'limit', 'catch'].forEach((m) => {
        Object.defineProperty(rows, m, { value: jest.fn(() => rows), writable: true, configurable: true });
      });
      return rows;
    });
    return directory;
  };

  beforeAll(() => {
    app = require('../src/app');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReset();
    User.find.mockReset();
    User.countDocuments = jest.fn((query) => Promise.resolve(1));
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  test('assignable roles directory is available to assigning officers (200)', async () => {
    const directory = stubAssignableDirectory();
    const token = authed(ROLES.SENIOR_OFFICER);
    const res = await request(app).get('/api/v1/users/assignable').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.users).toHaveLength(5);
    // Service intentionally filters to active, assignable functional roles.
    expect(res.body.data.users.every((u) => ASSIGNABLE_ROLES.includes(u.role))).toBe(true);
    expect(res.body.data.users.every((u) => u.role !== ROLES.WOMEN_USER)).toBe(true);
    // Minimal lean projection — no credentials/permissions/profile data.
    res.body.data.users.forEach((u) => {
      expect(Object.keys(u).sort()).toEqual(['_id', 'department', 'email', 'name', 'role']);
    });
    // DB-level scoping: the service restricts the query to assignable roles + active.
    expect(User.find).toHaveBeenCalledWith({
      role: { $in: expect.arrayContaining(ASSIGNABLE_ROLES) },
      isActive: true,
    });
    // Payload only ever references the mocked/returned directory subset.
    expect(res.body.data.users.map((u) => u._id)).toEqual(
      directory.filter((u) => u.isActive && ASSIGNABLE_ROLES.includes(u.role)).map((u) => u._id)
    );
  });

  test.each([
    ['SENIOR_OFFICER', true],
    ['SUPER_OFFICER', true],
    ['INVESTIGATION_OFFICER', true],
    ['LEGAL_OFFICER', true],
    ['SUPER_ADMIN', true],
    ['FORENSIC_OFFICER', false],
    ['COURT_USER', false],
    ['AUDITOR', false],
    ['SAFETY_RESPONDER', false],
    ['WOMEN_USER', false],
    ['READ_ONLY_OFFICER', false],
  ])('%s → %s', async (role, allowed) => {
    stubAssignableDirectory();
    const token = authed(role);
    const res = await request(app).get('/api/v1/users/assignable').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(allowed ? 200 : 403);
    expect(res.body.success).toBe(allowed ? true : false);
  });

  test('the users directory itself stays SUPER_ADMIN-only (users.view)', async () => {
    const token = authed(ROLES.SENIOR_OFFICER);
    const res = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/Insufficient permissions/i);
  });

  test('SUPER_ADMIN can still read the full users directory', async () => {
    const list = [
      Object.assign(dirUser(), { toSafeObject: jest.fn(() => ({ _id: 'u-officer-1', name: 'Officer One', email: 'officer1@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true })) }),
    ];
    const chained = list;
    ['select', 'lean', 'populate', 'sort', 'skip', 'limit'].forEach((m) => {
      Object.defineProperty(chained, m, { value: jest.fn(() => chained), writable: true, configurable: true });
    });
    User.find.mockReturnValue(chained);
    const token = authed(ROLES.SUPER_ADMIN);
    const res = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.users.length).toBe(1);
  });

  test('unauthenticated request to /users/assignable → 401', async () => {
    const res = await request(app).get('/api/v1/users/assignable');
    expect(res.status).toBe(401);
  });
});

describe('Part 10 — separation of duties: generic status-path approve/reject', () => {
  let seq = 0;
  let allCases = [];

  const Case = require('../src/models/Case');
  const CaseCounter = require('../src/models/CaseCounter');
  const User = require('../src/models/User');
  const AuditLog = require('../src/models/AuditLog');
  const Document = require('../src/models/Document');
  const Evidence = require('../src/models/Evidence');
  const ForensicExaminationRequest = require('../src/models/ForensicExaminationRequest');
  const caseService = require('../src/services/case.service');

  const users = {
    sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, isActive: true, department: 'HQ' },
    senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, isActive: true, department: 'CID' },
    senior2: { _id: 'u-senior2', name: 'Second Senior', email: 'senior2@capstone.com', role: ROLES.SENIOR_OFFICER, isActive: true, department: 'CID' },
    supero: { _id: 'u-super', name: 'Super Officer', email: 'super@capstone.com', role: ROLES.SUPER_OFFICER, isActive: true, department: 'HQ' },
    officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, isActive: true, department: 'CID' },
  };

  function asChain(value) {
    if (!value || typeof value !== 'object') return value;
    ['select', 'lean', 'populate', 'sort', 'skip', 'limit', 'catch'].forEach((m) => {
      Object.defineProperty(value, m, { value: jest.fn(() => value), writable: true, configurable: true });
    });
    return value;
  }

  function mockCaseDoc(overrides = {}) {
    const doc = {
      _id: overrides._id || `case-${++seq}`,
      caseNumber: 'CASE-2026-000001',
      title: 'Test Case',
      description: 'A test case description',
      type: 'CRIMINAL_INVESTIGATION',
      category: null,
      status: CASE_STATUSES.DRAFT,
      priority: 'MEDIUM',
      sensitivity: 'NORMAL',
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
      investigationReport: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      save: jest.fn().mockResolvedValue(true),
    };
    return { ...doc, ...overrides };
  }

  const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
  const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
  const senior2 = () => ({ id: users.senior2._id, role: ROLES.SENIOR_OFFICER, email: users.senior2.email, permissions: [] });
  const supero = () => ({ id: users.supero._id, role: ROLES.SUPER_OFFICER, email: users.supero.email, permissions: [] });
  const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });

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

  beforeEach(() => {
    jest.clearAllMocks();
    seq = 0;
    allCases = [
      // Case a creator is officer (existing precedent): senior (non-creator)
      // retains the authority to approve.
      mockCaseDoc({ _id: 'case-a', caseNumber: 'CASE-2026-000001', status: CASE_STATUSES.PENDING_REVIEW, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }] }),
      // Created AND submitted by the same senior: self-approval must be blocked.
      mockCaseDoc({ _id: 'case-self-senior', caseNumber: 'CASE-2026-000002', status: CASE_STATUSES.PENDING_REVIEW, createdBy: users.senior._id, investigationReport: { submittedBy: users.senior._id, summary: 'investigation complete' } }),
      // Created by a different officer but SUBMITTED by this senior: block via submitter.
      mockCaseDoc({ _id: 'case-submitter-senior', caseNumber: 'CASE-2026-000003', status: CASE_STATUSES.PENDING_REVIEW, createdBy: users.officer._id, investigationReport: { submittedBy: users.senior._id, summary: 'investigation complete' } }),
      // SUPER_ADMIN exempt (platform administration).
      mockCaseDoc({ _id: 'case-self-admin', caseNumber: 'CASE-2026-000004', status: CASE_STATUSES.PENDING_REVIEW, createdBy: users.sa._id, investigationReport: { submittedBy: users.sa._id, summary: 'investigation complete' } }),
    ];

    Case.findById = jest.fn((id) => {
      const found = allCases.find((c) => c._id === id) || null;
      return asChain(found);
    });
    Case.find = jest.fn(() => asChain(allCases));
    Case.findOne = jest.fn(() => ({ select: jest.fn(() => Promise.resolve(null)) }));
    Case.countDocuments = jest.fn((query = {}) => Promise.resolve(allCases.filter((c) => (query.status ? c.status === query.status : true)).length));
    Case.create = jest.fn((data) => {
      const doc = mockCaseDoc({ ...data, _id: `case-new-${++seq}` });
      allCases.push(doc);
      return Promise.resolve(doc);
    });
    CaseCounter.findOneAndUpdate = jest.fn(() => ({ seq: 7 }));
    User.findById = jest.fn((id) => asChain(Object.values(users).find((u) => String(u._id) === String(id)) || null));
    User.find = jest.fn((query) => {
      if (!query || !query.role || !query.role.$in) return asChain([]);
      return asChain(Object.values(users).filter((u) => query.role.$in.includes(u.role) && (!(query.isActive === false) && u.isActive !== false || u.isActive === true)));
    });
    AuditLog.find = jest.fn(() => asChain([]));
    Document.find = jest.fn(() => asChain([]));
    Document.findById = jest.fn();
    Document.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
    Document.countDocuments = jest.fn(() => Promise.resolve(0));
    Evidence.find = jest.fn(() => asChain([]));
    Evidence.findById = jest.fn();
    Evidence.updateMany = jest.fn(() => ({ exec: jest.fn().mockResolvedValue(true) }));
    Evidence.countDocuments = jest.fn(() => Promise.resolve(0));
    ForensicExaminationRequest.findOne = jest.fn().mockResolvedValue(null);
    ForensicExaminationRequest.find = jest.fn().mockResolvedValue([]);
    ForensicExaminationRequest.findById = jest.fn();
    ForensicExaminationRequest.countDocuments = jest.fn(() => Promise.resolve(0));
  });

  test('a senior cannot self-approve a case they created (generic status path)', async () => {
    const req = createMockReq(senior());
    await expect(
      caseService.updateCase('case-self-senior', { status: CASE_STATUSES.APPROVED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403, message: /cannot approve or reject/i });
    const doc = allCases.find((c) => c._id === 'case-self-senior');
    expect(doc.status).toBe(CASE_STATUSES.PENDING_REVIEW);
  });

  test('a senior cannot self-approve a case whose investigation they SUBMITTED', async () => {
    const req = createMockReq(senior());
    await expect(
      caseService.updateCase('case-submitter-senior', { status: CASE_STATUSES.APPROVED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403, message: /cannot approve or reject/i });
  });

  test('self-rejection via the generic status path is blocked the same way', async () => {
    const req = createMockReq(senior());
    await expect(
      caseService.updateCase('case-self-senior', { status: CASE_STATUSES.REJECTED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('a different senior officer (non-creator, non-submitter) may still approve', async () => {
    const req = createMockReq(senior2());
    const result = await caseService.updateCase('case-submitter-senior', { status: CASE_STATUSES.APPROVED }, req.user, req);
    expect(result.status).toBe(CASE_STATUSES.APPROVED);
  });

  test('a super officer (non-creator, non-submitter) may approve', async () => {
    const req = createMockReq(supero());
    const result = await caseService.updateCase('case-self-senior', { status: CASE_STATUSES.APPROVED }, req.user, req);
    expect(result.status).toBe(CASE_STATUSES.APPROVED);
  });

  test('SUPER_ADMIN remains exempt from the self-approval SoD guard', async () => {
    const req = createMockReq(admin());
    const result = await caseService.updateCase('case-self-admin', { status: CASE_STATUSES.APPROVED }, req.user, req);
    expect(result.status).toBe(CASE_STATUSES.APPROVED);
  });

  test('authority gate still precedes SoD: an IO can never reach the approval decision', async () => {
    const req = createMockReq(officer());
    await expect(
      caseService.updateCase('case-a', { status: CASE_STATUSES.APPROVED }, req.user, req)
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.log).not.toHaveBeenCalledWith(expect.objectContaining({}), undefined, 'Case', 'case-a', expect.anything(), req);
  });
});

describe('Part 10 — AI indexing is authorization-scoped (indexDocument / indexCase)', () => {
  const aiController = require('../src/controllers/ai.controller');
  const searchService = require('../src/services/search.service');
  const documentService = require('../src/services/document.service');
  const caseAccess = require('../src/utils/caseAccess');
  const Case = require('../src/models/Case');

  const adminUser = { id: 'u-sa', role: ROLES.SUPER_ADMIN, email: 'admin@capstone.com' };
  const officerUser = { id: 'u-off', role: ROLES.INVESTIGATION_OFFICER, email: 'officer@capstone.com', permissions: [] };

  function mockRes() {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      locals: {},
    };
    return res;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(searchService, 'indexDocument').mockResolvedValue(true);
    jest.spyOn(searchService, 'indexCase').mockResolvedValue(true);
  });

  test('rejects a request to index a document WITHOUT a document id', async () => {
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexDocument({ body: {}, user: adminUser }, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(searchService.indexDocument).not.toHaveBeenCalled();
  });

  test('rejects indexing a document the caller is not authorized to access', async () => {
    jest.spyOn(documentService, '_assertCanAccess').mockRejectedValue(Object.assign(new Error('Access denied'), { statusCode: 403 }));
    const req = { body: { documentId: 'doc-secret' }, user: officerUser };
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexDocument(req, res, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    expect(searchService.indexDocument).not.toHaveBeenCalled();
    expect(documentService._assertCanAccess).toHaveBeenCalledWith('doc-secret', officerUser, req, expect.stringMatching(/ai index/i));
  });

  test('indexes a document the caller IS authorized to access', async () => {
    const doc = { _id: 'doc-ok', title: 'FIR' };
    jest.spyOn(documentService, '_assertCanAccess').mockResolvedValue({ doc });
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexDocument({ body: { documentId: 'doc-ok' }, user: adminUser }, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(searchService.indexDocument).toHaveBeenCalledWith(doc);
  });

  test('404s when the target case does not exist', async () => {
    Case.findById.mockResolvedValue(null);
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexCase({ body: { caseId: 'case-missing' }, user: adminUser }, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(searchService.indexCase).not.toHaveBeenCalled();
  });

  test('rejects indexing a case the caller cannot view (assignment/sensitivity scoping)', async () => {
    const caseDoc = { _id: 'case-foreign', status: CASE_STATUSES.APPROVED, sensitivity: 'HIGHLY_CLASSIFIED' };
    Case.findById.mockResolvedValue(caseDoc);
    jest.spyOn(caseAccess, 'canViewCase').mockReturnValue(false);
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexCase({ body: { caseId: 'case-foreign' }, user: officerUser }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(searchService.indexCase).not.toHaveBeenCalled();
    expect(caseAccess.canViewCase).toHaveBeenCalledWith(officerUser, caseDoc);
  });

  test('indexes a case the caller CAN view', async () => {
    const caseDoc = { _id: 'case-mine', status: CASE_STATUSES.UNDER_INVESTIGATION, sensitivity: 'NORMAL' };
    Case.findById.mockResolvedValue(caseDoc);
    jest.spyOn(caseAccess, 'canViewCase').mockReturnValue(true);
    const res = mockRes();
    const next = jest.fn();
    await aiController.indexCase({ body: { caseId: 'case-mine' }, user: officerUser }, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(searchService.indexCase).toHaveBeenCalledWith(caseDoc);
  });
});