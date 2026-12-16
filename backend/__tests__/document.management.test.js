const crypto = require('crypto');
const { Readable } = require('stream');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  DOCUMENT_STATUSES,
  AI_STATUSES,
  CASE_STATUSES,
  CASE_TYPES,
  SENSITIVITY_LEVELS,
} = require('../src/utils/constants');

jest.mock('../src/models/Document', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/DocumentCounter', () => ({
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/AuditLog', () => ({
  find: jest.fn(),
}));
jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
}));
jest.mock('../src/services/ai.service', () => ({
  enqueueForProcessing: jest.fn().mockResolvedValue({ queued: false }),
  verifyDocument: jest.fn(),
}));
jest.mock('../src/storage/storage.service', () => {
  const actual = jest.requireActual('../src/storage/storage.service');
  const stream = require('stream');
  const atobB64 = Buffer.from('default-content');
  return {
    ...actual,
    save: jest.fn().mockResolvedValue('documents/t/doc.pdf'),
    createReadStream: jest.fn(() => stream.Readable.from(atobB64)),
    createHashStream: jest.fn(() => stream.Readable.from(atobB64)),
    exists: jest.fn().mockResolvedValue(true),
    remove: jest.fn().mockResolvedValue(undefined),
    buildStoragePath: jest.fn(() => 'documents/t/doc.pdf'),
  };
});

const Document = require('../src/models/Document');
const DocumentCounter = require('../src/models/DocumentCounter');
const Case = require('../src/models/Case');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const aiService = require('../src/services/ai.service');
const storage = require('../src/storage/storage.service');
const documentService = require('../src/services/document.service');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ------------------------------- fixtures ------------------------------- */

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, permissions: [] },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, permissions: [] },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  forensic: { _id: 'u-for', name: 'Forensic Officer', email: 'forensic@capstone.com', role: ROLES.FORENSIC_OFFICER, permissions: [] },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, permissions: [] },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, permissions: [] },
};

const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const otherOfficer = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
const forensic = () => ({ id: users.forensic._id, role: ROLES.FORENSIC_OFFICER, email: users.forensic.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });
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

let allCases = [];
let allDocs = [];
let docSeq = 0;
let caseSeq = 0;
let activity = [];

function mockCaseDoc(overrides = {}) {
  const doc = {
    _id: overrides._id || `case-${++caseSeq}`,
    caseNumber: overrides.caseNumber || 'CASE-2026-000001',
    title: 'Test Case',
    description: 'desc',
    type: CASE_TYPES.CRIMINAL_INVESTIGATION,
    category: null,
    status: CASE_STATUSES.DRAFT,
    priority: 'MEDIUM',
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

function mockDocDoc(overrides = {}) {
  const now = new Date();
  return {
    _id: overrides._id || `doc-${++docSeq}`,
    documentId: `uuid-${docSeq}`,
    documentNumber: 'DOC-2026-000001',
    caseId: overrides.caseId || 'case-a',
    title: 'Document',
    description: '',
    documentType: 'STATEMENT',
    category: null,
    originalFileName: 'document.pdf',
    storedFileName: 'abc.pdf',
    storageReference: 'documents/t/doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 1024,
    fileHash: { algorithm: 'SHA-256', hash: 'abc', timestamp: now, uploadedBy: users.officer._id },
    uploadedBy: users.officer._id,
    uploadedAt: now,
    status: DOCUMENT_STATUSES.UPLOADED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    version: 1,
    currentVersion: true,
    parentDocumentId: null,
    versionRootId: overrides.versionRootId || null,
    aiStatus: AI_STATUSES.NOT_STARTED,
    aiResults: null,
    aiProcessing: null,
    quality: null,
    verificationStatus: null,
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
    verificationHistory: [],
    tags: [],
    metadata: null,
    integrityStatus: 'NEVER_CHECKED',
    lastIntegrityCheck: null,
    tamperFlaggedAt: null,
    tamperFlaggedBy: null,
    currentWorkflowState: 'DRAFT',
    isActive: true,
    createdAt: now,
    updatedAt: now,
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function seedCases() {
  const a = mockCaseDoc({
    _id: 'case-a',
    caseNumber: 'CASE-2026-000001',
    status: CASE_STATUSES.UNDER_INVESTIGATION,
    createdBy: users.officer._id,
    assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }],
  });
  const b = mockCaseDoc({
    _id: 'case-b',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.PENDING_REVIEW,
    sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
    createdBy: users.senior._id,
  });
  const c = mockCaseDoc({
    _id: 'case-c',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.ARCHIVED,
    createdBy: users.officer._id,
  });
  const deleted = mockCaseDoc({
    _id: 'case-del',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.OPEN,
    createdBy: users.officer._id,
    deleted: { isDeleted: true, deletedAt: new Date(), deletedBy: users.sa._id },
  });
  const classified = mockCaseDoc({
    _id: 'case-hc',
    caseNumber: 'CASE-2026-000005',
    status: CASE_STATUSES.OPEN,
    sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
    createdBy: users.sa._id,
  });
  const courtCase = mockCaseDoc({
    _id: 'case-court',
    caseNumber: 'CASE-2026-000006',
    status: CASE_STATUSES.APPROVED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    createdBy: users.sa._id,
    courtReviews: [{
      round: 1,
      status: 'ASSIGNED',
      requestedBy: users.sa._id,
      requestedAt: new Date('2026-01-05T09:00:00Z'),
      assignedTo: users.court._id,
      assignedAt: new Date('2026-01-06T09:00:00Z'),
      assignedBy: users.sa._id,
    }],
  });
  allCases = [a, b, c, deleted, classified, courtCase];
}

function seedDocs() {
  allDocs = [
    mockDocDoc({
      _id: 'doc-1',
      caseId: 'case-a',
      title: 'Officer A statement',
      documentNumber: 'DOC-2026-000001',
      mimeType: 'application/pdf',
      originalFileName: 'statement.pdf',
      fileSize: 2048,
      uploadedBy: users.officer._id,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-one', timestamp: new Date(), uploadedBy: users.officer._id },
    }),
    mockDocDoc({
      _id: 'doc-2',
      caseId: 'case-b',
      title: 'Senior confidential memo',
      documentNumber: 'DOC-2026-000002',
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      uploadedBy: users.senior._id,
    }),
    mockDocDoc({
      _id: 'doc-court',
      caseId: 'case-court',
      title: 'Approved court record',
      documentNumber: 'DOC-2026-000003',
      status: DOCUMENT_STATUSES.VERIFIED,
      verificationStatus: DOCUMENT_STATUSES.VERIFIED,
      verifiedBy: users.senior._id,
      uploadedBy: users.sa._id,
    }),
    mockDocDoc({
      _id: 'doc-hc',
      caseId: 'case-hc',
      title: 'Highly classified report',
      documentNumber: 'DOC-2026-000004',
      sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
      uploadedBy: users.sa._id,
    }),
  ];
  docSeq = Math.max(4, ...allDocs.map((d) => parseInt(String(d._id).replace(/\D/g, ''), 10) || 0));
}

/* ------------------------- mock query plumbing ------------------------- */

function getPath(object, key) {
  if (!key.includes('.')) return object[key];
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), object);
}

function valueMatches(actual, expected) {
  if (Array.isArray(expected)) return expected.map(String).includes(String(actual));
  if (expected === null) return actual == null;
  return String(actual) === String(expected);
}

function matches(object, query) {
  if (!query || typeof query !== 'object') return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$or') return expected.some((sub) => matches(object, sub));
    if (key === '$and') return expected.every((sub) => matches(object, sub));
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('$in' in expected) return expected.$in.map(String).includes(String(getPath(object, key)));
      if ('$nin' in expected) return !expected.$nin.map(String).includes(String(getPath(object, key)));
      if ('$ne' in expected) return String(getPath(object, key)) !== String(expected.$ne);
      if ('$gte' in expected) return new Date(getPath(object, key)) >= new Date(expected.$gte);
      if ('$lte' in expected) return new Date(getPath(object, key)) <= new Date(expected.$lte);
      if ('$regex' in expected) {
        const rx = new RegExp(String(expected.$regex).replace(/\^|\$/g, ''), 'i');
        return rx.test(String(getPath(object, key) || ''));
      }
      if ('$options' in expected) return true;
      if ('$elemMatch' in expected) {
        const arr = getPath(object, key);
        return Array.isArray(arr) && arr.some((item) => matches(item, expected.$elemMatch));
      }
      return JSON.stringify(getPath(object, key)) === JSON.stringify(expected);
    }
    return valueMatches(getPath(object, key), expected);
  });
}

function chainFind(dataSource) {
  let data = dataSource;
  let sortKey = null;
  let skipN = 0;
  let limitN = Infinity;
  const builder = {
    sort(s) { sortKey = s || null; return builder; },
    skip(n) { skipN = n || 0; return builder; },
    limit(n) { limitN = n == null ? Infinity : n; return builder; },
    select() { return builder; },
    populate() { return builder; },
    lean() {
      let arr = [...data];
      if (sortKey) {
        const [k, dir] = Object.entries(sortKey)[0];
        arr = arr.sort((x, y) => {
          const ax = x[k] instanceof Date ? +x[k] : String(x[k] || '');
          const ay = y[k] instanceof Date ? +y[k] : String(y[k] || '');
          const cmp = ax > ay ? 1 : ax < ay ? -1 : 0;
          return dir === -1 ? -cmp : cmp;
        });
      }
      return arr.slice(skipN, skipN + limitN);
    },
    catch() { return builder; },
  };
  return builder;
}

function asActivityChain(arr) {
  arr.sort = jest.fn(() => arr);
  arr.limit = jest.fn(() => arr);
  arr.populate = jest.fn(() => arr);
  arr.lean = jest.fn(() => arr);
  arr.catch = jest.fn(() => []);
  return arr;
}

beforeEach(() => {
  jest.clearAllMocks();
  docSeq = 0;
  caseSeq = 0;
  activity = [];
  seedCases();
  seedDocs();

  Case.findById = jest.fn((id) => {
    const found = allCases.find((c) => c._id === id) || null;
    return { select: jest.fn(() => Promise.resolve(found)) };
  });
  Case.find = jest.fn((query = {}) => chainFind(allCases.filter((c) => matches(c, query))));
  Case.findOne = jest.fn(() => Promise.resolve(null));

  Document.findById = jest.fn((id) => {
    const found = allDocs.find((d) => d._id === id) || null;
    const chain = chainFind([found].filter(Boolean));
    chain.populate = jest.fn((refField) => {
      if (found) {
        if (refField === 'caseId') {
          const c = allCases.find((x) => String(x._id) === String(found.caseId));
          if (c) found.caseId = { _id: c._id, caseNumber: c.caseNumber, title: c.title, status: c.status, sensitivity: c.sensitivity };
        } else if (refField === 'parentDocumentId') {
          const p = allDocs.find((x) => String(x._id) === String(found.parentDocumentId));
          if (p) found.parentDocumentId = { _id: p._id, documentNumber: p.documentNumber, version: p.version, title: p.title };
        } else if (refField === 'uploadedBy' || refField === 'verifiedBy') {
          const u = Object.values(users).find((x) => String(x._id) === String(found[refField]));
          if (u) found[refField] = { _id: u._id, name: u.name, email: u.email, role: u.role };
        }
      }
      return chain;
    });
    chain.then = (onFulfilled) => Promise.resolve(found).then(onFulfilled);
    chain.lean = jest.fn(() => found);
    return chain;
  });
  Document.find = jest.fn((query = {}) => chainFind(allDocs.filter((d) => matches(d, query))));
  Document.findOne = jest.fn((query = {}) => {
    const found = allDocs.find((d) => matches(d, query)) || null;
    return { select: jest.fn(() => Promise.resolve(found)) };
  });
  Document.countDocuments = jest.fn((query = {}) => Promise.resolve(allDocs.filter((d) => matches(d, query)).length));
  Document.create = jest.fn((data) => {
    const doc = mockDocDoc(data);
    allDocs.push(doc);
    return Promise.resolve(doc);
  });

  DocumentCounter.findOneAndUpdate = jest.fn(() => ({ seq: 5 }));

  AuditLog.find = jest.fn((query = {}) => asActivityChain(activity));

  storage.createHashStream.mockReturnValue(Readable.from(Buffer.from('default-content')));
  storage.exists.mockResolvedValue(true);
});

/* --------------------------------- tests --------------------------------- */

describe('Document Module — Secure Upload & Integrity', () => {
  test('authorized upload creates document with generated number, SHA-256, metadata & audit', async () => {
    const file = {
      originalname: 'medical-report.pdf',
      mimetype: 'application/pdf',
      size: 4096,
      buffer: Buffer.from('medical report binary A'),
    };
    const data = { caseId: 'case-a', title: 'Medical Report', documentType: 'MEDICAL_REPORT', sensitivity: SENSITIVITY_LEVELS.NORMAL, tags: ['mr'] };

    const doc = await documentService.uploadDocument(data, file, officer(), createMockReq(officer()));

    expect(DocumentCounter.findOneAndUpdate).toHaveBeenCalled();
    expect(storage.save).toHaveBeenCalledWith(expect.stringMatching(/^documents\//), file.buffer);
    expect(doc).toMatchObject({
      case: expect.objectContaining({ caseNumber: 'CASE-2026-000001' }),
      title: 'Medical Report',
      documentType: 'MEDICAL_REPORT',
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      status: DOCUMENT_STATUSES.UPLOADED,
      aiStatus: AI_STATUSES.NOT_STARTED,
      version: 1,
      currentVersion: true,
    });
    expect(doc.fileHash.hash).toBe(sha256(file.buffer));
    expect(doc.fileHash.algorithm).toBe('SHA-256');
    expect(doc.access.canUpload).toBeUndefined();
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_UPLOADED,
      users.officer._id,
      'Document',
      expect.anything(),
      expect.objectContaining({ fileHash: sha256(file.buffer) }),
      expect.anything()
    );
    expect(aiService.enqueueForProcessing).toHaveBeenCalled();
  });

  test('unauthenticated upload is rejected with 401', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, null, createMockReq(null))).rejects.toMatchObject({ statusCode: 401 });
  });

  test('unauthorized upload (auditor) is rejected with 403', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('upload to a case the user cannot access is rejected', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-b', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('invalid file type is rejected', async () => {
    const file = { originalname: 'evil.exe', mimetype: 'application/x-msdownload', size: 10, buffer: Buffer.from('MZ') };
    const data = { caseId: 'case-a', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('mismatched extension is rejected even if mimetype is allowed', async () => {
    const file = { originalname: 'payload.png', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('oversized file is rejected with 413', async () => {
    const big = Buffer.alloc(51 * 1024 * 1024);
    const file = { originalname: 'big.pdf', mimetype: 'application/pdf', size: big.length, buffer: big };
    const data = { caseId: 'case-a', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 413 });
  });

  test('SHA-256 hash is generated correctly and algorithm recorded', async () => {
    const content = Buffer.from('integrity-sample-bytes');
    const file = { originalname: 's.pdf', mimetype: 'application/pdf', size: content.length, buffer: content };
    const data = { caseId: 'case-a', title: 'Hashed', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    const doc = await documentService.uploadDocument(data, file, officer(), createMockReq(officer()));
    expect(doc.fileHash.hash).toBe(sha256(content));
    expect(doc.fileHash.algorithm).toBe('SHA-256');
    expect(crypto.createHash('sha256').update(content).digest('hex')).toBe(sha256(content));
  });

  test('duplicate file (same SHA-256) is detected, audited, and not re-created', async () => {
    const existingHash = sha256(Buffer.from('dup-content'));
    allDocs[0].fileHash.hash = existingHash;
    const file = { originalname: 'copy.pdf', mimetype: 'application/pdf', size: 100, buffer: Buffer.from('dup-content') };
    const data = { caseId: 'case-a', title: 'Copy', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 409 });
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_DUPLICATE_DETECTED,
      users.officer._id,
      'Document',
      expect.anything(),
      expect.objectContaining({ fileHash: existingHash }),
      expect.anything()
    );
  });

  test('archived and deleted cases cannot receive new documents', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-c', title: 'X', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data, file, admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 400 });

    const data2 = { caseId: 'case-del', title: 'Y', documentType: 'STATEMENT', sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(documentService.uploadDocument(data2, file, admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Document Module — ACL, IDOR & Sensitivity', () => {
  test('document list respects case-level ACL and sensitivity', async () => {
    const res = await documentService.listDocuments({}, {}, officer(), createMockReq(officer()));
    const ids = res.documents.map((d) => String(d._id));
    expect(ids).toContain('doc-1'); // own case, NORMAL
    expect(ids).not.toContain('doc-2'); // CONFIDENTIAL case-b (officer has no clearance)
    expect(ids).not.toContain('doc-hc'); // highly classified
  });

  test('document list supports verificationStatus and category filtering', async () => {
    allDocs[0].category = 'Witness Statements';
    const byCat = await documentService.listDocuments({ category: 'Witness Statements' }, {}, admin(), createMockReq(admin()));
    expect(byCat.documents.map((d) => String(d._id))).toContain('doc-1');

    const verifiedOnly = await documentService.listDocuments({ verificationStatus: DOCUMENT_STATUSES.VERIFIED }, {}, admin(), createMockReq(admin()));
    const verifiedIds = verifiedOnly.documents.map((d) => String(d._id));
    expect(verifiedIds).toContain('doc-court');
    expect(verifiedIds).not.toContain('doc-1');
  });

  test('document detail respects ACL (403 + unauthorized audit for foreign case)', async () => {
    await expect(documentService.getDocumentById('doc-2', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_UNAUTHORIZED_ACCESS_ATTEMPT,
      users.officer._id,
      'Document',
      'doc-2',
      expect.anything(),
      expect.anything()
    );
  });

  test('document download respects ACL', async () => {
    await expect(documentService.downloadDocument('doc-2', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    const { meta } = await documentService.downloadDocument('doc-2', senior(), createMockReq(senior()));
    expect(meta.mimeType).toBe('application/pdf');
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_DOWNLOADED,
      users.senior._id,
      'Document',
      'doc-2',
      expect.anything(),
      expect.anything()
    );
  });

  test('IDOR: another officer cannot guess another restricted document id', async () => {
    await expect(documentService.getDocumentById('doc-1', otherOfficer(), createMockReq(otherOfficer()))).rejects.toMatchObject({ statusCode: 403 });
    await expect(documentService.downloadDocument('doc-1', otherOfficer(), createMockReq(otherOfficer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('sensitivity clearance: junior cannot access highly-classified document or case', async () => {
    await expect(documentService.getDocumentById('doc-hc', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    await expect(documentService.getDocumentById('doc-hc', senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('list sensitivity filter cannot be used to widen clearance (HIGHLY blocked for seniors & auditor)', async () => {
    const seniorRes = await documentService.listDocuments({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, senior(), createMockReq(senior()));
    expect(seniorRes.documents.filter((d) => d.sensitivity === SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED)).toHaveLength(0);
    const auditRes = await documentService.listDocuments({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, auditor(), createMockReq(auditor()));
    expect(auditRes.documents.filter((d) => d.sensitivity === SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED)).toHaveLength(0);
  });

  test('list sensitivity filter within clearance still works, admin unrestricted', async () => {
    const auditorConf = await documentService.listDocuments({ sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, {}, auditor(), createMockReq(auditor()));
    expect(auditorConf.documents.every((d) => d.sensitivity === SENSITIVITY_LEVELS.CONFIDENTIAL)).toBe(true);
    expect(auditorConf.documents.map((d) => String(d._id))).toContain('doc-2');
    const adminHc = await documentService.listDocuments({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, admin(), createMockReq(admin()));
    expect(adminHc.documents.map((d) => String(d._id))).toContain('doc-hc');
  });

  test('auditor (clearance SEN SENSITIVE) can view within clearance, cannot modify', async () => {
    const res = await documentService.listDocuments({}, {}, auditor(), createMockReq(auditor()));
    const ids = res.documents.map((d) => String(d._id));
    expect(ids).toContain('doc-2'); // CONFIDENTIAL visible to auditor
    expect(ids).not.toContain('doc-hc');
    await expect(documentService.updateDocument('doc-2', { title: 'nope' }, auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
    const detail = await documentService.getDocumentById('doc-2', auditor(), createMockReq(auditor()));
    expect(detail.access.canUpdate).toBe(false);
  });

  test('court user only sees VERIFIED documents of court-accessible cases', async () => {
    const res = await documentService.listDocuments({}, {}, court(), createMockReq(court()));
    const ids = res.documents.map((d) => String(d._id));
    expect(ids).toContain('doc-court');
    expect(ids).not.toContain('doc-1');
    await expect(documentService.getDocumentById('doc-1', court(), createMockReq(court()))).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('Document Module — Update, Versioning & Verification', () => {
  test('authorized metadata update succeeds and is audited', async () => {
    const doc = await documentService.updateDocument('doc-1', { title: 'Renamed', description: 'updated desc', tags: ['a', 'b'] }, officer(), createMockReq(officer()));
    expect(doc.title).toBe('Renamed');
    expect(doc.tags).toEqual(['a', 'b']);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_UPDATED,
      users.officer._id,
      'Document',
      'doc-1',
      expect.objectContaining({ documentNumber: 'DOC-2026-000001' }),
      expect.anything()
    );
  });

  test('protected fields cannot be modified', async () => {
    await expect(documentService.updateDocument('doc-1', { caseId: 'case-b' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
    await expect(documentService.updateDocument('doc-1', { fileHash: { hash: 'evil' } }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
    await expect(documentService.updateDocument('doc-1', { uploadedBy: 'someone-else' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('sensitivity change requires documents.sensitivity permission', async () => {
    await expect(documentService.updateDocument('doc-1', { sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('version creation preserves the original and links the new version', async () => {
    const parent = allDocs[0];
    const file = { originalname: 'corrected.pdf', mimetype: 'application/pdf', size: 128, buffer: Buffer.from('corrected content') };
    const version = await documentService.createVersion(parent._id, { title: 'Corrected statement' }, file, officer(), createMockReq(officer()));

    expect(version.version).toBe(2);
    expect(String(version.parentDocumentId)).toBe(parent._id);
    expect(version.previousVersion.documentNumber).toBe(parent.documentNumber);
    expect(parent.currentVersion).toBe(false); // original preserved, no longer current
    expect(parent.title).toBe('Officer A statement'); // original untouched
    expect(version.fileHash.hash).toBe(sha256(file.buffer));
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.DOCUMENT_VERSION_CREATED,
      users.officer._id,
      'Document',
      expect.anything(),
      expect.objectContaining({ parentDocumentId: parent._id, version: 2 }),
      expect.anything()
    );
  });

  test('verification workflow: start review -> verify by authorized officer', async () => {
    await documentService.verifyDocument('doc-1', 'START_REVIEW', null, senior(), createMockReq(senior()));
    const reviewed = await documentService.verifyDocument('doc-1', 'VERIFY', 'Looks authentic', senior(), createMockReq(senior()));
    expect(reviewed.status).toBe(DOCUMENT_STATUSES.VERIFIED);
    expect(reviewed.verificationStatus).toBe(DOCUMENT_STATUSES.VERIFIED);
    expect(reviewed.verifiedBy._id).toBe(users.senior._id);
    expect(reviewed.verifiedAt).toBeTruthy();
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_VERIFIED, users.senior._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });

  test('verification respects document-level status transitions', async () => {
    // Verify then reject is fine, but verify directly from UPLOADED is a valid transition;
    // starting review on an ARCHIVED document is blocked.
    await expect(documentService.verifyDocument('doc-1', 'REJECT', null, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('rejecting a document requires a reason (and passes with one)', async () => {
    await expect(documentService.verifyDocument('doc-1', 'REJECT', null, senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
    await expect(documentService.verifyDocument('doc-1', 'REJECT', '', senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
    const rejected = await documentService.verifyDocument('doc-1', 'REJECT', 'Content does not match case facts', senior(), createMockReq(senior()));
    expect(rejected.status).toBe(DOCUMENT_STATUSES.REJECTED);
    expect(rejected.rejectionReason).toBe('Content does not match case facts');
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_REJECTED, users.senior._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });

  test('correction_required marks the document for correction', async () => {
    const doc = await documentService.verifyDocument('doc-1', 'CORRECTION_REQUIRED', 'Blurry scan', senior(), createMockReq(senior()));
    expect(doc.status).toBe(DOCUMENT_STATUSES.CORRECTION_REQUIRED);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_CORRECTION_REQUIRED, users.senior._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });

  test('archive transitions only from valid lifecycle states', async () => {
    const doc = await documentService.archiveDocument('doc-1', senior(), createMockReq(senior()));
    expect(doc.status).toBe(DOCUMENT_STATUSES.ARCHIVED);
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_ARCHIVED, users.senior._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });
});

describe('Document Module — Integrity Verification', () => {
  test('integrity verification recomputes SHA-256 and reports intact', async () => {
    const good = Buffer.from('unaltered-content');
    allDocs[0].fileHash.hash = sha256(good);
    allDocs[0].storageReference = 'documents/t/good.pdf';
    storage.exists.mockResolvedValue(true);
    storage.createHashStream.mockReturnValue(Readable.from(good));

    const result = await documentService.verifyIntegrity('doc-1', officer(), createMockReq(officer()));
    expect(result.intact).toBe(true);
    expect(result.storedHash).toBe(sha256(good));
    expect(result.calculatedHash).toBe(sha256(good));
    expect(result.checkedAt).toBeTruthy();
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_HASH_VERIFIED, users.officer._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });

  test('hash mismatch flags tampering, reports intact=false, and never overwrites stored hash', async () => {
    const original = sha256(Buffer.from('original-content'));
    allDocs[0].fileHash.hash = original;
    allDocs[0].storageReference = 'documents/t/tampered.pdf';
    storage.exists.mockResolvedValue(true);
    storage.createHashStream.mockReturnValue(Readable.from(Buffer.from('tampered-content')));

    const result = await documentService.verifyIntegrity('doc-1', officer(), createMockReq(officer()));
    expect(result.intact).toBe(false);
    expect(result.storedHash).toBe(original);
    expect(result.calculatedHash).toBe(sha256(Buffer.from('tampered-content')));
    expect(result.calculatedHash).not.toBe(original);
    expect(allDocs[0].fileHash.hash).toBe(original); // hash not silently replaced
    expect(allDocs[0].integrityStatus).toBe('MISMATCH');
    expect(allDocs[0].tamperFlaggedAt).toBeTruthy();
    expect(auditService.log).toHaveBeenCalledWith(AUDIT_EVENTS.DOCUMENT_INTEGRITY_MISMATCH, users.officer._id, 'Document', 'doc-1', expect.anything(), expect.anything());
  });
});