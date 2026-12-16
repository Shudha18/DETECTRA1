const crypto = require('crypto');
const { Readable } = require('stream');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  EVIDENCE_TYPES,
  EVIDENCE_STATUSES,
  CUSTODY_EVENT_TYPES,
  CASE_TYPES,
  CASE_STATUSES,
  SENSITIVITY_LEVELS,
} = require('../src/utils/constants');

jest.mock('../src/models/Evidence', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/EvidenceCounter', () => ({
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/ChainOfCustody', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/Document', () => ({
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
jest.mock('../src/storage/storage.service', () => {
  const actual = jest.requireActual('../src/storage/storage.service');
  const stream = require('stream');
  const defaultContent = Buffer.from('default-content');
  return {
    ...actual,
    save: jest.fn().mockResolvedValue('documents/t/evidence.pdf'),
    createReadStream: jest.fn(() => stream.Readable.from(defaultContent)),
    createHashStream: jest.fn(() => stream.Readable.from(defaultContent)),
    exists: jest.fn().mockResolvedValue(true),
    remove: jest.fn().mockResolvedValue(undefined),
    buildStoragePath: jest.fn(() => 'documents/t/evidence.pdf'),
  };
});

const Evidence = require('../src/models/Evidence');
const EvidenceCounter = require('../src/models/EvidenceCounter');
const ChainOfCustody = require('../src/models/ChainOfCustody');
const Case = require('../src/models/Case');
const Document = require('../src/models/Document');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const storage = require('../src/storage/storage.service');
const evidenceService = require('../src/services/evidence.service');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ------------------------------- fixtures ------------------------------- */

const users = {
  sa: { _id: 'u-sa', name: 'Super Admin', email: 'admin@capstone.com', role: ROLES.SUPER_ADMIN, permissions: [], isActive: true },
  senior: { _id: 'u-senior', name: 'Senior Officer', email: 'senior@capstone.com', role: ROLES.SENIOR_OFFICER, permissions: [], isActive: true },
  officer: { _id: 'u-off', name: 'Investigation Officer', email: 'officer@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [], isActive: true },
  other: { _id: 'u-other', name: 'Other Officer', email: 'other@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [], isActive: true },
  forensic: { _id: 'u-for', name: 'Forensic Officer', email: 'forensic@capstone.com', role: ROLES.FORENSIC_OFFICER, permissions: [], isActive: true },
  court: { _id: 'u-court', name: 'Court User', email: 'court@capstone.com', role: ROLES.COURT_USER, permissions: [], isActive: true },
  auditor: { _id: 'u-audit', name: 'Auditor', email: 'audit@capstone.com', role: ROLES.AUDITOR, permissions: [], isActive: true },
};

const admin = () => ({ id: users.sa._id, role: ROLES.SUPER_ADMIN, email: users.sa.email, permissions: [] });
const senior = () => ({ id: users.senior._id, role: ROLES.SENIOR_OFFICER, email: users.senior.email, permissions: [] });
const officer = () => ({ id: users.officer._id, role: ROLES.INVESTIGATION_OFFICER, email: users.officer.email, permissions: [] });
const otherOfficer = () => ({ id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] });
const forensic = () => ({ id: users.forensic._id, role: ROLES.FORENSIC_OFFICER, email: users.forensic.email, permissions: [] });
const auditor = () => ({ id: users.auditor._id, role: ROLES.AUDITOR, email: users.auditor.email, permissions: [] });
const courtWithEvidencePerms = () => ({
  id: users.court._id,
  role: ROLES.COURT_USER,
  email: users.court.email,
  permissions: [PERMISSIONS.EVIDENCE_VIEW, PERMISSIONS.EVIDENCE_DOWNLOAD],
});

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
let allEvidence = [];
let allEvents = [];
let allCustodyForId = new Map();
let caseSeq = 0;
let evidenceSeq = 0;
let eventSeq = 0;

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
    closedAt: null,
    archivedAt: null,
    deleted: { isDeleted: false },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  return { ...doc, ...overrides };
}

function mockEvidenceDoc(overrides = {}) {
  const now = new Date();
  return {
    _id: overrides._id || `ev-${++evidenceSeq}`,
    evidenceId: `uuid-${overrides._id || evidenceSeq}`,
    evidenceNumber: 'EVD-2026-000001',
    caseId: overrides.caseId || 'case-a',
    title: 'Evidence',
    description: '',
    evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT,
    category: null,
    source: null,
    collectionMethod: null,
    collectedBy: users.officer._id,
    collectedAt: now,
    collectionLocation: null,
    originalFileName: 'evidence.pdf',
    storedFileName: 'abc.pdf',
    storageReference: 'documents/t/evidence.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    fileHash: { algorithm: 'SHA-256', hash: 'hash-one', timestamp: now, computedBy: users.officer._id },
    status: EVIDENCE_STATUSES.REGISTERED,
    sensitivity: SENSITIVITY_LEVELS.NORMAL,
    currentCustodian: users.officer._id,
    currentCustodianRole: ROLES.INVESTIGATION_OFFICER,
    parentEvidenceId: null,
    evidenceRootId: null,
    isCurrent: true,
    sourceDocumentId: null,
    integrityStatus: 'NEVER_CHECKED',
    lastIntegrityCheck: null,
    lastIntegrityCheckBy: null,
    tamperFlaggedAt: null,
    tamperFlaggedBy: null,
    examination: null,
    sealedAt: null,
    sealedBy: null,
    sealReason: null,
    createdBy: users.officer._id,
    tags: [],
    metadata: null,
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
    assignedOfficers: [
      { userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER },
      { userId: users.other._id, role: ROLES.INVESTIGATION_OFFICER },
      { userId: users.forensic._id, role: ROLES.FORENSIC_OFFICER },
    ],
  });
  const b = mockCaseDoc({
    _id: 'case-b',
    caseNumber: 'CASE-2026-000002',
    status: CASE_STATUSES.PENDING_REVIEW,
    sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
    createdBy: users.senior._id,
  });
  const archived = mockCaseDoc({
    _id: 'case-archived',
    caseNumber: 'CASE-2026-000003',
    status: CASE_STATUSES.ARCHIVED,
    createdBy: users.officer._id,
  });
  const closed = mockCaseDoc({
    _id: 'case-closed',
    caseNumber: 'CASE-2026-000004',
    status: CASE_STATUSES.CLOSED,
    createdBy: users.officer._id,
  });
  const deleted = mockCaseDoc({
    _id: 'case-del',
    caseNumber: 'CASE-2026-000005',
    status: CASE_STATUSES.OPEN,
    createdBy: users.officer._id,
    deleted: { isDeleted: true, deletedAt: new Date(), deletedBy: users.sa._id },
  });
  const classified = mockCaseDoc({
    _id: 'case-hc',
    caseNumber: 'CASE-2026-000006',
    status: CASE_STATUSES.OPEN,
    sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
    createdBy: users.sa._id,
  });
  const courtCase = mockCaseDoc({
    _id: 'case-court',
    caseNumber: 'CASE-2026-000007',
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
  allCases = [a, b, archived, closed, deleted, classified, courtCase];
}

function seedEvidence() {
  allEvidence = [
    mockEvidenceDoc({
      _id: 'ev-1',
      caseId: 'case-a',
      title: 'Phone extraction',
      evidenceNumber: 'EVD-2026-000001',
      mimeType: 'application/pdf',
      originalFileName: 'phone-extraction.pdf',
      fileSize: 2048,
      status: EVIDENCE_STATUSES.IN_CUSTODY,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-one', timestamp: new Date(), computedBy: users.officer._id },
    }),
    mockEvidenceDoc({
      _id: 'ev-2',
      caseId: 'case-b',
      title: 'Senior confidential memo',
      evidenceNumber: 'EVD-2026-000002',
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      status: EVIDENCE_STATUSES.REGISTERED,
      currentCustodian: users.senior._id,
      currentCustodianRole: ROLES.SENIOR_OFFICER,
      collectedBy: users.senior._id,
      createdBy: users.senior._id,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-two', timestamp: new Date(), computedBy: users.senior._id },
    }),
    mockEvidenceDoc({
      _id: 'ev-3',
      caseId: 'case-hc',
      title: 'Classified forensic image',
      evidenceNumber: 'EVD-2026-000003',
      sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED,
      evidenceType: EVIDENCE_TYPES.FORENSIC_IMAGE,
      mimeType: 'image/tiff',
      originalFileName: 'disk.img',
      status: EVIDENCE_STATUSES.REGISTERED,
      currentCustodian: users.sa._id,
      currentCustodianRole: ROLES.SUPER_ADMIN,
      collectedBy: users.sa._id,
      createdBy: users.sa._id,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-three', timestamp: new Date(), computedBy: users.sa._id },
    }),
    mockEvidenceDoc({
      _id: 'ev-4',
      caseId: 'case-court',
      title: 'Court-excluded evidence',
      evidenceNumber: 'EVD-2026-000004',
      status: EVIDENCE_STATUSES.TRANSFERRED,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-four', timestamp: new Date(), computedBy: users.officer._id },
    }),
    mockEvidenceDoc({
      _id: 'ev-5',
      caseId: 'case-court',
      title: 'Court-visible evidence',
      evidenceNumber: 'EVD-2026-000005',
      status: EVIDENCE_STATUSES.REGISTERED,
      fileHash: { algorithm: 'SHA-256', hash: 'hash-five', timestamp: new Date(), computedBy: users.officer._id },
    }),
  ];
  evidenceSeq = Math.max(5, ...allEvidence.map((d) => parseInt(String(d._id).replace(/\D/g, ''), 10) || 0));
}

function seedCustody() {
  allEvents = [];
  allCustodyForId = new Map();
  allEvidence.forEach((ev) => {
    if (ev._id === 'ev-1') {
      // ev-1 is IN_CUSTODY — two linked events so chain tamper tests have a real link
      appendSeedEvent(ev, CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED, null);
      appendSeedEvent(ev, CUSTODY_EVENT_TYPES.EVIDENCE_ACCEPTED, CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED);
    } else {
      appendSeedEvent(ev, CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED, null);
    }
  });
}

function appendSeedEvent(ev, eventType) {
  eventSeq += 1;
  const previous = (allCustodyForId.get(String(ev._id)) || []).slice(-1)[0];
  const timestamp = new Date(Date.now() - 3600000 + eventSeq);
  const event = {
    _id: `custody-${eventSeq}`,
    evidenceId: String(ev._id),
    caseId: String(ev.caseId),
    eventType,
    fromCustodian: null,
    fromCustodianRole: null,
    toCustodian: String(ev.currentCustodian || users.officer._id),
    toCustodianRole: ev.currentCustodianRole || ROLES.INVESTIGATION_OFFICER,
    performedBy: String(ev.createdBy || users.officer._id),
    performedByRole: ev.currentCustodianRole || ROLES.INVESTIGATION_OFFICER,
    timestamp,
    reason: null,
    notes: null,
    location: null,
    integrityHash: ev.fileHash ? ev.fileHash.hash : null,
    metadata: null,
    previousEventHash: previous ? previous.eventHash : null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  event.eventHash = computeEventHash(event);
  allEvents.push(event);
  allCustodyForId.set(String(ev._id), [...(allCustodyForId.get(String(ev._id)) || []), event]);
}

function stableStringify(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return JSON.stringify(value.map(stableStringify));
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalEventFields(event) {
  const normId = (v) => (v && v._id ? String(v._id) : v == null ? '' : String(v));
  const normDate = (v) => (v ? new Date(v).toISOString() : '');
  const fields = [
    ['evidenceId', normId(event.evidenceId)],
    ['caseId', normId(event.caseId)],
    ['eventType', event.eventType || ''],
    ['timestamp', normDate(event.timestamp)],
    ['fromCustodian', normId(event.fromCustodian)],
    ['fromRole', event.fromCustodianRole || ''],
    ['toCustodian', normId(event.toCustodian)],
    ['toRole', event.toCustodianRole || ''],
    ['performedBy', normId(event.performedBy)],
    ['performedRole', event.performedByRole || ''],
    ['reason', event.reason || ''],
    ['notes', event.notes || ''],
    ['location', event.location || ''],
    ['integrityHash', event.integrityHash || ''],
    ['metadata', stableStringify(event.metadata)],
    ['previousEventHash', event.previousEventHash || ''],
  ];
  return fields.map(([k, v]) => `${k}=${v}`).join('\n');
}

function computeEventHash(event) {
  return crypto.createHash('sha256').update(canonicalEventFields(event)).digest('hex');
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
  let leanCalled = false;
  const builder = {
    sort(s) { sortKey = s || null; return builder; },
    skip(n) { skipN = n || 0; return builder; },
    limit(n) { limitN = n == null ? Infinity : n; return builder; },
    select() { return builder; },
    populate() { return builder; },
    lean() {
      leanCalled = true;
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
    then(onFulfilled) {
      const self = leanCalled ? builder.lean() : this.toArray();
      return Promise.resolve(self).then(onFulfilled);
    },
    toArray() {
      return builder.lean();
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
  arr.catch = jest.fn(() => arr);
  return arr;
}

function populateEvidenceUsers(ev) {
  if (ev.collectedBy) {
    const u = Object.values(users).find((x) => String(x._id) === String(ev.collectedBy._id || ev.collectedBy));
    if (u) ev.collectedBy = { _id: u._id, name: u.name, email: u.email, role: u.role };
  }
  if (ev.currentCustodian) {
    const u = Object.values(users).find((x) => String(x._id) === String(ev.currentCustodian._id || ev.currentCustodian));
    if (u) ev.currentCustodian = { _id: u._id, name: u.name, email: u.email, role: u.role };
  }
  if (ev.createdBy) {
    const u = Object.values(users).find((x) => String(x._id) === String(ev.createdBy._id || ev.createdBy));
    if (u) ev.createdBy = { _id: u._id, name: u.name, email: u.email, role: u.role };
  }
  return ev;
}

beforeEach(() => {
  jest.clearAllMocks();
  caseSeq = 0;
  evidenceSeq = 0;
  eventSeq = 0;
  activity = [];
  seedCases();
  seedEvidence();
  seedCustody();

  Case.findById = jest.fn((id) => {
    const found = allCases.find((c) => c._id === id) || null;
    return { select: jest.fn(() => Promise.resolve(found)) };
  });
  Case.find = jest.fn((query = {}) => chainFind(allCases.filter((c) => matches(c, query))));
  Case.findOne = jest.fn(() => Promise.resolve(null));

  Document.findById = jest.fn((id) => {
    const found = ({ 'doc-1': { _id: 'doc-1', documentNumber: 'DOC-2026-000001', title: 'Statement', caseId: 'case-a' }, 'doc-other': { _id: 'doc-other', documentNumber: 'DOC-2026-000002', title: 'Other case doc', caseId: 'case-b' } })[id] || null;
    return { select: jest.fn(() => Promise.resolve(found)) };
  });

  User.findById = jest.fn((id) => {
    const found = Object.values(users).find((u) => u._id === id) || null;
    return {
      select: jest.fn(() => ({ lean: jest.fn(() => Promise.resolve(found)) })),
    };
  });

  Evidence.findById = jest.fn((id) => {
    const found = allEvidence.find((e) => e._id === id) || null;
    const chain = chainFind([found].filter(Boolean));
    chain.populate = jest.fn((refField) => {
      if (found) {
        if (refField === 'caseId') {
          const c = allCases.find((x) => String(x._id) === String(found.caseId._id || found.caseId));
          if (c) found.caseId = { _id: c._id, caseNumber: c.caseNumber, title: c.title, status: c.status, sensitivity: c.sensitivity };
        } else if (refField === 'parentEvidenceId') {
          const p = allEvidence.find((x) => String(x._id) === String(found.parentEvidenceId));
          if (p) found.parentEvidenceId = { _id: p._id, evidenceNumber: p.evidenceNumber, title: p.title };
        } else if (refField === 'sourceDocumentId') {
          const d = Document.findById(found.sourceDocumentId);
          if (d) found.sourceDocumentId = { _id: d._id, documentNumber: d.documentNumber, title: d.title };
        } else if (['collectedBy', 'currentCustodian', 'createdBy'].includes(refField)) {
          if (found[refField]) {
            const u = Object.values(users).find((x) => String(x._id) === String(found[refField]._id || found[refField]));
            if (u) found[refField] = { _id: u._id, name: u.name, email: u.email, role: u.role };
          }
        }
      }
      return chain;
    });
    chain.then = (onFulfilled) => Promise.resolve(found).then(onFulfilled);
    chain.lean = jest.fn(() => found);
    return chain;
  });
  Evidence.find = jest.fn((query = {}) => chainFind(allEvidence.filter((e) => matches(e, query))));
  Evidence.findOne = jest.fn((query = {}) => {
    let found = null;
    if (query['fileHash.hash']) {
      found = allEvidence.find((e) => e.isActive && e.fileHash && e.fileHash.hash === query['fileHash.hash']) || null;
    } else if (query.evidenceNumber) {
      found = null;
    } else {
      found = allEvidence.find((e) => matches(e, query)) || null;
    }
    return { select: jest.fn(() => Promise.resolve(found)) };
  });
  Evidence.countDocuments = jest.fn((query = {}) => Promise.resolve(allEvidence.filter((e) => matches(e, query)).length));
  Evidence.create = jest.fn((data) => {
    const evidence = mockEvidenceDoc(data);
    allEvidence.push(evidence);
    return Promise.resolve(evidence);
  });

  EvidenceCounter.findOneAndUpdate = jest.fn(() => ({ seq: 6 }));

  ChainOfCustody.find = jest.fn((query = {}) => {
    const list = allEvents.filter((e) => String(e.evidenceId) === String(query.evidenceId));
    return chainFind(list);
  });
  ChainOfCustody.findOne = jest.fn((query = {}) => {
    const list = allEvents.filter((e) => String(e.evidenceId) === String(query.evidenceId));
    const sortedDesc = [...list].sort((a, b) => (new Date(b.timestamp) - new Date(a.timestamp)) || (new Date(b.createdAt) - new Date(a.createdAt)));
    const found = sortedDesc[0] || null;
    const chain = chainFind([found].filter(Boolean));
    const projected = found ? { eventHash: found.eventHash, eventType: found.eventType, toCustodian: found.toCustodian, toCustodianRole: found.toCustodianRole } : null;
    chain.select = jest.fn(() => Promise.resolve(projected));
    chain.then = (onFulfilled) => Promise.resolve(projected).then(onFulfilled);
    return chain;
  });
  ChainOfCustody.countDocuments = jest.fn((query = {}) => Promise.resolve(allEvents.filter((e) => String(e.evidenceId) === String(query.evidenceId)).length));
  ChainOfCustody.create = jest.fn((payload) => {
    const createdAt = new Date(Date.now() + allEvents.length + 1);
    const event = { _id: `custody-${++eventSeq}`, ...payload, createdAt, updatedAt: createdAt };
    allEvents.push(event);
    const key = String(payload.evidenceId);
    allCustodyForId.set(key, [...(allCustodyForId.get(key) || []), event]);
    return Promise.resolve(event);
  });

  AuditLog.find = jest.fn((query = {}) => asActivityChain(activity));

  storage.createHashStream.mockReturnValue(Readable.from(Buffer.from('default-content')));
  storage.exists.mockResolvedValue(true);
});

let activity = [];

/* --------------------------------- tests --------------------------------- */

describe('Evidence Module — Registration & Integrity', () => {
  test('authorized upload registers evidence with EVD number, SHA-256, custody event & audit', async () => {
    const file = { originalname: 'phone-forensics.pdf', mimetype: 'application/pdf', size: 4096, buffer: Buffer.from('phone forensics binary A') };
    const data = { caseId: 'case-a', title: 'Phone Forensics', evidenceType: EVIDENCE_TYPES.FORENSIC_IMAGE, sensitivity: SENSITIVITY_LEVELS.NORMAL, tags: ['phone'] };

    const ev = await evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()));

    expect(EvidenceCounter.findOneAndUpdate).toHaveBeenCalled();
    expect(storage.save).toHaveBeenCalledWith(expect.stringMatching(/^documents\//), file.buffer);
    expect(ev).toMatchObject({
      title: 'Phone Forensics',
      case: expect.objectContaining({ caseNumber: 'CASE-2026-000001' }),
      status: EVIDENCE_STATUSES.REGISTERED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      fileHash: { algorithm: 'SHA-256', hash: sha256(file.buffer) },
    });
    expect(ev.evidenceNumber).toMatch(/^EVD-\d{4}-\d{6}$/);
    expect(ev.custody).toHaveLength(1);
    expect(ev.custody[0].eventType).toBe(CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_REGISTERED,
      users.officer._id,
      'Evidence',
      expect.anything(),
      expect.objectContaining({ fileHash: sha256(file.buffer) }),
      expect.anything()
    );
  });

  test('unauthenticated register is rejected with 401', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, null, createMockReq(null))).rejects.toMatchObject({ statusCode: 401 });
  });

  test('unauthorized register (auditor) is rejected with 403', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('register to a case the user cannot access is rejected', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-b', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('register to a deleted case is rejected with 400', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-del', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('register to an archived case is rejected with 400', async () => {
    const file = { originalname: 'x.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-archived', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('invalid file type is rejected', async () => {
    const file = { originalname: 'evil.exe', mimetype: 'application/x-msdownload', size: 10, buffer: Buffer.from('MZ') };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('mismatched extension is rejected even if mimetype is allowed', async () => {
    const file = { originalname: 'payload.png', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('x') };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('oversized file is rejected with 413', async () => {
    const big = Buffer.alloc(51 * 1024 * 1024);
    const file = { originalname: 'big.pdf', mimetype: 'application/pdf', size: big.length, buffer: big };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 413 });
  });

  test('empty file is rejected with 400', async () => {
    const file = { originalname: 'empty.pdf', mimetype: 'application/pdf', size: 0, buffer: Buffer.alloc(0) };
    const data = { caseId: 'case-a', title: 'X', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('SHA-256 hash is generated correctly', async () => {
    const content = Buffer.from('integrity-sample-evidence');
    const file = { originalname: 's.pdf', mimetype: 'application/pdf', size: content.length, buffer: content };
    const data = { caseId: 'case-a', title: 'Hashed', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    const ev = await evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()));
    expect(ev.fileHash.hash).toBe(sha256(content));
    expect(ev.fileHash.algorithm).toBe('SHA-256');
  });

  test('duplicate file (same SHA-256) is detected, audited, and not re-created', async () => {
    const existingHash = sha256(Buffer.from('dup-evidence-content'));
    allEvidence[0].fileHash.hash = existingHash;
    const file = { originalname: 'copy.pdf', mimetype: 'application/pdf', size: 100, buffer: Buffer.from('dup-evidence-content') };
    const data = { caseId: 'case-a', title: 'Copy', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 409 });
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_DUPLICATE_DETECTED,
      users.officer._id,
      'Evidence',
      expect.anything(),
      expect.objectContaining({ fileHash: existingHash }),
      expect.anything()
    );
  });

  test('evidence sensitivity above role clearance is rejected with 403', async () => {
    const file = { originalname: 's.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('secret') };
    const data = { caseId: 'case-a', title: 'Secret', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.SENSITIVE };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('evidence sensitivity above the case sensitivity is rejected with 400', async () => {
    const file = { originalname: 'c.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('conf') };
    const data = { caseId: 'case-a', title: 'Conf', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL };
    await expect(evidenceService.registerEvidence(data, file, senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('source document must belong to the same case', async () => {
    const file = { originalname: 'd.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('doc') };
    const data = { caseId: 'case-a', title: 'D', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL, sourceDocumentId: 'doc-other' };
    await expect(evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('parent evidence must belong to the same case', async () => {
    const file = { originalname: 'p.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('parent') };
    const data = { caseId: 'case-a', title: 'Parented', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL, parentEvidenceId: 'ev-2' };
    // ev-2 belongs to case-b, and the parent-level check happens before file validation
    await expect(evidenceService.registerEvidence(data, file, admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('parent evidence marks parent isCurrent=false and roots derivative', async () => {
    const file = { originalname: 'child.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('child-content') };
    const data = { caseId: 'case-a', title: 'Child', evidenceType: EVIDENCE_TYPES.DIGITAL_DOCUMENT, sensitivity: SENSITIVITY_LEVELS.NORMAL, parentEvidenceId: 'ev-1' };
    const parent = allEvidence.find((e) => e._id === 'ev-1');
    const ev = await evidenceService.registerEvidence(data, file, officer(), createMockReq(officer()));
    expect(parent.isCurrent).toBe(false);
    expect(ev.parentEvidenceId).toBe('ev-1');
    expect(ev.evidenceRootId).toBe('ev-1');
  });
});

describe('Evidence Module — List & Access Control', () => {
  test('officer can only list evidence from cases they can access', async () => {
    const result = await evidenceService.listEvidence({}, {}, officer(), createMockReq(officer()));
    expect(result.evidence.map((e) => e._id).sort()).toEqual(['ev-1']);
  });

  test('auditor can list all evidence within clearance', async () => {
    const result = await evidenceService.listEvidence({}, {}, auditor(), createMockReq(auditor()));
    expect(result.evidence.map((e) => e._id).sort()).toEqual(['ev-1', 'ev-2', 'ev-4', 'ev-5']);
  });

  test('court user without evidence permission is blocked at 403', async () => {
    const court = { id: users.court._id, role: ROLES.COURT_USER, email: users.court.email, permissions: [] };
    await expect(evidenceService.listEvidence({}, {}, court, createMockReq(court))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('list supports status / evidenceType / sensitivity / search filters', async () => {
    const byStatus = await evidenceService.listEvidence({ status: EVIDENCE_STATUSES.IN_CUSTODY }, {}, admin(), createMockReq(admin()));
    expect(byStatus.evidence.map((e) => e._id)).toEqual(['ev-1']);

    const byType = await evidenceService.listEvidence({ evidenceType: EVIDENCE_TYPES.FORENSIC_IMAGE }, {}, admin(), createMockReq(admin()));
    expect(byType.evidence.map((e) => e._id)).toEqual(['ev-3']);

    const bySensitivity = await evidenceService.listEvidence({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, admin(), createMockReq(admin()));
    expect(bySensitivity.evidence.map((e) => e._id)).toEqual(['ev-3']);

    const bySearch = await evidenceService.listEvidence({ search: 'Phone' }, {}, admin(), createMockReq(admin()));
    expect(bySearch.evidence.map((e) => e._id)).toEqual(['ev-1']);
  });

  test('list sensitivity filter cannot widen clearance (HIGHLY blocked below SUPER_ADMIN)', async () => {
    const hcLegal = await evidenceService.listEvidence({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, senior(), createMockReq(senior()));
    expect(hcLegal.evidence.filter((e) => e.sensitivity === SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED)).toHaveLength(0);
    const hcAudit = await evidenceService.listEvidence({ sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, {}, auditor(), createMockReq(auditor()));
    expect(hcAudit.evidence.filter((e) => e.sensitivity === SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED)).toHaveLength(0);
    const confAudit = await evidenceService.listEvidence({ sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, {}, auditor(), createMockReq(auditor()));
    expect(confAudit.evidence.every((e) => e.sensitivity === SENSITIVITY_LEVELS.CONFIDENTIAL)).toBe(true);
    expect(confAudit.evidence.map((e) => e._id)).toContain('ev-2');
  });

  test('pagination is respected', async () => {
    const result = await evidenceService.listEvidence({}, { page: 1, limit: 2 }, admin(), createMockReq(admin()));
    expect(result.evidence.length).toBeLessThanOrEqual(2);
    expect(result.pagination.total).toBe(5);
    expect(result.pagination.pages).toBe(3);
  });

  test('getEvidenceById returns 404 for missing evidence', async () => {
    await expect(evidenceService.getEvidenceById('ev-missing', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 404 });
  });

  test('getEvidenceById blocks cross-case access (IDOR protected)', async () => {
    await expect(evidenceService.getEvidenceById('ev-2', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('getEvidenceById records an EVIDENCE_VIEWED audit', async () => {
    const ev = await evidenceService.getEvidenceById('ev-1', officer(), createMockReq(officer()));
    expect(ev._id).toBe('ev-1');
    expect(ev.custody.length).toBeGreaterThanOrEqual(1);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_VIEWED,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('court can only see evidence in court-allowed statuses', async () => {
    const courtUser = courtWithEvidencePerms();
    // ev-4 is TRANSFERRED, ev-5 is REGISTERED — both in an APPROVED case
    await expect(evidenceService.getEvidenceById('ev-4', courtUser, createMockReq(courtUser))).rejects.toMatchObject({ statusCode: 403 });
    const allowed = await evidenceService.getEvidenceById('ev-5', courtUser, createMockReq(courtUser));
    expect(allowed._id).toBe('ev-5');
  });

  test('getCustody returns the append-only event ledger', async () => {
    const result = await evidenceService.getCustody('ev-1', officer(), createMockReq(officer()));
    expect(result.events.length).toBeGreaterThanOrEqual(1);
    expect(result.events[0].eventType).toBe(CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED);
  });

  test('getActivity returns audit trail targetting the evidence', async () => {
    activity = [{ _id: 'log-1', eventType: AUDIT_EVENTS.EVIDENCE_VIEWED, targetType: 'Evidence', targetId: 'ev-1' }];
    const logs = await evidenceService.getActivity('ev-1', officer(), createMockReq(officer()));
    expect(logs).toHaveLength(1);
    expect(logs[0].eventType).toBe(AUDIT_EVENTS.EVIDENCE_VIEWED);
  });
});

describe('Evidence Module — Download & Preview', () => {
  test('authorized download streams the file and audits the event', async () => {
    const { stream, meta } = await evidenceService.downloadEvidence('ev-1', officer(), createMockReq(officer()));
    expect(meta.mimeType).toBe('application/pdf');
    expect(meta.fileSize).toBe(2048);
    expect(meta.originalFileName).toBe('phone-extraction.pdf');
    expect(stream.readable).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_DOWNLOADED,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('auditor (no download permission) is blocked at 403', async () => {
    await expect(evidenceService.downloadEvidence('ev-1', auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('sealed evidence can still be downloaded (UI restriction is via access flags)', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    const { meta } = await evidenceService.downloadEvidence('ev-1', officer(), createMockReq(officer()));
    expect(meta.mimeType).toBe('application/pdf');
  });

  test('super admin can download sealed evidence', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    const { stream } = await evidenceService.downloadEvidence('ev-1', admin(), createMockReq(admin()));
    expect(stream.readable).toBe(true);
  });

  test('non-previewable file type returns 415 for preview', async () => {
    allEvidence[0].mimeType = 'video/mp4';
    await expect(evidenceService.previewEvidence('ev-1', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 415 });
  });

  test('previewable PDF streams inline', async () => {
    const { stream, meta } = await evidenceService.previewEvidence('ev-1', officer(), createMockReq(officer()));
    expect(stream.readable).toBe(true);
    expect(meta.mimeType).toBe('application/pdf');
  });
});

describe('Evidence Module — Update & Sensitivity', () => {
  test('update modifies allowed fields and audits the event', async () => {
    const ev = await evidenceService.updateEvidence('ev-1', { title: 'Updated phone extraction', category: 'Digital' }, officer(), createMockReq(officer()));
    expect(ev.title).toBe('Updated phone extraction');
    expect(ev.category).toBe('Digital');
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_UPDATED,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('protected fields cannot be modified via update', async () => {
    await expect(evidenceService.updateEvidence('ev-1', { status: EVIDENCE_STATUSES.SEALED }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
    await expect(evidenceService.updateEvidence('ev-1', { fileHash: { hash: 'x' } }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
    await expect(evidenceService.updateEvidence('ev-1', { caseId: 'case-b' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('no valid fields provided returns 400', async () => {
    await expect(evidenceService.updateEvidence('ev-1', {}, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('updates are blocked while evidence is sealed (non-admin)', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    await expect(evidenceService.updateEvidence('ev-1', { title: 'try' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('updates are allowed for super admin on sealed evidence', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    const ev = await evidenceService.updateEvidence('ev-1', { title: 'admin rename' }, admin(), createMockReq(admin()));
    expect(ev.title).toBe('admin rename');
  });

  test('sensitivity increase above clearance is rejected', async () => {
    await expect(evidenceService.updateEvidence('ev-1', { sensitivity: SENSITIVITY_LEVELS.HIGHLY_CLASSIFIED }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('sensitivity above the case is rejected', async () => {
    await expect(evidenceService.updateEvidence('ev-1', { sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL }, senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('sensitivity change is audited', async () => {
    const caseA = allCases.find((c) => c._id === 'case-a');
    const origCaseSens = caseA.sensitivity;
    caseA.sensitivity = SENSITIVITY_LEVELS.SENSITIVE;
    try {
      const ev = await evidenceService.updateEvidence('ev-1', { sensitivity: SENSITIVITY_LEVELS.SENSITIVE }, admin(), createMockReq(admin()));
      expect(ev.sensitivity).toBe(SENSITIVITY_LEVELS.SENSITIVE);
      expect(auditService.log).toHaveBeenCalledWith(
        AUDIT_EVENTS.EVIDENCE_SENSITIVITY_CHANGED,
        users.sa._id,
        'Evidence',
        'ev-1',
        expect.objectContaining({ sensitivity: SENSITIVITY_LEVELS.SENSITIVE }),
        expect.anything()
      );
    } finally {
      caseA.sensitivity = origCaseSens;
      allEvidence.find((e) => e._id === 'ev-1').sensitivity = SENSITIVITY_LEVELS.NORMAL;
    }
  });
});

describe('Evidence Module — Chain of Custody Lifecycle', () => {
  test('registered evidence gets a hash-linked custody event chain', async () => {
    // ev-1 already has one seed custody event; append a second through the service
    await evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'Hand off for analysis' }, forensic(), createMockReq(forensic()));
    const ledger = allEvents.filter((e) => String(e.evidenceId) === 'ev-1');
    expect(ledger.length).toBeGreaterThanOrEqual(2);
    expect(ledger[0].previousEventHash).toBeNull();
    expect(ledger[1].previousEventHash).toBe(ledger[0].eventHash);
  });

  test('transfer marks status TRANSFERRED but keeps custodian until acceptance', async () => {
    const ev = await evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'For forensic analysis' }, forensic(), createMockReq(forensic()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.TRANSFERRED);
    expect(String(ev.currentCustodian._id || ev.currentCustodian)).toBe(users.officer._id);
    const evDoc = allEvidence.find((e) => e._id === 'ev-1');
    expect(evDoc.status).toBe(EVIDENCE_STATUSES.TRANSFERRED);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_TRANSFERRED,
      users.forensic._id,
      'Evidence',
      'ev-1',
      expect.objectContaining({ toCustodian: users.other._id }),
      expect.anything()
    );
  });

  test('transfer without EVIDENCE_TRANSFER permission is rejected (auditor)', async () => {
    await expect(evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'x' }, auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('transfer to self is rejected', async () => {
    await expect(evidenceService.transferEvidence('ev-1', { toCustodian: users.forensic._id, reason: 'x' }, forensic(), createMockReq(forensic()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('transfer to an inactive user is rejected', async () => {
    users.inactive = { _id: 'u-inactive', name: 'Gone', email: 'gone@capstone.com', role: ROLES.INVESTIGATION_OFFICER, permissions: [], isActive: false };
    await expect(evidenceService.transferEvidence('ev-1', { toCustodian: 'u-inactive', reason: 'x' }, forensic(), createMockReq(forensic()))).rejects.toMatchObject({ statusCode: 400 });
    delete users.inactive;
  });

  test('acceptance is restricted to the intended recipient', async () => {
    const otherUser = { id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] };
    await evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'Hand off' }, forensic(), createMockReq(forensic()));
    await expect(evidenceService.acceptTransfer('ev-1', {}, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    const accepted = await evidenceService.acceptTransfer('ev-1', {}, otherUser, createMockReq(otherUser));
    expect(accepted.status).toBe(EVIDENCE_STATUSES.IN_CUSTODY);
    const evDoc = allEvidence.find((e) => e._id === 'ev-1');
    expect(String(evDoc.currentCustodian._id || evDoc.currentCustodian)).toBe(users.other._id);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_ACCEPTED,
      users.other._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('acceptance requires a pending transferred status', async () => {
    await expect(evidenceService.acceptTransfer('ev-1', {}, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('release clears custody and appends EVIDENCE_RELEASED event', async () => {
    const ev = await evidenceService.releaseEvidence('ev-1', { reason: 'Returned to source' }, officer(), createMockReq(officer()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.RELEASED);
    expect(ev.currentCustodian).toBeNull();
    expect(allEvents.some((e) => e.eventType === CUSTODY_EVENT_TYPES.EVIDENCE_RELEASED && e.evidenceId === 'ev-1')).toBe(true);
  });

  test('return sets status RETURNED and keeps/assigns custodian', async () => {
    const ev = await evidenceService.returnEvidence('ev-1', { reason: 'Return to owner', toCustodian: users.other._id }, officer(), createMockReq(officer()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.RETURNED);
    const evDoc = allEvidence.find((e) => e._id === 'ev-1');
    expect(String(evDoc.currentCustodian._id || evDoc.currentCustodian)).toBe(users.other._id);
  });

  test('examination lifecycle transitions through UNDER_EXAMINATION back to IN_CUSTODY', async () => {
    const started = await evidenceService.startExamination('ev-1', { purpose: 'Hash comparison' }, officer(), createMockReq(officer()));
    expect(started.status).toBe(EVIDENCE_STATUSES.UNDER_EXAMINATION);
    expect(started.examination.purpose).toBe('Hash comparison');

    const completed = await evidenceService.completeExamination('ev-1', { resultReference: 'LAB-FOR-001' }, officer(), createMockReq(officer()));
    expect(completed.status).toBe(EVIDENCE_STATUSES.IN_CUSTODY);
    expect(allEvents.some((e) => e.eventType === CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_STARTED && e.evidenceId === 'ev-1')).toBe(true);
    expect(allEvents.some((e) => e.eventType === CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_COMPLETED && e.evidenceId === 'ev-1')).toBe(true);
  });

  test('complete examination requires UNDER_EXAMINATION status', async () => {
    await expect(evidenceService.completeExamination('ev-1', {}, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('officer without EVIDENCE_SEAL cannot seal evidence', async () => {
    await expect(evidenceService.sealEvidence('ev-1', { reason: 'seal' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('senior officer seals evidence and appends EVIDENCE_SEALED event', async () => {
    const ev = await evidenceService.sealEvidence('ev-1', { reason: 'Pending court order' }, senior(), createMockReq(senior()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.SEALED);
    const evDoc = allEvidence.find((e) => e._id === 'ev-1');
    expect(evDoc.sealedBy).toBe(users.senior._id);
    expect(allEvents.some((e) => e.eventType === CUSTODY_EVENT_TYPES.EVIDENCE_SEALED && e.evidenceId === 'ev-1')).toBe(true);
  });

  test('sealed evidence blocks custody actions for non-admin', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    await expect(evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'x' }, forensic(), createMockReq(forensic()))).rejects.toMatchObject({ statusCode: 403 });
    await expect(evidenceService.releaseEvidence('ev-1', { reason: 'x' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    await expect(evidenceService.startExamination('ev-1', { purpose: 'x' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('unseal requires the original sealer or super admin', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    allEvidence[0].sealedBy = users.senior._id;
    await expect(evidenceService.unsealEvidence('ev-1', { reason: 'court ok' }, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    const ev = await evidenceService.unsealEvidence('ev-1', { reason: 'court ok' }, senior(), createMockReq(senior()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.IN_CUSTODY);
  });

  test('unseal requires a reason', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.SEALED;
    allEvidence[0].sealedBy = users.senior._id;
    await expect(evidenceService.unsealEvidence('ev-1', {}, senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('archive requires EVIDENCE_ARCHIVE permission', async () => {
    await expect(evidenceService.archiveEvidence('ev-1', {}, officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('senior officer archives evidence and appends event', async () => {
    const ev = await evidenceService.archiveEvidence('ev-1', { reason: 'Case closed' }, senior(), createMockReq(senior()));
    expect(ev.status).toBe(EVIDENCE_STATUSES.ARCHIVED);
    expect(allEvents.some((e) => e.eventType === CUSTODY_EVENT_TYPES.EVIDENCE_ARCHIVED && e.evidenceId === 'ev-1')).toBe(true);
    await expect(evidenceService.archiveEvidence('ev-1', {}, senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 400 });
  });

  test('archived evidence blocks custody actions', async () => {
    allEvidence[0].status = EVIDENCE_STATUSES.ARCHIVED;
    await expect(evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'x' }, forensic(), createMockReq(forensic()))).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Evidence Module — Integrity & Chain Verification', () => {
  test('verifyEvidenceIntegrity flags intact file', async () => {
    const storedHash = sha256(Buffer.from('default-content'));
    allEvidence[0].fileHash.hash = storedHash;
    const result = await evidenceService.verifyEvidenceIntegrity('ev-1', officer(), createMockReq(officer()));
    expect(result.intact).toBe(true);
    expect(result.calculatedHash).toBe(storedHash);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_INTEGRITY_CHECKED,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.objectContaining({ intact: true }),
      expect.anything()
    );
  });

  test('verifyEvidenceIntegrity flags hash mismatch and records tamper', async () => {
    allEvidence[0].fileHash.hash = 'different-stored-hash';
    const result = await evidenceService.verifyEvidenceIntegrity('ev-1', officer(), createMockReq(officer()));
    expect(result.intact).toBe(false);
    expect(allEvidence[0].integrityStatus).toBe('MISMATCH');
    expect(allEvidence[0].tamperFlaggedAt).toBeTruthy();
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_INTEGRITY_MISMATCH,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.objectContaining({ reason: 'HASH_MISMATCH' }),
      expect.anything()
    );
  });

  test('verifyEvidenceIntegrity flags a missing file', async () => {
    storage.exists.mockResolvedValue(false);
    const result = await evidenceService.verifyEvidenceIntegrity('ev-1', officer(), createMockReq(officer()));
    expect(result.intact).toBe(false);
    expect(result.missingFile).toBe(true);
    expect(allEvidence[0].integrityStatus).toBe('FILE_MISSING');
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_INTEGRITY_MISMATCH,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.objectContaining({ reason: 'FILE_MISSING' }),
      expect.anything()
    );
  });

  test('auditor lacks EVIDENCE_VERIFY_INTEGRITY', async () => {
    await expect(evidenceService.verifyEvidenceIntegrity('ev-1', auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('verifyChain reports a valid chain when every link checks out', async () => {
    const result = await evidenceService.verifyEvidenceChain('ev-1', officer(), createMockReq(officer()));
    expect(result.valid).toBe(true);
    expect(result.eventsChecked).toBeGreaterThanOrEqual(1);
    expect(result.brokenAt).toBeNull();
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_CHAIN_VERIFIED,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.objectContaining({ valid: true }),
      expect.anything()
    );
  });

  test('a tampered chain event is detected', async () => {
    // tamper with the stored hash of the last event
    const ledger = allEvents.filter((e) => String(e.evidenceId) === 'ev-1');
    const last = ledger[ledger.length - 1];
    last.eventHash = 'tampered-hash';

    const result = await evidenceService.verifyEvidenceChain('ev-1', officer(), createMockReq(officer()));
    expect(result.valid).toBe(false);
    expect(result.eventsChecked).toBeGreaterThanOrEqual(1);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_CHAIN_INTEGRITY_FAILURE,
      users.officer._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('a broken previous hash link is detected', async () => {
    const ledger = allEvents.filter((e) => String(e.evidenceId) === 'ev-1');
    ledger[1].previousEventHash = 'wrong-previous';
    const result = await evidenceService.verifyEvidenceChain('ev-1', officer(), createMockReq(officer()));
    expect(result.valid).toBe(false);
  });

  test('auditor lacks EVIDENCE_VERIFY_CHAIN', async () => {
    await expect(evidenceService.verifyEvidenceChain('ev-1', auditor(), createMockReq(auditor()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('a full multi-event chain verifies clean', async () => {
    await evidenceService.transferEvidence('ev-1', { toCustodian: users.other._id, reason: 'step1' }, forensic(), createMockReq(forensic()));
    const otherUser = { id: users.other._id, role: ROLES.INVESTIGATION_OFFICER, email: users.other.email, permissions: [] };
    await evidenceService.acceptTransfer('ev-1', {}, otherUser, createMockReq(otherUser));
    await evidenceService.startExamination('ev-1', { purpose: 'analyze' }, otherUser, createMockReq(otherUser));
    await evidenceService.completeExamination('ev-1', {}, otherUser, createMockReq(otherUser));
    const result = await evidenceService.verifyEvidenceChain('ev-1', officer(), createMockReq(officer()));
    expect(result.valid).toBe(true);
    expect(result.eventsChecked).toBeGreaterThanOrEqual(5);
  });
});

describe('Evidence Module — Administrative & Dashboard', () => {
  test('only SUPER_ADMIN can delete evidence', async () => {
    await expect(evidenceService.deleteEvidence('ev-1', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 403 });
    await expect(evidenceService.deleteEvidence('ev-1', senior(), createMockReq(senior()))).rejects.toMatchObject({ statusCode: 403 });
  });

  test('super admin soft-deletes evidence and audits the event', async () => {
    const result = await evidenceService.deleteEvidence('ev-1', admin(), createMockReq(admin()));
    expect(result.deleted).toBe(true);
    expect(allEvidence.find((e) => e._id === 'ev-1').isActive).toBe(false);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.EVIDENCE_DELETED,
      users.sa._id,
      'Evidence',
      'ev-1',
      expect.anything(),
      expect.anything()
    );
  });

  test('soft-deleted evidence becomes invisible', async () => {
    allEvidence.find((e) => e._id === 'ev-1').isActive = false;
    await expect(evidenceService.getEvidenceById('ev-1', officer(), createMockReq(officer()))).rejects.toMatchObject({ statusCode: 404 });
  });

  test('delete of missing evidence returns 404', async () => {
    await expect(evidenceService.deleteEvidence('ev-missing', admin(), createMockReq(admin()))).rejects.toMatchObject({ statusCode: 404 });
  });

  test('dashboard returns status summary for the user scope', async () => {
    const data = await evidenceService.getDashboard(officer(), createMockReq(officer()));
    expect(data.summary).toHaveProperty('total');
    expect(data.summary).toHaveProperty('inCustody');
    expect(data.summary).toHaveProperty('integrityIssues');
    expect(data.summary.total).toBeGreaterThanOrEqual(1);
  });
});