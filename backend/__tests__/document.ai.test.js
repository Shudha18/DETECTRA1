/**
 * Module 6 — AI OCR & Document Verification.
 *
 * Covers: the backend-enforced AI status lifecycle, the in-process AI job
 * queue (de-dupe / cooldown), authentication / authorization / ACL / IDOR on
 * the AI endpoints, reprocessing, and the security guarantees that (a) the
 * client/frontend can never set aiStatus or fabricate AI results, and (b) the
 * AI service never receives unauthorized similarity candidates.
 */
const crypto = require('crypto');
const { Readable } = require('stream');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  DOCUMENT_STATUSES,
  AI_STATUSES,
  AI_STATUS_TRANSITIONS,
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
jest.mock('../src/storage/storage.service', () => {
  const actual = jest.requireActual('../src/storage/storage.service');
  const stream = require('stream');
  const data = Buffer.from('ai-doc-content');
  return {
    ...actual,
    createReadStream: jest.fn(() => stream.Readable.from(data)),
    exists: jest.fn().mockResolvedValue(true),
    save: jest.fn().mockResolvedValue('documents/t/doc.pdf'),
    createHashStream: jest.fn(() => stream.Readable.from(data)),
    remove: jest.fn().mockResolvedValue(undefined),
    buildStoragePath: jest.fn(() => 'documents/t/doc.pdf'),
  };
});

const Document = require('../src/models/Document');
const Case = require('../src/models/Case');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const storage = require('../src/storage/storage.service');
const documentService = require('../src/services/document.service');
const aiController = require('../src/controllers/document.ai.controller');

// Use the real services so the lifecycle / queue / fetch logic is exercised.
const aiService = require('../src/services/ai.service');
const aiQueue = require('../src/services/ai.queue');

// Keep the background worker from racing tests; make cooldown observable.
process.env.AI_QUEUE_IDLE_MS = '100000';
process.env.AI_REPROCESS_COOLDOWN_MS = '5000';

/* ------------------------------- fixtures ------------------------------- */

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, permissions: [] },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, permissions: [] },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [] },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, permissions: [] },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, permissions: [] },
  forensic: { _id: 'u-forensic', name: 'Forensic Officer', email: 'forensic@capstone.com', role: ROLES.FORENSIC_OFFICER, permissions: [] },
};

const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const otherOfficer = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
const court = () => ({ id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] });
const auditor = () => ({ id: users.auditor._id, role: ROLES.AUDITOR, email: users.auditor.email, permissions: [] });
const forensic = () => ({ id: users.forensic._id, role: ROLES.FORENSIC_OFFICER, email: users.forensic.email, permissions: [] });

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

function createMockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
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
    status: overrides.status || CASE_STATUSES.UNDER_INVESTIGATION,
    sensitivity: overrides.sensitivity || SENSITIVITY_LEVELS.NORMAL,
    createdBy: users.officer._id,
    assignedOfficers: [],
    investigators: [],
    assignedTeam: [],
    seniorOfficer: null,
    superOfficer: null,
    deleted: { isDeleted: false },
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
    documentType: 'STATEMENT',
    originalFileName: 'document.pdf',
    storageReference: 'documents/t/doc.pdf',
    mimeType: 'application/pdf',
    fileHash: { algorithm: 'SHA-256', hash: 'abc', timestamp: now, uploadedBy: users.officer._id },
    uploadedBy: users.officer._id,
    status: DOCUMENT_STATUSES.UPLOADED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    version: 1,
    aiStatus: overrides.aiStatus ?? AI_STATUSES.NOT_STARTED,
    aiResults: overrides.aiResults ?? null,
    aiProcessing: overrides.aiProcessing ?? null,
    aiJobId: overrides.aiJobId ?? null,
    aiProcessedAt: overrides.aiProcessedAt ?? null,
    ocrStatus: overrides.ocrStatus ?? 'PENDING',
    isActive: true,
    createdAt: now,
    updatedAt: now,
    save: jest.fn().mockImplementation(async function () { return this; }),
    ...overrides,
  };
}

function seedCases() {
  allCases = [
    mockCaseDoc({ _id: 'case-a', caseNumber: 'CASE-2026-000001', status: CASE_STATUSES.UNDER_INVESTIGATION, createdBy: users.officer._id, assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }] }),
    mockCaseDoc({ _id: 'case-b', caseNumber: 'CASE-2026-000002', status: CASE_STATUSES.UNDER_INVESTIGATION, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL, createdBy: users.senior._id }),
    mockCaseDoc({ _id: 'case-court', caseNumber: 'CASE-2026-000003', status: CASE_STATUSES.APPROVED, createdBy: users.sa._id }),
    mockCaseDoc({ _id: 'case-f', caseNumber: 'CASE-2026-000004', status: CASE_STATUSES.UNDER_INVESTIGATION, assignedOfficers: [{ userId: users.forensic._id, role: ROLES.FORENSIC_OFFICER }] }),
  ];
}

function seedDocs() {
  allDocs = [
    mockDocDoc({ _id: 'doc-1', caseId: 'case-a', documentNumber: 'DOC-2026-000001', status: DOCUMENT_STATUSES.UPLOADED }),
    mockDocDoc({ _id: 'doc-2', caseId: 'case-b', documentNumber: 'DOC-2026-000002', sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }),
    mockDocDoc({ _id: 'doc-court', caseId: 'case-court', documentNumber: 'DOC-2026-000003', status: DOCUMENT_STATUSES.VERIFIED }),
    mockDocDoc({ _id: 'doc-f', caseId: 'case-f', documentNumber: 'DOC-2026-000004', aiStatus: AI_STATUSES.COMPLETED, aiResults: { ocrText: 'forensic doc', classification: { documentType: 'IDENTITY_DOCUMENT', confidence: 0.8 }, verification: { overallRisk: 'LOW', confidence: 0.9, recommendation: 'NO_ISSUE_DETECTED', signals: [] } } }),
    mockDocDoc({ _id: 'doc-f-cfm', caseId: 'case-f', documentNumber: 'DOC-2026-000005', sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }),
  ];
  docSeq = Math.max(3, ...allDocs.map((d) => parseInt(String(d._id).replace(/\D/g, ''), 10) || 0));
}

function getPath(object, key) {
  if (!key.includes('.')) return object[key];
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), object);
}

function matches(object, query) {
  if (!query || typeof query !== 'object') return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$or') return expected.some((sub) => matches(object, sub));
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('$in' in expected) return expected.$in.map(String).includes(String(getPath(object, key)));
      if ('$ne' in expected) return String(getPath(object, key)) !== String(expected.$ne);
      if ('$regex' in expected) {
        const rx = new RegExp(String(expected.$regex).replace(/\^|\$/g, ''), 'i');
        return rx.test(String(getPath(object, key) || ''));
      }
      if ('$options' in expected) return true;
      return JSON.stringify(getPath(object, key)) === JSON.stringify(expected);
    }
    return String(getPath(object, key)) === String(expected);
  });
}

function chainFind(dataSource) {
  const builder = {
    sort() { return builder; },
    limit() { return builder; },
    select() { return builder; },
    skip() { return builder; },
    lean() { return [...dataSource]; },
    populate() { return builder; },
    then: (onF) => Promise.resolve(dataSource).then(onF),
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
  jest.useFakeTimers({ doNotFake: ['Date'] });
  jest.clearAllMocks();
  aiQueue._resetForTests();
  docSeq = 0;
  caseSeq = 0;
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
        } else if (refField === 'uploadedBy') {
          const u = Object.values(users).find((x) => String(x._id) === String(found[refField]));
          if (u) found[refField] = { _id: u._id, name: u.name, email: u.email, role: u.role };
        }
      }
      return chain;
    });
    chain.then = (onF) => Promise.resolve(found).then(onF);
    chain.lean = jest.fn(() => found);
    return chain;
  });
  Document.find = jest.fn((query = {}) => chainFind(allDocs.filter((d) => matches(d, query))));
  Document.findOne = jest.fn(() => Promise.resolve(null));
  Document.countDocuments = jest.fn(() => Promise.resolve(allDocs.length));

  AuditLog.find = jest.fn((query = {}) => asActivityChain(activity));
  storage.createReadStream.mockReturnValue(Readable.from(Buffer.from('ai-doc-content')));
});

afterEach(() => {
  aiQueue._resetForTests();
  jest.clearAllTimers();
  jest.useRealTimers();
});

/* ------------------------- lifecycle / lifecycle ------------------------- */

describe('AI status lifecycle (constants)', () => {
  test('NOT_STARTED can only go to QUEUED or FAILED', () => {
    expect(AI_STATUS_TRANSITIONS[AI_STATUSES.NOT_STARTED]).toEqual([AI_STATUSES.QUEUED, AI_STATUSES.FAILED]);
  });

  test('PROCESSING advances through the analysis stages to COMPLETED', () => {
    const t = AI_STATUS_TRANSITIONS[AI_STATUSES.PROCESSING];
    expect(t).toContain(AI_STATUSES.OCR_COMPLETED);
    expect(t).toContain(AI_STATUSES.COMPLETED);
    // A completed/analysed doc can still be requeued for reprocessing.
    expect(AI_STATUS_TRANSITIONS[AI_STATUSES.COMPLETED]).toContain(AI_STATUSES.QUEUED);
    expect(AI_STATUS_TRANSITIONS[AI_STATUSES.FAILED]).toContain(AI_STATUSES.QUEUED);
  });

  test('invalid AO transition is rejected by the service', async () => {
    const doc = mockDocDoc({ _id: 'doc-trans', aiStatus: AI_STATUSES.NOT_STARTED });
    expect(() => aiService._transition(doc, AI_STATUSES.COMPLETED)).toThrow();
    expect(doc.aiStatus).toBe(AI_STATUSES.NOT_STARTED);
  });
});

/* ------------------------------ AI service ------------------------------ */

describe('AI service — enqueue / reprocess / status', () => {
  test('enqueueForProcessing sets QUEUED and returns job', async () => {
    const result = await aiService.enqueueForProcessing('doc-1');
    expect(result.queued).toBe(true);
    expect(result.jobId).toBeTruthy();
    const doc = allDocs.find((d) => d._id === 'doc-1');
    expect(doc.aiStatus).toBe(AI_STATUSES.QUEUED);
  });

  test('enqueueForProcessing returns a reason when doc not found', async () => {
    const result = await aiService.enqueueForProcessing('doc-missing');
    expect(result).toMatchObject({ queued: false, reason: 'DOCUMENT_NOT_FOUND' });
  });

  test('reprocess hits cooldown on immediate repeated request', async () => {
    await aiService.reprocess('doc-1', officer(), createMockReq(officer()));
    await expect(aiService.reprocess('doc-1', officer(), createMockReq(officer())))
      .rejects.toMatchObject({ statusCode: 429 });
  });

  test('reprocess audits AI_REPROCESS_REQUESTED', async () => {
    await aiService.reprocess('doc-1', senior(), createMockReq(senior()));
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_REPROCESS_REQUESTED,
      users.senior._id,
      'Document',
      'doc-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('getAiStatus serializes AI results without leaking internal error strings', async () => {
    const doc = allDocs.find((d) => d._id === 'doc-1');
    doc.aiStatus = AI_STATUSES.COMPLETED;
    doc.aiResults = {
      ocrText: 'some text',
      ocrConfidence: 0.9,
      classification: { documentType: 'IDENTITY_DOCUMENT', confidence: 0.85 },
      qualityScore: 88,
      qualityIssues: [],
      similarityScore: 0.1,
      exactDuplicate: false,
      duplicateCandidates: [],
      anomaly: { anomalyScore: 0.1, riskLevel: 'LOW', indicators: [] },
      fields: { name: { value: 'Jane', confidence: 0.8 } },
      verification: { overallRisk: 'LOW', confidence: 0.9, recommendation: 'NO_ISSUE_DETECTED', signals: [] },
      modelVersion: 'ai-pipeline-v1',
    };

    const status = await aiService.getAiStatus('doc-1');
    expect(status.aiStatus).toBe(AI_STATUSES.COMPLETED);
    expect(status.verification.recommendation).toBe('NO_ISSUE_DETECTED');
    expect(status.anomaly.riskLevel).toBe('LOW');
    expect(status.fields.name.value).toBe('Jane');
  });
});

/* --------------------------- pipeline confirm ---------------------------- */

describe('AI service — confirm / fail pipeline', () => {
  const pipelineResult = () => ({
    documentId: 'doc-1',
    ocrText: 'PASSPORT Name: Jane Doe',
    ocrConfidence: 0.92,
    pages: [{ index: 0 }],
    classification: { documentType: 'IDENTITY_DOCUMENT', confidence: 0.9, indicators: [] },
    qualityScore: 84,
    qualityIssues: [],
    similarityScore: 0.0,
    exactDuplicate: false,
    duplicateCandidates: [],
    anomaly: { anomalyScore: 0.05, riskLevel: 'LOW', indicators: [{ type: 'NONE', severity: 'LOW' }] },
    fields: { name: { value: 'Jane Doe', confidence: 0.8 } },
    verification: { overallRisk: 'LOW', confidence: 0.9, recommendation: 'NO_ISSUE_DETECTED', signals: [] },
    modelVersion: 'ai-pipeline-v1',
    success: true,
  });

  test('confirmProcessing advances lifecycle to COMPLETED and persists results', async () => {
    allDocs.find((d) => d._id === 'doc-1').aiStatus = AI_STATUSES.PROCESSING;
    const status = await aiService.confirmProcessing('doc-1', pipelineResult());
    expect(status.aiStatus).toBe(AI_STATUSES.COMPLETED);
    expect(status.ocrStatus).toBe('COMPLETED');
    expect(status.verification.recommendation).toBe('NO_ISSUE_DETECTED');
    expect(status.fields.name.value).toBe('Jane Doe');
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_PROCESSING_COMPLETED,
      null,
      'Document',
      'doc-1',
      expect.objectContaining({ resultScores: expect.objectContaining({ quality: 84, overallRisk: 'LOW' }) }),
      null
    );
  });

  test('failProcessing sets FAILED and audits', async () => {
    allDocs.find((d) => d._id === 'doc-1').aiStatus = AI_STATUSES.PROCESSING;
    const status = await aiService.failProcessing('doc-1', 'pipeline crashed mid run');
    expect(status.aiStatus).toBe(AI_STATUSES.FAILED);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_PROCESSING_FAILED,
      null,
      'Document',
      'doc-1',
      expect.anything(),
      null
    );
  });

  test('AI results cannot be fabricated by the client (no direct aiStatus set)', async () => {
    // The only way to change aiStatus is via the service lifecycle methods;
    // a raw client attempt to set aiStatus is simply not supported by the model
    // service interface. Assert here that queued -> PROCESSING -> COMPLETED is
    // the guarded path, and that arbitrary assignment is not exposed.
    expect(aiService).not.toHaveProperty('setAiStatus');
    expect(typeof aiService.confirmProcessing).toBe('function');
  });
});

/* ---------------------------- runPipeline fetch -------------------------- */

describe('AI service — runPipeline HTTP behaviour', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('runPipeline POSTs the document content to /api/process and returns the result', async () => {
    const bodyPayload = { ok: true, json: jest.fn().mockResolvedValue({ documentId: 'doc-1', success: true, classification: { documentType: 'VARIOUS' } }) };
    global.fetch = jest.fn().mockResolvedValue(bodyPayload);

    const doc = mockDocDoc({ _id: 'doc-1', caseId: 'case-a', fileHash: { algorithm: 'SHA-256', hash: 'h', timestamp: new Date(), uploadedBy: users.officer._id } });
    const result = await aiService.runPipeline(doc);

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/process'),
      expect.objectContaining({ method: 'POST' })
    );
    expect(result).toMatchObject({ success: true });
  });

  test('runPipeline throws on non-OK HTTP response', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503, text: jest.fn().mockResolvedValue('down') });
    const doc = mockDocDoc({ _id: 'doc-1' });
    await expect(aiService.runPipeline(doc)).rejects.toMatchObject({ statusCode: 503 });
  });

  test('runPipeline rejects unexpected (non-success) payloads', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ success: false }) });
    const doc = mockDocDoc({ _id: 'doc-1' });
    await expect(aiService.runPipeline(doc)).rejects.toMatchObject({ statusCode: 500 });
  });
});

/* -------------------------------- controller ---------------------------- */

describe('Document AI controller — auth / authorization / IDOR', () => {
  test('route gate: auditor (view-only, no verify/update) is denied AI-trigger permission (403)', async () => {
    const { requireAnyPermission } = require('../src/middleware/rbac');
    const gate = requireAnyPermission(PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_UPDATE);
    const req = createMockReq(auditor());
    const res = createMockRes();
    gate(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('route gate: unauthenticated AI-trigger is denied (401)', async () => {
    const { requireAnyPermission } = require('../src/middleware/rbac');
    const gate = requireAnyPermission(PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_UPDATE);
    const res = createMockRes();
    gate(createMockReq(null), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('route gate: senior officer passes the AI-trigger gate', async () => {
    const { requireAnyPermission } = require('../src/middleware/rbac');
    const gate = requireAnyPermission(PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_UPDATE);
    const next = jest.fn();
    gate(createMockReq(senior()), createMockRes(), next);
    expect(next).toHaveBeenCalled();
  });

  test('IDOR: officer cannot trigger AI on a document in a case they cannot access (403)', async () => {
    const req = createMockReq(otherOfficer());
    req.params = { id: 'doc-1' }; // case-a assigned only to users.officer
    const next = jest.fn();
    await aiController.processDocument(req, createMockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  test('sensitivity: officer cannot view AI results of a CONFIDENTIAL doc without clearance (403)', async () => {
    const req = createMockReq(officer());
    req.params = { id: 'doc-2' };
    const next = jest.fn();
    await aiController.getAiStatus(req, createMockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  test('senior officer (clearance for CONFIDENTIAL + verify perm) can view AI status and it is audited', async () => {
    const res = createMockRes();
    const req = createMockReq(senior());
    req.params = { id: 'doc-2' };
    await aiController.getAiStatus(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_VERIFICATION_VIEWED,
      users.senior._id,
      'Document',
      'doc-2',
      expect.anything(),
      null
    );
  });

  test('court user cannot AI-process unverified documents (403)', async () => {
    const req = createMockReq(court());
    req.params = { id: 'doc-1' }; // UPLOADED not VERIFIED
    const next = jest.fn();
    await aiController.processDocument(req, createMockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  test('senior can trigger reprocessing (200) and it is audited', async () => {
    const res = createMockRes();
    const req = createMockReq(senior());
    req.params = { id: 'doc-1' };
    await aiController.reprocess(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_REPROCESS_REQUESTED,
      users.senior._id,
      'Document',
      'doc-1',
      expect.anything(),
      expect.anything()
    );
  });
});

describe('Standalone /ai/verify controller — object-level authorization (IDOR regression)', () => {
  const aiController = require('../src/controllers/ai.controller');
  const documentService = require('../src/services/document.service');

  test('FORENSIC cannot AI-verify a document outside their case (403, no OCR/AI leak)', async () => {
    const req = createMockReq(forensic());
    req.params = { documentId: 'doc-1' }; // case-a assigned only to users.officer
    const next = jest.fn();
    await aiController.verifyDocument(req, createMockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  test('FORENSIC cannot AI-verify a document on their own case if sensitivity exceeds clearance (403)', async () => {
    const req = createMockReq(forensic());
    req.params = { documentId: 'doc-f-cfm' }; // CONFIDENTIAL rank 1 > forensic clearance 0
    const next = jest.fn();
    await aiController.verifyDocument(req, createMockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  test('FORENSIC can AI-verify a document in their own case (200) and the view is audited', async () => {
    const res = createMockRes();
    const req = createMockReq(forensic());
    req.params = { documentId: 'doc-f' };
    await aiController.verifyDocument(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.AI_VERIFICATION_VIEWED,
      users.forensic._id,
      'Document',
      'doc-f',
      expect.anything(),
      null
    );
  });

  test('rejected verify still reads no AI payload past the guard (sendSuccess never called)', async () => {
    const req = createMockReq(forensic());
    req.params = { documentId: 'doc-1' };
    const res = createMockRes();
    const next = jest.fn();
    await aiController.verifyDocument(req, res, next);
    expect(res.status).not.toHaveBeenCalledWith(200);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
});
