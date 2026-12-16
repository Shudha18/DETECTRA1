/**
 * Evidence Service — secure digital evidence management with an append-only,
 * tamper-evident Chain of Custody.
 *
 * Design mirrors the Document module so authorization, storage, hashing and
 * audit behavior stay consistent:
 *  - upload with server-side validation (MIME allowlist, extension, size,
 *    sanitized filenames, SHA-256, duplicate detection)
 *  - ACL: auth -> RBAC permission -> case access -> evidence access ->
 *    sensitivity clearance (IDOR protected)
 *  - enforced evidence lifecycle (status transition map)
 *  - hash-linked custody chain: every custody event stores its own eventHash
 *    and the previous event's hash; verify-chain recomputes the whole chain
 *  - integrity verification (rehash + compare, no silent hash replacement)
 *  - audit logging for every sensitive operation
 */
const path = require('path');
const crypto = require('crypto');
const Evidence = require('../models/Evidence');
const EvidenceCounter = require('../models/EvidenceCounter');
const ChainOfCustody = require('../models/ChainOfCustody');
const Case = require('../models/Case');
const Document = require('../models/Document');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const auditService = require('./audit.service');
const storage = require('../storage/storage.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  SEVERITY,
  EVIDENCE_STATUSES,
  EVIDENCE_STATUS_TRANSITIONS,
  CUSTODY_EVENT_TYPES,
  SENSITIVITY_LEVELS,
  SENSITIVITY_RANK,
  MAX_FILE_SIZE,
  MIME_ALLOWLIST,
  PREVIEWABLE_MIME_TYPES,
  CASE_STATUSES,
} = require('../utils/constants');
const {
  hasPermission,
  hasAnyPermission,
  roleClearance,
  clearedLevels,
  clampSensitivityFilter,
  canViewCase,
  buildCaseAccessQuery,
  idRef,
} = require('../utils/caseAccess');

const COURT_EVIDENCE_STATUSES = [
  EVIDENCE_STATUSES.REGISTERED,
  EVIDENCE_STATUSES.IN_CUSTODY,
  EVIDENCE_STATUSES.SEALED,
  EVIDENCE_STATUSES.ARCHIVED,
];

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sanitizeDisplayFileName(name) {
  if (!name) return 'evidence';
  const base = path.basename(String(name).replace(/[\\/]+/g, '/'));
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'evidence').slice(0, 255);
}

function validateFile(file) {
  if (!file || !file.buffer) {
    throw httpError('No file uploaded.', 400);
  }
  if (!file.originalname || !file.mimetype) {
    throw httpError('Invalid file metadata.', 400);
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    throw httpError('Uploaded file is empty.', 400);
  }
  if (file.size > MAX_FILE_SIZE) {
    throw httpError(`File exceeds the maximum allowed size of ${Math.floor(MAX_FILE_SIZE / (1024 * 1024))} MB.`, 413);
  }
  const allowedExts = MIME_ALLOWLIST[file.mimetype];
  if (!allowedExts) {
    throw httpError(`File type "${file.mimetype}" is not allowed.`, 400);
  }
  const extension = path.extname(file.originalname || '').toLowerCase();
  if (!extension || !allowedExts.includes(extension)) {
    throw httpError(`File extension "${extension || 'none'}" is not allowed for this file type.`, 400);
  }
  return { size: file.size, extension, sha256: crypto.createHash('sha256').update(file.buffer).digest('hex') };
}

async function logAccessDenied(user, evidenceId, req, detail) {
  try {
    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_UNAUTHORIZED_ACCESS_ATTEMPT,
      user ? user.id : null,
      'Evidence',
      evidenceId || null,
      { reason: detail || 'no access', email: user ? user.email : null },
      req
    );
  } catch (e) {
    // audit failures must not block the request
  }
}

async function checkDuplicate(hash, size, excludeId) {
  const existing = await Evidence.findOne({
    'fileHash.hash': hash,
    isActive: true,
    _id: { $ne: excludeId || null },
  }).select('evidenceNumber title caseId collectedBy createdAt');
  return existing;
}

function canModifyEvidence(user, caseDoc, evidenceDoc) {
  if (!user || !evidenceDoc) return false;
  if (!canViewCase(user, caseDoc)) return false;
  if (evidenceDoc.status === EVIDENCE_STATUSES.SEALED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (evidenceDoc.status === EVIDENCE_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (caseDoc.status === CASE_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (caseDoc.status === CASE_STATUSES.CLOSED && user.role !== ROLES.SUPER_ADMIN) return false;
  return true;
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

/**
 * Deterministic canonical serialization of a custody event. Identity fields are
 * normalized to strings so populated (ObjectId) and plain inputs hash the same.
 */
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

class EvidenceService {
  async generateEvidenceNumber() {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const counter = await EvidenceCounter.findOneAndUpdate(
        { year },
        { $inc: { seq: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      const candidate = `EVD-${year}-${String(counter.seq).padStart(6, '0')}`;
      const exists = await Evidence.findOne({ evidenceNumber: candidate }).select('_id');
      if (!exists) return candidate;
    }
    throw httpError('Could not generate a unique evidence number. Please retry.', 500);
  }

  /* ------------------------------ access core ------------------------------ */

  async assertCaseAvailable(caseId, user, requiredPermission, req, action) {
    if (!hasPermission(user, requiredPermission)) {
      throw httpError('Insufficient permissions.', 403);
    }
    const caseDoc = await Case.findById(caseId).select(
      'title caseNumber status sensitivity createdBy assignedOfficers investigators assignedTeam seniorOfficer superOfficer deleted closedAt archivedAt'
    );
    if (!caseDoc) throw httpError('Case not found.', 404);
    if (caseDoc.deleted && caseDoc.deleted.isDeleted) {
      throw httpError('This case has been deleted and cannot receive evidence.', 400);
    }
    if (caseDoc.status === CASE_STATUSES.ARCHIVED) {
      throw httpError('Cannot attach evidence to an archived case.', 400);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, String(caseId), req, `${action} denied (case access)`);
      throw httpError('You do not have access to this case.', 403);
    }
    return caseDoc;
  }

  async _resolveEvidence(id) {
    return Evidence.findById(id)
      .populate('caseId', 'caseNumber title status sensitivity')
      .populate('collectedBy', 'name email role department')
      .populate('currentCustodian', 'name email role department')
      .populate('createdBy', 'name email role')
      .populate('parentEvidenceId', 'evidenceNumber title')
      .populate('sourceDocumentId', 'documentNumber title');
  }

  async _assertCanAccess(evidenceId, user, req, action) {
    const evidence = await this._resolveEvidence(evidenceId);
    if (!evidence || !evidence.isActive) {
      throw httpError('Evidence not found.', 404);
    }
    const caseIdRef = evidence.caseId && evidence.caseId._id ? evidence.caseId._id : evidence.caseId;
    const caseRef = await Case.findById(caseIdRef).select(
      'title caseNumber status sensitivity createdBy assignedOfficers investigators assignedTeam seniorOfficer superOfficer deleted'
    );
    if (!caseRef || (caseRef.deleted && caseRef.deleted.isDeleted)) {
      throw httpError('Evidence not found.', 404);
    }
    if (!canViewCase(user, caseRef)) {
      await logAccessDenied(user, evidenceId, req, `${action} denied (case access)`);
      throw httpError('You do not have access to the case this evidence belongs to.', 403);
    }
    if (SENSITIVITY_RANK[evidence.sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      await logAccessDenied(user, evidenceId, req, `${action} denied (sensitivity clearance)`);
      throw httpError('You do not have the required clearance for this evidence.', 403);
    }
    if (user.role === ROLES.COURT_USER && !COURT_EVIDENCE_STATUSES.includes(evidence.status)) {
      await logAccessDenied(user, evidenceId, req, `${action} denied (court access restrictions)`);
      throw httpError('You do not have access to this evidence.', 403);
    }
    return { evidence, caseRef };
  }

  /* ------------------------------ custody chain ---------------------------- */

  async _latestCustodyEvent(evidenceId) {
    const latest = await ChainOfCustody.findOne({ evidenceId })
      .sort({ timestamp: -1, createdAt: -1 })
      .select('eventHash eventType toCustodian toCustodianRole');
    return latest;
  }

  /**
   * Append a custody event and compute its hash-linked identity. The chain is
   * append-only: the stored eventHash and previousEventHash are immutable.
   */
  async _appendCustodyEvent({ evidenceId, caseId, eventType, fromCustodian, toCustodian, performedBy, reason, notes, location, integrityHash, metadata }) {
    const performedByRole = performedBy && performedBy.role ? performedBy.role : null;
    const fromRole = fromCustodian && fromCustodian.role ? fromCustodian.role : null;
    const toRole = toCustodian && toCustodian.role ? toCustodian.role : null;

    const previous = await this._latestCustodyEvent(evidenceId);
    const previousEventHash = previous ? previous.eventHash : null;

    const payload = {
      evidenceId: String(evidenceId),
      caseId: String(caseId),
      eventType,
      fromCustodian: fromCustodian ? String(fromCustodian.id || fromCustodian._id || fromCustodian) : null,
      fromCustodianRole: fromRole,
      toCustodian: toCustodian ? String(toCustodian.id || toCustodian._id || toCustodian) : null,
      toCustodianRole: toRole,
      performedBy: String(performedBy.id || performedBy._id),
      performedByRole: performedByRole,
      timestamp: new Date(),
      reason: reason || null,
      notes: notes || null,
      location: location || null,
      integrityHash: integrityHash || null,
      metadata,
      previousEventHash,
    };
    payload.eventHash = computeEventHash(payload);

    return ChainOfCustody.create(payload);
  }

  /**
   * Recompute the full chain for an evidence item and verify every link.
   * Returns { valid, eventsChecked, brokenAt }. Never mutates the chain.
   */
  async verifyChain(evidenceId, user, req) {
    const duplicateAudit = Buffer.alloc(0); // no-op placeholder to keep linter quiet about unused import
    void duplicateAudit;
    const events = await ChainOfCustody.find({ evidenceId }).sort({ timestamp: 1, createdAt: 1 }).lean();
    let valid = true;
    let brokenAt = null;
    let previousHash = null;

    for (let i = 0; i < events.length; i += 1) {
      // 1) must link to the actual previous event
      if (events[i].previousEventHash !== previousHash) {
        valid = false;
        brokenAt = i;
        break;
      }
      // 2) stored eventHash must match a recomputation of the same canonical event
      const recomputed = computeEventHash(events[i]);
      if (recomputed !== events[i].eventHash) {
        valid = false;
        brokenAt = i;
        break;
      }
      previousHash = events[i].eventHash;
    }

    if (valid) {
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_CHAIN_VERIFIED,
        user.id,
        'Evidence',
        evidenceId,
        { eventsChecked: events.length, valid: true },
        req
      );
    } else {
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_CHAIN_VERIFIED,
        user.id,
        'Evidence',
        evidenceId,
        { eventsChecked: events.length, valid: false, brokenAt },
        req
      );
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_CHAIN_INTEGRITY_FAILURE,
        user.id,
        'Evidence',
        evidenceId,
        { eventsChecked: events.length, brokenAt },
        req
      );
    }

    return { valid, eventsChecked: events.length, brokenAt };
  }

  /* ------------------------------ evidence CRUD ---------------------------- */

  async registerEvidence(data, file, user, req) {
    if (!user || !user.id) {
      throw httpError('Authentication required.', 401);
    }
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_CREATE)) {
      throw httpError('Insufficient permissions to register evidence.', 403);
    }

    const caseDoc = await this.assertCaseAvailable(data.caseId, user, PERMISSIONS.CASES_VIEW, req, 'register evidence');

    let parent = null;
    if (data.parentEvidenceId) {
      parent = await this._resolveEvidence(data.parentEvidenceId);
      if (!parent || !parent.isActive) throw httpError('Parent evidence not found.', 404);
      if (String(parent.caseId && (parent.caseId._id || parent.caseId)) !== String(caseDoc._id)) {
        throw httpError('Parent evidence belongs to a different case.', 400);
      }
    }

    let sourceDocument = null;
    if (data.sourceDocumentId) {
      sourceDocument = await Document.findById(data.sourceDocumentId).select('_id title documentNumber caseId');
      if (!sourceDocument || String(sourceDocument.caseId || '') !== String(caseDoc._id)) {
        throw httpError('Source document not found or does not belong to this case.', 400);
      }
    }

    const { size, extension, sha256 } = validateFile(file);

    const duplicate = await checkDuplicate(sha256, size, null);
    if (duplicate) {
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_DUPLICATE_DETECTED,
        user.id,
        'Evidence',
        duplicate._id,
        {
          message: 'Exact duplicate file detected (same SHA-256)',
          fileHash: sha256,
          existingEvidenceNumber: duplicate.evidenceNumber,
          existingCaseId: duplicate.caseId,
        },
        req
      );
      throw httpError('Duplicate evidence detected. This exact file was already registered.', 409);
    }

    const sensitivity = data.sensitivity || SENSITIVITY_LEVELS.NORMAL;
    if (SENSITIVITY_RANK[sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Insufficient clearance to register evidence at this sensitivity level.', 403);
    }
    if (SENSITIVITY_RANK[sensitivity] > SENSITIVITY_RANK[caseDoc.sensitivity]) {
      throw httpError('Evidence sensitivity cannot exceed the case sensitivity.', 400);
    }

    const displayName = sanitizeDisplayFileName(file.originalname);
    const storedFileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    const storageReference = storage.buildStoragePath(extension);

    let evidence;
    try {
      await storage.save(storageReference, file.buffer);
      const evidenceNumber = await this.generateEvidenceNumber();
      evidence = await Evidence.create({
        evidenceNumber,
        caseId: caseDoc._id,
        title: data.title,
        description: data.description || undefined,
        evidenceType: data.evidenceType,
        category: data.category || undefined,
        source: data.source || undefined,
        collectionMethod: data.collectionMethod || undefined,
        collectedBy: user.id,
        collectedAt: data.collectionDate ? new Date(data.collectionDate) : new Date(),
        collectionLocation: data.collectionLocation || undefined,
        originalFileName: displayName,
        storedFileName,
        storageReference,
        mimeType: file.mimetype,
        fileSize: size,
        fileHash: {
          algorithm: 'SHA-256',
          hash: sha256,
          timestamp: new Date(),
          computedBy: user.id,
        },
        status: EVIDENCE_STATUSES.REGISTERED,
        sensitivity,
        currentCustodian: user.id,
        currentCustodianRole: user.role,
        parentEvidenceId: parent ? parent._id : null,
        evidenceRootId: parent ? (parent.evidenceRootId || parent._id) : null,
        isCurrent: true,
        sourceDocumentId: sourceDocument ? sourceDocument._id : null,
        createdBy: user.id,
        tags: Array.isArray(data.tags) ? data.tags : [],
      });
      if (parent) {
        parent.isCurrent = false;
        await parent.save();
      }
    } catch (error) {
      try { await storage.remove(storageReference); } catch (e) { /* best effort */ }
      throw error;
    }

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseDoc._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED,
      fromCustodian: null,
      toCustodian: user,
      performedBy: user,
      reason: data.source ? null : 'Evidence registered',
      notes: data.collectionMethod || null,
      location: data.collectionLocation || null,
      integrityHash: sha256,
      metadata: { evidenceNumber: evidence.evidenceNumber, sourceDocumentId: sourceDocument ? String(sourceDocument._id) : null },
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_REGISTERED,
      user.id,
      'Evidence',
      evidence._id,
      {
        evidenceNumber: evidence.evidenceNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
        title: evidence.title,
        evidenceType: evidence.evidenceType,
        sensitivity: evidence.sensitivity,
        fileHash: sha256,
        fileSize: size,
      },
      req
    );

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexEvidence(evidence).catch(() => {});

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async listEvidence(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }

    const caseQuery = buildCaseAccessQuery(user);
    const allowedCases = await Case.find(caseQuery).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id);

    const query = {
      isActive: true,
      caseId: { $in: allowedCaseIds },
      ...(user.role !== ROLES.SUPER_ADMIN ? { sensitivity: { $in: clearedLevels(user) } } : {}),
    };

    if (user.role === ROLES.COURT_USER) {
      query.status = { $in: COURT_EVIDENCE_STATUSES };
    }

    if (filters.caseId) query.caseId = filters.caseId;
    if (filters.evidenceType) query.evidenceType = filters.evidenceType;
    if (filters.category) query.category = filters.category;
    if (filters.status) query.status = filters.status;
    if (filters.sensitivity) query.sensitivity = clampSensitivityFilter(user, filters.sensitivity) || { $in: [] };
    if (filters.custodian) query.currentCustodian = filters.custodian;
    if (filters.collectedBy) query.collectedBy = filters.collectedBy;
    if (filters.sourceDocumentId) query.sourceDocumentId = filters.sourceDocumentId;

    if (filters.search) {
      const rx = { $regex: String(filters.search), $options: 'i' };
      query.$or = [
        { title: rx },
        { evidenceNumber: rx },
        { description: rx },
        { originalFileName: rx },
        { source: rx },
        { tags: rx },
      ];
    }

    if (filters.startDate || filters.endDate) {
      query.collectedAt = {};
      if (filters.startDate) query.collectedAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.collectedAt.$lte = new Date(filters.endDate);
    }

    const sortWhitelist = new Set([
      'createdAt', '-createdAt', 'updatedAt', '-updatedAt', 'collectedAt', '-collectedAt',
      'title', '-title', 'evidenceNumber', '-evidenceNumber', 'evidenceType', '-evidenceType',
      'status', '-status', 'sensitivity', '-sensitivity', 'fileSize', '-fileSize',
    ]);
    let sort = { createdAt: -1 };
    if (filters.sortBy) {
      const raw = String(filters.sortBy).trim();
      const key = raw.startsWith('-') ? raw.slice(1) : raw;
      const synthesized = sortWhitelist.has(raw) ? raw : (sortWhitelist.has(`-${key}`) ? `-${key}` : 'createdAt');
      if (synthesized === 'createdAt') sort = { createdAt: -1 };
      else if (synthesized.startsWith('-')) sort = { [synthesized.slice(1)]: -1 };
      else sort = { [synthesized]: 1 };
    }

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Evidence.find(query)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('caseId', 'caseNumber title status sensitivity')
        .populate('collectedBy', 'name email role department')
        .populate('currentCustodian', 'name email role department')
        .lean(),
      Evidence.countDocuments(query),
    ]);

    return {
      evidence: items.map((e) => this._serialize(e, user)),
      total,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async getEvidenceById(evidenceId, user, req, { auditView = true } = {}) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'view');

    const [custody, recentActivity] = await Promise.all([
      ChainOfCustody.find({ evidenceId: String(evidence._id) })
        .sort({ timestamp: 1, createdAt: 1 })
        .limit(200)
        .populate('fromCustodian', 'name email role')
        .populate('toCustodian', 'name email role')
        .populate('performedBy', 'name email role')
        .lean(),
      AuditLog.find({ targetType: 'Evidence', targetId: String(evidence._id) })
        .sort({ timestamp: -1 })
        .limit(15)
        .populate('performedBy', 'name email role')
        .lean()
        .catch(() => []),
    ]);

    if (auditView) {
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_VIEWED,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id) },
        req
      );
    }

    return {
      ...this._serialize(evidence, user, caseRef),
      custody,
      recentActivity,
      access: this._accessFlags(evidence, caseRef, user),
    };
  }

  async getCustody(evidenceId, user, req, pagination = {}) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }
    const { evidence } = await this._assertCanAccess(evidenceId, user, req, 'custody view');
    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(pagination.limit, 10) || 100));
    const skip = (page - 1) * limit;
    const [events, total] = await Promise.all([
      ChainOfCustody.find({ evidenceId: String(evidence._id) })
        .sort({ timestamp: 1, createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .populate('fromCustodian', 'name email role')
        .populate('toCustodian', 'name email role')
        .populate('performedBy', 'name email role'),
      ChainOfCustody.countDocuments({ evidenceId: String(evidence._id) }),
    ]);
    return { events, total, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
  }

  async getActivity(evidenceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }
    const { evidence } = await this._assertCanAccess(evidenceId, user, req, 'activity');
    const logs = await AuditLog.find({ targetType: 'Evidence', targetId: String(evidence._id) })
      .sort({ timestamp: -1 })
      .limit(50)
      .populate('performedBy', 'name email role')
      .lean()
      .catch(() => []);
    return logs;
  }

  async updateEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_UPDATE)) {
      throw httpError('Insufficient permissions to update evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'update');
    if (!canModifyEvidence(user, caseRef, evidence)) {
      throw httpError('This evidence cannot be modified in its current state.', 403);
    }

    const protectedFields = [
      'caseId', 'evidenceNumber', 'originalFileName', 'storedFileName', 'storageReference',
      'mimeType', 'fileSize', 'fileHash', 'collectedBy', 'collectedAt', 'createdBy',
      'createdAt', 'updatedAt', 'status', 'currentCustodian', 'currentCustodianRole',
      'parentEvidenceId', 'evidenceRootId', 'isCurrent', 'sourceDocumentId',
      'integrityStatus', 'lastIntegrityCheck', 'lastIntegrityCheckBy',
      'tamperFlaggedAt', 'tamperFlaggedBy', 'sealedAt', 'sealedBy', 'sealReason',
      'examination', 'evidenceId',
    ];
    for (const field of protectedFields) {
      if (data[field] !== undefined) {
        throw httpError(`Field "${field}" is protected and cannot be modified.`, 400);
      }
    }

    const allowedFields = ['title', 'description', 'evidenceType', 'category', 'source', 'collectionMethod', 'collectionLocation', 'tags'];
    let changed = false;
    allowedFields.forEach((field) => {
      if (data[field] !== undefined) {
        evidence[field] = data[field];
        changed = true;
      }
    });

    if (data.sensitivity !== undefined && data.sensitivity !== evidence.sensitivity) {
      if (!hasPermission(user, PERMISSIONS.EVIDENCE_UPDATE)) {
        throw httpError('Insufficient permissions to change evidence sensitivity.', 403);
      }
      if (SENSITIVITY_RANK[data.sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
        throw httpError('Insufficient clearance to set this sensitivity level.', 403);
      }
      if (SENSITIVITY_RANK[data.sensitivity] > SENSITIVITY_RANK[caseRef.sensitivity]) {
        throw httpError('Evidence sensitivity cannot exceed the case sensitivity.', 400);
      }
      evidence.sensitivity = data.sensitivity;
      changed = true;
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_SENSITIVITY_CHANGED,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, sensitivity: evidence.sensitivity },
        req
      );
    }

    if (!changed) {
      throw httpError('No valid fields provided to update.', 400);
    }

    await evidence.save();
    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_UPDATED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, updated: data },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async downloadEvidence(evidenceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_DOWNLOAD)) {
      throw httpError('Insufficient permissions to download evidence.', 403);
    }
    const { evidence } = await this._assertCanAccess(evidenceId, user, req, 'download');
    const stream = storage.createReadStream(evidence.storageReference);
    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_DOWNLOADED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(evidence.caseId) },
      req
    );
    return {
      stream,
      meta: {
        mimeType: evidence.mimeType,
        fileSize: evidence.fileSize,
        originalFileName: evidence.originalFileName || 'evidence',
      },
    };
  }

  async previewEvidence(evidenceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }
    const { evidence } = await this._assertCanAccess(evidenceId, user, req, 'preview');
    if (!PREVIEWABLE_MIME_TYPES.includes(evidence.mimeType)) {
      throw httpError('This file type cannot be previewed. Use download instead.', 415);
    }
    const stream = storage.createReadStream(evidence.storageReference);
    return { stream, meta: { mimeType: evidence.mimeType, fileSize: evidence.fileSize } };
  }

  /* ------------------------------ custody actions -------------------------- */

  async _requireUnsealed(evidence, user, action) {
    if (evidence.status === EVIDENCE_STATUSES.SEALED) {
      if (user.role === ROLES.SUPER_ADMIN) return;
      throw httpError(`Evidence is sealed; ${action} requires unsealing first.`, 403);
    }
  }

  async _requireNotArchived(evidence) {
    if (evidence.status === EVIDENCE_STATUSES.ARCHIVED) {
      throw httpError('Evidence is archived and cannot take custody actions.', 400);
    }
  }

  async transferEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_TRANSFER)) {
      throw httpError('Insufficient permissions to transfer evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'transfer');
    await this._requireNotArchived(evidence);
    await this._requireUnsealed(evidence, user, 'transfer');

    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.TRANSFERRED) === -1) {
      throw httpError(`Evidence cannot be transferred from status ${evidence.status}.`, 400);
    }

    const toCustodian = await User.findById(data.toCustodian).select('_id name email role department isActive').lean();
    if (!toCustodian || toCustodian.isActive === false) {
      throw httpError('Receiving custodian not found or inactive.', 400);
    }
    if (String(toCustodian._id) === String(evidence.currentCustodian || '') || String(toCustodian._id) === String(user.id)) {
      throw httpError('Receiving custodian must be a different user.', 400);
    }
    if (SENSITIVITY_RANK[evidence.sensitivity] > roleClearance(toCustodian) && toCustodian.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Receiving custodian does not have the required clearance.', 403);
    }

    const fromCustodian = evidence.currentCustodian
      ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
      : null;

    evidence.status = EVIDENCE_STATUSES.TRANSFERRED;
    // currentCustodian is NOT changed until acceptance; the intended recipient
    // is recorded in the chain event so a different user cannot accept.
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_TRANSFERRED,
      fromCustodian,
      toCustodian,
      performedBy: user,
      reason: data.reason,
      notes: data.notes || null,
      location: data.location || null,
      integrityHash: data.integrityHash || evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_TRANSFERRED,
      user.id,
      'Evidence',
      evidence._id,
      {
        evidenceNumber: evidence.evidenceNumber,
        fromCustodian: fromCustodian ? String(fromCustodian._id) : null,
        toCustodian: toCustodian._id,
        caseId: String(caseRef._id),
        reason: data.reason,
      },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async acceptTransfer(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_ACCEPT)) {
      throw httpError('Insufficient permissions to accept evidence custody.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'accept');
    if (evidence.status !== EVIDENCE_STATUSES.TRANSFERRED) {
      throw httpError('This evidence is not pending acceptance.', 400);
    }

    const pending = await this._latestCustodyEvent(evidence._id);
    if (!pending || pending.eventType !== CUSTODY_EVENT_TYPES.EVIDENCE_TRANSFERRED) {
      throw httpError('No pending transfer found for this evidence.', 400);
    }
    if (String(pending.toCustodian) !== String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
      await logAccessDenied(user, evidenceId, req, 'accept denied (not the receiving custodian)');
      throw httpError('Only the receiving custodian may accept this evidence.', 403);
    }

    evidence.status = EVIDENCE_STATUSES.IN_CUSTODY;
    evidence.currentCustodian = user.id;
    evidence.currentCustodianRole = user.role;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_ACCEPTED,
      fromCustodian: user, // accepted by the recipient into their custody
      toCustodian: user,
      performedBy: user,
      reason: data.reason || 'Custody accepted',
      notes: data.notes || null,
      location: data.location || null,
      integrityHash: data.integrityHash || evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_ACCEPTED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), custodian: user.id },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async releaseEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_RELEASE)) {
      throw httpError('Insufficient permissions to release evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'release');
    await this._requireNotArchived(evidence);
    await this._requireUnsealed(evidence, user, 'release');

    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.RELEASED) === -1) {
      throw httpError(`Evidence cannot be released from status ${evidence.status}.`, 400);
    }

    let toCustodian = null;
    if (data.toCustodian) {
      toCustodian = await User.findById(data.toCustodian).select('_id name email role isActive').lean();
      if (!toCustodian || toCustodian.isActive === false) throw httpError('Recipient not found or inactive.', 400);
    }

    const fromCustodian = evidence.currentCustodian
      ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
      : null;

    evidence.status = EVIDENCE_STATUSES.RELEASED;
    evidence.currentCustodian = null;
    evidence.currentCustodianRole = null;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_RELEASED,
      fromCustodian,
      toCustodian,
      performedBy: user,
      reason: data.reason,
      notes: data.notes || null,
      location: data.location || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_RELEASED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), toCustodian: toCustodian ? toCustodian._id : null, reason: data.reason },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async returnEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_RELEASE)) {
      throw httpError('Insufficient permissions to return evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'return');
    await this._requireNotArchived(evidence);
    await this._requireUnsealed(evidence, user, 'return');

    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.RETURNED) === -1) {
      throw httpError(`Evidence cannot be returned from status ${evidence.status}.`, 400);
    }

    let toCustodian = null;
    if (data.toCustodian) {
      toCustodian = await User.findById(data.toCustodian).select('_id name email role isActive').lean();
    }

    const fromCustodian = evidence.currentCustodian
      ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
      : null;

    evidence.status = EVIDENCE_STATUSES.RETURNED;
    evidence.currentCustodian = toCustodian ? toCustodian._id : evidence.currentCustodian || null;
    evidence.currentCustodianRole = toCustodian ? toCustodian.role : evidence.currentCustodianRole || null;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_RETURNED,
      fromCustodian,
      toCustodian,
      performedBy: user,
      reason: data.reason,
      notes: data.notes || null,
      location: data.location || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_RETURNED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), reason: data.reason },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async startExamination(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_EXAMINE)) {
      throw httpError('Insufficient permissions to examine evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'examination');
    await this._requireNotArchived(evidence);
    await this._requireUnsealed(evidence, user, 'examination');

    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.UNDER_EXAMINATION) === -1) {
      throw httpError(`Examination cannot start from status ${evidence.status}.`, 400);
    }

    evidence.status = EVIDENCE_STATUSES.UNDER_EXAMINATION;
    evidence.examination = {
      examinedBy: user.id,
      examinedAt: new Date(),
      purpose: data.purpose,
      notes: data.notes || null,
      resultReference: null,
    };
    await evidence.save();

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexEvidence(evidence).catch(() => {});

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_STARTED,
      fromCustodian: evidence.currentCustodian
        ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
        : null,
      toCustodian: user,
      performedBy: user,
      reason: data.purpose,
      notes: data.notes || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_EXAMINATION_STARTED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), purpose: data.purpose, examinedBy: user.id },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async completeExamination(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_EXAMINE)) {
      throw httpError('Insufficient permissions to complete evidence examination.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'examination');
    if (evidence.status !== EVIDENCE_STATUSES.UNDER_EXAMINATION) {
      throw httpError('Evidence is not under examination.', 400);
    }
    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.IN_CUSTODY) === -1) {
      throw httpError(`Examination cannot complete from status ${evidence.status}.`, 400);
    }

    evidence.status = EVIDENCE_STATUSES.IN_CUSTODY;
    if (evidence.examination) {
      evidence.examination.notes = data.notes || evidence.examination.notes || null;
      evidence.examination.resultReference = data.resultReference || evidence.examination.resultReference || null;
      evidence.examination.completedAt = new Date();
    } else {
      evidence.examination = { examinedBy: user.id, examinedAt: new Date(), completedAt: new Date(), notes: data.notes || null, resultReference: data.resultReference || null };
    }
    await evidence.save();

    // Index for search (fire-and-forget)
    const searchService = require('./search.service');
    searchService.indexEvidence(evidence).catch(() => {});

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_COMPLETED,
      fromCustodian: user,
      toCustodian: evidence.currentCustodian
        ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
        : null,
      performedBy: user,
      reason: 'Examination completed',
      notes: data.notes || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_EXAMINATION_COMPLETED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id) },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async sealEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_SEAL)) {
      throw httpError('Insufficient permissions to seal evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'seal');
    await this._requireNotArchived(evidence);
    if (evidence.status === EVIDENCE_STATUSES.SEALED) {
      throw httpError('Evidence is already sealed.', 400);
    }
    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.SEALED) === -1) {
      throw httpError(`Evidence cannot be sealed from status ${evidence.status}.`, 400);
    }

    evidence.status = EVIDENCE_STATUSES.SEALED;
    evidence.sealedAt = new Date();
    evidence.sealedBy = user.id;
    evidence.sealReason = data.reason || null;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_SEALED,
      fromCustodian: evidence.currentCustodian
        ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
        : null,
      toCustodian: null,
      performedBy: user,
      reason: data.reason,
      notes: data.notes || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_SEALED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), reason: data.reason },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async unsealEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_UNSEAL)) {
      throw httpError('Insufficient permissions to unseal evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'unseal');
    if (evidence.status !== EVIDENCE_STATUSES.SEALED) {
      throw httpError('Evidence is not sealed.', 400);
    }
    if (!data.reason || !String(data.reason).trim()) {
      throw httpError('An unseal reason is required.', 400);
    }
    if (evidence.sealedBy && String(evidence.sealedBy) !== String(user.id) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Only the officer who sealed this evidence (or a SUPER_ADMIN) may unseal it.', 403);
    }

    evidence.status = EVIDENCE_STATUSES.IN_CUSTODY;
    evidence.sealedAt = null;
    evidence.sealedBy = null;
    evidence.sealReason = null;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_UNSEALED,
      fromCustodian: null,
      toCustodian: evidence.currentCustodian
        ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
        : null,
      performedBy: user,
      reason: data.reason,
      notes: data.notes || null,
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_UNSEALED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), reason: data.reason },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  /* ------------------------------ lifecycle -------------------------------- */

  async archiveEvidence(evidenceId, data, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_ARCHIVE)) {
      throw httpError('Insufficient permissions to archive evidence.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'archive');
    if (evidence.status === EVIDENCE_STATUSES.ARCHIVED) {
      throw httpError('Evidence is already archived.', 400);
    }
    const from = EVIDENCE_STATUSES[evidence.status];
    if ((EVIDENCE_STATUS_TRANSITIONS[from] || []).indexOf(EVIDENCE_STATUSES.ARCHIVED) === -1) {
      throw httpError(`Evidence cannot be archived from status ${evidence.status}.`, 400);
    }

    evidence.status = EVIDENCE_STATUSES.ARCHIVED;
    await evidence.save();

    await this._appendCustodyEvent({
      evidenceId: evidence._id,
      caseId: caseRef._id,
      eventType: CUSTODY_EVENT_TYPES.EVIDENCE_ARCHIVED,
      fromCustodian: evidence.currentCustodian
        ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
        : null,
      toCustodian: null,
      performedBy: user,
      reason: data.reason || 'Evidence archived',
      integrityHash: evidence.fileHash.hash,
    });

    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_ARCHIVED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber, caseId: String(caseRef._id), reason: data.reason || null },
      req
    );

    return this.getEvidenceById(evidence._id, user, req, { auditView: false });
  }

  async deleteEvidence(evidenceId, user, req) {
    if (!user || user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Only SUPER_ADMIN can delete evidence.', 403);
    }
    const evidence = await Evidence.findById(evidenceId);
    if (!evidence || !evidence.isActive) throw httpError('Evidence not found.', 404);
    if (evidence.legalHold) {
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_DELETED,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, reason: 'legal_hold' },
        req,
        { result: 'FAILURE', reason: 'legal_hold', severity: SEVERITY.MEDIUM }
      );
      throw httpError('Evidence is under legal hold and cannot be deleted.', 403);
    }
    evidence.isActive = false;
    await evidence.save();
    await auditService.log(
      AUDIT_EVENTS.EVIDENCE_DELETED,
      user.id,
      'Evidence',
      evidence._id,
      { evidenceNumber: evidence.evidenceNumber },
      req
    );
    return { _id: evidence._id, evidenceNumber: evidence.evidenceNumber, deleted: true };
  }

  /* ------------------------------ integrity --------------------------------- */

  async verifyEvidenceIntegrity(evidenceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VERIFY_INTEGRITY)) {
      throw httpError('Insufficient permissions to verify evidence integrity.', 403);
    }
    const { evidence, caseRef } = await this._assertCanAccess(evidenceId, user, req, 'integrity check');

    const storedHash = evidence.fileHash && evidence.fileHash.hash;
    const checkedAt = new Date();
    let calculatedHash = null;
    let intact = false;

    const existsInStorage = await storage.exists(evidence.storageReference);
    if (!existsInStorage) {
      evidence.integrityStatus = 'FILE_MISSING';
      evidence.lastIntegrityCheck = { checkedAt, intact: false, storedHash, calculatedHash: null, checkedBy: user.id };
      evidence.lastIntegrityCheckBy = user.id;
      evidence.tamperFlaggedAt = checkedAt;
      evidence.tamperFlaggedBy = user.id;
      await evidence.save();
      await this._appendCustodyEvent({
        evidenceId: evidence._id,
        caseId: caseRef._id,
        eventType: CUSTODY_EVENT_TYPES.EVIDENCE_INTEGRITY_CHECKED,
        fromCustodian: evidence.currentCustodian
          ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
          : null,
        toCustodian: null,
        performedBy: user,
        reason: 'FILE_MISSING',
        integrityHash: storedHash,
      });
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_INTEGRITY_MISMATCH,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, reason: 'FILE_MISSING', storedHash },
        req
      );
      return { intact: false, storedHash, calculatedHash: null, checkedAt, missingFile: true };
    }

    try {
      calculatedHash = await storage.hashStream(storage.createHashStream(evidence.storageReference));
    } catch (error) {
      throw httpError('Integrity check failed while reading the stored file.', 500);
    }

    intact = storedHash === calculatedHash;

    if (!intact) {
      evidence.integrityStatus = 'MISMATCH';
      evidence.tamperFlaggedAt = checkedAt;
      evidence.tamperFlaggedBy = user.id;
      await evidence.save();
      await this._appendCustodyEvent({
        evidenceId: evidence._id,
        caseId: caseRef._id,
        eventType: CUSTODY_EVENT_TYPES.EVIDENCE_INTEGRITY_CHECKED,
        fromCustodian: evidence.currentCustodian
          ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
          : null,
        toCustodian: null,
        performedBy: user,
        reason: 'HASH_MISMATCH',
        integrityHash: storedHash,
      });
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_INTEGRITY_MISMATCH,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, storedHash, calculatedHash, reason: 'HASH_MISMATCH' },
        req
      );
    } else {
      evidence.integrityStatus = 'INTACT';
      evidence.lastIntegrityCheck = { checkedAt, intact: true, storedHash, calculatedHash, checkedBy: user.id };
      evidence.lastIntegrityCheckBy = user.id;
      await evidence.save();
      await this._appendCustodyEvent({
        evidenceId: evidence._id,
        caseId: caseRef._id,
        eventType: CUSTODY_EVENT_TYPES.EVIDENCE_INTEGRITY_CHECKED,
        fromCustodian: evidence.currentCustodian
          ? { _id: evidence.currentCustodian._id || evidence.currentCustodian, role: evidence.currentCustodianRole }
          : null,
        toCustodian: null,
        performedBy: user,
        reason: 'HASH_MATCH',
        integrityHash: storedHash,
      });
      await auditService.log(
        AUDIT_EVENTS.EVIDENCE_INTEGRITY_CHECKED,
        user.id,
        'Evidence',
        evidence._id,
        { evidenceNumber: evidence.evidenceNumber, storedHash, checkedAt, intact: true },
        req
      );
    }

    return { intact, storedHash, calculatedHash, checkedAt };
  }

  async verifyEvidenceChain(evidenceId, user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VERIFY_CHAIN)) {
      throw httpError('Insufficient permissions to verify the chain of custody.', 403);
    }
    const { evidence } = await this._assertCanAccess(evidenceId, user, req, 'chain verification');
    return this.verifyChain(evidence._id, user, req);
  }

  /* ------------------------------ serialization ---------------------------- */

  _accessFlags(evidence, caseRef, user) {
    const canView = hasPermission(user, PERMISSIONS.EVIDENCE_VIEW);
    const sealed = evidence.status === EVIDENCE_STATUSES.SEALED && user.role !== ROLES.SUPER_ADMIN;
    const archived = evidence.status === EVIDENCE_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN;
    const caseClosed = [CASE_STATUSES.ARCHIVED, CASE_STATUSES.CLOSED].includes(caseRef && caseRef.status) && user.role !== ROLES.SUPER_ADMIN;
    const locked = sealed || archived || caseClosed;
    return {
      canView: canView && !sealed,
      canDownload: canView && hasPermission(user, PERMISSIONS.EVIDENCE_DOWNLOAD) && !sealed,
      canPreview: canView && PREVIEWABLE_MIME_TYPES.includes(evidence.mimeType) && !sealed,
      canUpdate: canView && hasPermission(user, PERMISSIONS.EVIDENCE_UPDATE) && !locked,
      canTransfer: canView && hasPermission(user, PERMISSIONS.EVIDENCE_TRANSFER) && !locked && evidence.status !== EVIDENCE_STATUSES.TRANSFERRED,
      canAccept: canView && hasPermission(user, PERMISSIONS.EVIDENCE_ACCEPT) && evidence.status === EVIDENCE_STATUSES.TRANSFERRED,
      canRelease: canView && hasPermission(user, PERMISSIONS.EVIDENCE_RELEASE) && !locked && ![EVIDENCE_STATUSES.TRANSFERRED, EVIDENCE_STATUSES.RELEASED].includes(evidence.status),
      canReturn: canView && hasPermission(user, PERMISSIONS.EVIDENCE_RELEASE) && !locked && ![EVIDENCE_STATUSES.RETURNED, EVIDENCE_STATUSES.RELEASED, EVIDENCE_STATUSES.TRANSFERRED].includes(evidence.status),
      canExamine: canView && hasPermission(user, PERMISSIONS.EVIDENCE_EXAMINE) && !locked && evidence.status !== EVIDENCE_STATUSES.UNDER_EXAMINATION,
      canSeal: canView && hasPermission(user, PERMISSIONS.EVIDENCE_SEAL) && !locked && evidence.status !== EVIDENCE_STATUSES.SEALED,
      canUnseal: canView && hasPermission(user, PERMISSIONS.EVIDENCE_UNSEAL) && evidence.status === EVIDENCE_STATUSES.SEALED,
      canArchive: canView && hasPermission(user, PERMISSIONS.EVIDENCE_ARCHIVE) && !locked && evidence.status !== EVIDENCE_STATUSES.ARCHIVED,
      canCheckIntegrity: canView && hasPermission(user, PERMISSIONS.EVIDENCE_VERIFY_INTEGRITY) && !sealed,
      canVerifyChain: canView && hasPermission(user, PERMISSIONS.EVIDENCE_VERIFY_CHAIN) && !sealed,
    };
  }

  _serialize(evidence, user, caseRef) {
    const caseId = evidence.caseId;
    const caseInfo = caseId
      ? {
          _id: String((caseId && caseId._id) || caseId),
          caseNumber: caseId.caseNumber || null,
          title: caseId.title || null,
          status: caseId.status || null,
        }
      : { _id: null };

    return {
      _id: evidence._id,
      evidenceId: evidence.evidenceId,
      evidenceNumber: evidence.evidenceNumber,
      caseId,
      case: caseInfo,
      title: evidence.title,
      description: evidence.description,
      evidenceType: evidence.evidenceType,
      category: evidence.category,
      source: evidence.source,
      collectionMethod: evidence.collectionMethod,
      collectedBy: evidence.collectedBy,
      collectedAt: evidence.collectedAt || evidence.createdAt,
      collectionLocation: evidence.collectionLocation,
      originalFileName: evidence.originalFileName,
      mimeType: evidence.mimeType,
      fileSize: evidence.fileSize,
      fileHash: evidence.fileHash
        ? { algorithm: evidence.fileHash.algorithm, hash: evidence.fileHash.hash, timestamp: evidence.fileHash.timestamp }
        : null,
      status: evidence.status,
      sensitivity: evidence.sensitivity,
      currentCustodian: evidence.currentCustodian,
      currentCustodianRole: evidence.currentCustodianRole,
      parentEvidenceId: evidence.parentEvidenceId ? String(idRef(evidence.parentEvidenceId)) : null,
      evidenceRootId: evidence.evidenceRootId,
      previousEvidence: evidence.parentEvidenceId
        ? { _id: String(idRef(evidence.parentEvidenceId)), evidenceNumber: evidence.parentEvidenceId.evidenceNumber || null, title: evidence.parentEvidenceId.title || null }
        : null,
      isCurrent: evidence.isCurrent,
      sourceDocumentId: evidence.sourceDocumentId ? String(idRef(evidence.sourceDocumentId)) : null,
      sourceDocument: evidence.sourceDocumentId
        ? { _id: String(idRef(evidence.sourceDocumentId)), documentNumber: evidence.sourceDocumentId.documentNumber || null, title: evidence.sourceDocumentId.title || null }
        : null,
      integrityStatus: evidence.integrityStatus,
      lastIntegrityCheck: evidence.lastIntegrityCheck || null,
      lastIntegrityCheckBy: evidence.lastIntegrityCheckBy,
      tamperFlaggedAt: evidence.tamperFlaggedAt || null,
      examination: evidence.examination || null,
      sealedAt: evidence.sealedAt || null,
      sealedBy: evidence.sealedBy,
      sealReason: evidence.sealReason,
      createdBy: evidence.createdBy,
      tags: evidence.tags || [],
      metadata: evidence.metadata || null,
      isActive: evidence.isActive,
      createdAt: evidence.createdAt,
      updatedAt: evidence.updatedAt,
      // Deliberately NOT exposed: storageReference / storedFileName
      access: user ? this._accessFlags(evidence, caseRef || evidence.caseId, user) : null,
    };
  }

  /* ------------------------------ dashboard -------------------------------- */

  async dashboard(user, req) {
    const visible = await this.listEvidenceWithoutSerialize({}, { limit: 1000 }, user, req);
    const total = visible.length;
    const count = (pred) => visible.filter(pred).length;
    const summary = {
      total,
      registered: count((e) => e.status === EVIDENCE_STATUSES.REGISTERED),
      inCustody: count((e) => e.status === EVIDENCE_STATUSES.IN_CUSTODY),
      underExamination: count((e) => e.status === EVIDENCE_STATUSES.UNDER_EXAMINATION),
      transferred: count((e) => e.status === EVIDENCE_STATUSES.TRANSFERRED),
      returned: count((e) => e.status === EVIDENCE_STATUSES.RETURNED),
      sealed: count((e) => e.status === EVIDENCE_STATUSES.SEALED),
      released: count((e) => e.status === EVIDENCE_STATUSES.RELEASED),
      archived: count((e) => e.status === EVIDENCE_STATUSES.ARCHIVED),
      integrityIssues: count((e) => ['MISMATCH', 'FILE_MISSING'].includes(e.integrityStatus)),
      integrityChecked: count((e) => e.integrityStatus === 'INTACT'),
    };
    return { summary };
  }

  async listEvidenceWithoutSerialize(filters = {}, pagination = {}, user, req) {
    const caseQuery = buildCaseAccessQuery(user);
    const allowedCases = await Case.find(caseQuery).select('_id').lean();
    const allowedCaseIds = allowedCases.map((c) => c._id);
    const query = {
      isActive: true,
      caseId: { $in: allowedCaseIds },
      ...(user.role !== ROLES.SUPER_ADMIN ? { sensitivity: { $in: clearedLevels(user) } } : {}),
    };
    if (user.role === ROLES.COURT_USER) query.status = { $in: COURT_EVIDENCE_STATUSES };
    if (filters.caseId) query.caseId = filters.caseId;
    const limit = Math.min(1000, Math.max(1, parseInt(pagination.limit, 10) || 15));
    return Evidence.find(query).sort({ createdAt: -1 }).limit(limit).select('status integrityStatus').lean();
  }

  // Alias used by the controller for the dashboard route.
  async getDashboard(user, req) {
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) {
      throw httpError('Insufficient permissions to view evidence.', 403);
    }
    return this.dashboard(user, req);
  }
}

module.exports = new EvidenceService();