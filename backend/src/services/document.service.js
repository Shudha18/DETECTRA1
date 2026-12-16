/**
 * Document Service
 *
 * Secure document management integrated with Case Management:
 *  - upload with server-side validation (MIME allowlist, extension, size,
 *    sanitized filenames, SHA-256 hash, duplicate detection)
 *  - ACL: user auth -> RBAC permission -> case access -> document access ->
 *    sensitivity clearance (IDOR protected)
 *  - validated lifecycle (status/aiStatus/verificationStatus transitions)
 *  - versioning (original preserved, new version references parent)
 *  - integrity verification (rehash + compare, no silent hash replacement)
 *  - audit logging for every sensitive event
 *  - clean AI service integration point (no fabricated results)
 */
const path = require('path');
const crypto = require('crypto');
const Document = require('../models/Document');
const DocumentCounter = require('../models/DocumentCounter');
const Case = require('../models/Case');
const AuditLog = require('../models/AuditLog');
const auditService = require('./audit.service');
const storage = require('../storage/storage.service');
const aiService = require('./ai.service');
const {
  ROLES,
  PERMISSIONS,
  AUDIT_EVENTS,
  SEVERITY,
  DOCUMENT_STATUSES,
  DOCUMENT_STATUS_TRANSITIONS,
  AI_STATUSES,
  VERIFICATION_STATUSES,
  SENSITIVITY_LEVELS,
  SENSITIVITY_RANK,
  MIME_ALLOWLIST,
  PREVIEWABLE_MIME_TYPES,
  MAX_FILE_SIZE,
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
} = require('../utils/caseAccess');

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sanitizeDisplayFileName(name) {
  if (!name) return 'document';
  const base = path.basename(String(name).replace(/[\\/]+/g, '/'));
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'document').slice(0, 255);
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
  const size = file.size;
  if (size > MAX_FILE_SIZE) {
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
  return { size, extension, sha256: crypto.createHash('sha256').update(file.buffer).digest('hex') };
}

async function logAccessDenied(user, documentId, req, detail) {
  try {
    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_UNAUTHORIZED_ACCESS_ATTEMPT,
      user ? user.id : null,
      'Document',
      documentId || null,
      { reason: detail || 'no access', email: user ? user.email : null },
      req
    );
  } catch (e) {
    // audit failures must not block the request
  }
}

async function checkDuplicate(hash, size, excludeId) {
  const existing = await Document.findOne({
    'fileHash.hash': hash,
    isActive: true,
    _id: { $ne: excludeId || null },
  }).select('documentNumber title caseId uploadedBy uploadedAt');
  if (existing) {
    return existing;
  }
  return null;
}

function canModifyDocument(user, caseDoc, documentDoc) {
  if (!user || !documentDoc) return false;
  if (!canViewCase(user, caseDoc)) return false;
  if (documentDoc.status === DOCUMENT_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (caseDoc.status === CASE_STATUSES.ARCHIVED && user.role !== ROLES.SUPER_ADMIN) return false;
  if (caseDoc.status === CASE_STATUSES.CLOSED && user.role !== ROLES.SUPER_ADMIN) return false;
  return true;
}

class DocumentService {
  async generateDocumentNumber() {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const counter = await DocumentCounter.findOneAndUpdate(
        { year },
        { $inc: { seq: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      const candidate = `DOC-${year}-${String(counter.seq).padStart(6, '0')}`;
      const exists = await Document.findOne({ documentNumber: candidate }).select('_id');
      if (!exists) return candidate;
    }
    throw httpError('Could not generate a unique document number. Please retry.', 500);
  }

  /**
   * Resolve the case and confirm the user may act on it.
   */
  async assertCaseAvailable(caseId, user, requiredPermission, req, action) {
    if (!hasPermission(user, requiredPermission)) {
      throw httpError('Insufficient permissions.', 403);
    }
    const caseDoc = await Case.findById(caseId).select(
      'title caseNumber status sensitivity createdBy assignedOfficers investigators assignedTeam seniorOfficer superOfficer deleted closedAt archivedAt'
    );
    if (!caseDoc) {
      throw httpError('Case not found.', 404);
    }
    if (caseDoc.deleted && caseDoc.deleted.isDeleted) {
      throw httpError('This case has been deleted and cannot receive documents.', 400);
    }
    if (caseDoc.status === CASE_STATUSES.ARCHIVED) {
      throw httpError('Cannot attach documents to an archived case.', 400);
    }
    if (!canViewCase(user, caseDoc)) {
      await logAccessDenied(user, String(caseId), req, `${action} denied (case access)`);
      throw httpError('You do not have access to this case.', 403);
    }
    return caseDoc;
  }

  /**
   * Upload (or version) a document for an existing case.
   */
  async uploadDocument(data, file, user, req) {
    if (!user || !user.id) {
      throw httpError('Authentication required.', 401);
    }
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_UPLOAD)) {
      throw httpError('Insufficient permissions to upload documents.', 403);
    }

    const caseDoc = await this.assertCaseAvailable(data.caseId, user, PERMISSIONS.CASES_VIEW, req, 'upload');

    const { size, extension, sha256 } = validateFile(file);

    const duplicate = await checkDuplicate(sha256, size, null);
    if (duplicate) {
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_DUPLICATE_DETECTED,
        user.id,
        'Document',
        duplicate._id,
        {
          message: 'Exact duplicate file detected (same SHA-256)',
          fileHash: sha256,
          existingDocumentNumber: duplicate.documentNumber,
          existingCaseId: duplicate.caseId,
        },
        req
      );
      // The HTTP response never reveals the existing record's number or case:
      // those may belong to a case the caller is not cleared to see.
      throw httpError('Duplicate document detected. This exact file was already uploaded.', 409);
    }

    const sensitivity = data.sensitivity || SENSITIVITY_LEVELS.NORMAL;
    if (SENSITIVITY_RANK[sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Insufficient clearance to upload a document at this sensitivity level.', 403);
    }

    const displayName = sanitizeDisplayFileName(file.originalname);
    const storedFileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    const storageReference = storage.buildStoragePath(extension);

    let doc;
    try {
      await storage.save(storageReference, file.buffer);

      const documentNumber = await this.generateDocumentNumber();
      doc = await Document.create({
        documentNumber,
        caseId: caseDoc._id,
        title: data.title,
        description: data.description || undefined,
        documentType: data.documentType,
        category: data.category || undefined,
        originalFileName: displayName,
        storedFileName,
        storageReference,
        mimeType: file.mimetype,
        fileSize: size,
        fileHash: {
          algorithm: 'SHA-256',
          hash: sha256,
          timestamp: new Date(),
          uploadedBy: user.id,
        },
        uploadedBy: user.id,
        sensitivity,
        status: DOCUMENT_STATUSES.UPLOADED,
        aiStatus: AI_STATUSES.NOT_STARTED,
        tags: Array.isArray(data.tags) ? data.tags : [],
        version: 1,
        currentVersion: true,
      });
      // version root points to this base document
      doc.versionRootId = doc._id;
      await doc.save();

      // Index for search (fire-and-forget)
      const searchService = require('./search.service');
      searchService.indexDocument(doc).catch(() => {});
    } catch (error) {
      try {
        await storage.remove(storageReference);
      } catch (e) {
        // best-effort cleanup
      }
      throw error;
    }

    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_UPLOADED,
      user.id,
      'Document',
      doc._id,
      {
        documentNumber: doc.documentNumber,
        caseId: String(caseDoc._id),
        caseNumber: caseDoc.caseNumber,
        title: doc.title,
        documentType: doc.documentType,
        sensitivity: doc.sensitivity,
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        fileHash: sha256,
      },
      req
    );

    // Clean AI integration point — never returns fabricated results.
    aiService.enqueueForProcessing(doc._id).catch(() => {});

    return this.getDocumentById(doc._id, user, req, { auditView: false });
  }

  /**
   * Authorized, paginated document listing. Case access is re-derived from the
   * Case collection so document access can never bypass case authorization.
   */
  async listDocuments(filters = {}, pagination = {}, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) {
      throw httpError('Insufficient permissions to view documents.', 403);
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
      query.status = DOCUMENT_STATUSES.VERIFIED;
    }

    if (filters.caseId) query.caseId = filters.caseId;
    if (filters.documentType) query.documentType = filters.documentType;
    if (filters.category) query.category = filters.category;
    if (filters.status) query.status = filters.status;
    if (filters.sensitivity) query.sensitivity = clampSensitivityFilter(user, filters.sensitivity) || { $in: [] };
    if (filters.uploadedBy) query.uploadedBy = filters.uploadedBy;
    if (filters.verificationStatus) query.verificationStatus = filters.verificationStatus;

    if (filters.search) {
      const rx = { $regex: String(filters.search), $options: 'i' };
      query.$or = [
        { title: rx },
        { documentNumber: rx },
        { description: rx },
        { originalFileName: rx },
        { tags: rx },
      ];
    }

    if (filters.startDate || filters.endDate) {
      query.uploadedAt = {};
      if (filters.startDate) query.uploadedAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.uploadedAt.$lte = new Date(filters.endDate);
    }

    const sortWhitelist = new Set([
      'createdAt', '-createdAt', 'updatedAt', '-updatedAt', 'uploadedAt', '-uploadedAt',
      'title', '-title', 'documentNumber', '-documentNumber', 'documentType', '-documentType',
      'status', '-status', 'sensitivity', '-sensitivity', 'fileSize', '-fileSize', 'version', '-version',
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

    const [docs, total] = await Promise.all([
      Document.find(query)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('uploadedBy', 'name email role department')
        .populate('caseId', 'caseNumber title status sensitivity')
        .lean(),
      Document.countDocuments(query),
    ]);

    const documents = docs.map((d) => this._serialize(d, user, null));

    return {
      documents,
      total,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async _resolveDocument(documentId) {
    return Document.findById(documentId)
      .populate('uploadedBy', 'name email role department')
      .populate('caseId', 'caseNumber title status sensitivity')
      .populate('parentDocumentId', 'documentNumber version title')
      .populate('verifiedBy', 'name email role');
  }

  /**
   * Enforce full access control for a single document. Throws 403 (and audits)
   * when the user cannot access it.
   */
  async _assertCanAccess(documentId, user, req, action) {
    const doc = await this._resolveDocument(documentId);
    if (!doc) throw httpError('Document not found.', 404);
    if (!doc.isActive) {
      await logAccessDenied(user, documentId, req, `${action} denied (deactivated document)`);
      throw httpError('Document not found.', 404);
    }
    // Always load the full case so sensitivity, assignments and soft-delete
    // flags are evaluated exactly like the Case module does.
    const caseIdRef = doc.caseId && doc.caseId._id ? doc.caseId._id : doc.caseId;
    const caseRef = await Case.findById(caseIdRef).select(
      'title caseNumber status sensitivity createdBy assignedOfficers investigators assignedTeam seniorOfficer superOfficer deleted'
    );
    if (!caseRef || (caseRef.deleted && caseRef.deleted.isDeleted)) {
      throw httpError('Document not found.', 404);
    }
    if (!canViewCase(user, caseRef)) {
      await logAccessDenied(user, documentId, req, `${action} denied (case access)`);
      throw httpError('You do not have access to the case this document belongs to.', 403);
    }
    if (SENSITIVITY_RANK[doc.sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      await logAccessDenied(user, documentId, req, `${action} denied (sensitivity clearance)`);
      throw httpError('You do not have the required clearance for this document.', 403);
    }
    if (user.role === ROLES.COURT_USER && doc.status !== DOCUMENT_STATUSES.VERIFIED) {
      await logAccessDenied(user, documentId, req, `${action} denied (court access requires verified document)`);
      throw httpError('You do not have access to this document.', 403);
    }
    return { doc, caseRef };
  }

  async getDocumentById(documentId, user, req, { auditView = true } = {}) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) {
      throw httpError('Insufficient permissions to view documents.', 403);
    }
    const { doc, caseRef } = await this._assertCanAccess(documentId, user, req, 'view');

    const recentActivity = await AuditLog.find({ targetType: 'Document', targetId: String(doc._id) })
      .sort({ timestamp: -1 })
      .limit(15)
      .populate('performedBy', 'name email role')
      .lean()
      .catch(() => []);

    if (auditView) {
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_VIEWED,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, caseId: String(doc.caseId) },
        req
      );
    }

    return {
      ...this._serialize(doc, user, caseRef),
      recentActivity,
      access: this._accessFlags(doc, caseRef, user),
    };
  }

  async downloadDocument(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_DOWNLOAD)) {
      throw httpError('Insufficient permissions to download documents.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'download');

    const stream = storage.createReadStream(doc.storageReference);
    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_DOWNLOADED,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, caseId: String(doc.caseId) },
      req
    );

    return {
      stream,
      meta: {
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        originalFileName: doc.originalFileName || 'document',
      },
    };
  }

  async previewDocument(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) {
      throw httpError('Insufficient permissions to view documents.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'preview');
    if (!PREVIEWABLE_MIME_TYPES.includes(doc.mimeType)) {
      throw httpError('This file type cannot be previewed. Use download instead.', 415);
    }
    const stream = storage.createReadStream(doc.storageReference);
    return {
      stream,
      meta: { mimeType: doc.mimeType, fileSize: doc.fileSize },
    };
  }

  async updateDocument(documentId, updateData, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_UPDATE)) {
      throw httpError('Insufficient permissions to update documents.', 403);
    }
    const { doc, caseRef } = await this._assertCanAccess(documentId, user, req, 'update');
    if (!canModifyDocument(user, caseRef, doc)) {
      throw httpError('This document cannot be modified in its current state.', 403);
    }

    const protectedFields = [
      'caseId', 'documentNumber', 'originalFileName', 'storedFileName', 'storageReference',
      'mimeType', 'fileSize', 'fileHash', 'uploadedBy', 'uploadedAt', 'version',
      'currentVersion', 'parentDocumentId', 'versionRootId', 'status', 'aiStatus',
      'aiResults', 'aiProcessing', 'verificationStatus', 'verifiedBy', 'verifiedAt',
      'deleted', 'createdAt', 'updatedAt', 'documentId',
    ];
    for (const field of protectedFields) {
      if (updateData[field] !== undefined) {
        throw httpError(`Field "${field}" is protected and cannot be modified.`, 400);
      }
    }

    const allowedFields = ['title', 'description', 'documentType', 'category', 'tags'];
    let changed = false;
    allowedFields.forEach((field) => {
      if (updateData[field] !== undefined) {
        doc[field] = updateData[field];
        changed = true;
      }
    });

    if (updateData.sensitivity !== undefined && updateData.sensitivity !== doc.sensitivity) {
      if (!hasPermission(user, PERMISSIONS.DOCUMENTS_SENSITIVITY)) {
        throw httpError('Insufficient permissions to change document sensitivity.', 403);
      }
      if (SENSITIVITY_RANK[updateData.sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
        throw httpError('Insufficient clearance to set this sensitivity level.', 403);
      }
      doc.sensitivity = updateData.sensitivity;
      changed = true;
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_SENSITIVITY_CHANGED,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, sensitivity: doc.sensitivity },
        req
      );
    }

    if (!changed) {
      throw httpError('No valid fields provided to update.', 400);
    }

    await doc.save();
    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_UPDATED,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, updated: updateData },
      req
    );

    return this.getDocumentById(doc._id, user, req, { auditView: false });
  }

  async createVersion(documentId, data, file, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VERSION)) {
      throw httpError('Insufficient permissions to create document versions.', 403);
    }
    const { doc: parent, caseRef } = await this._assertCanAccess(documentId, user, req, 'version');
    if (parent.status === DOCUMENT_STATUSES.ARCHIVED) {
      throw httpError('Cannot version an archived document.', 400);
    }
    if (caseRef.status === CASE_STATUSES.ARCHIVED || (caseRef.deleted && caseRef.deleted.isDeleted)) {
      throw httpError('Cannot attach documents to an archived or deleted case.', 400);
    }

    const { size, extension, sha256 } = validateFile(file);
    const duplicate = await checkDuplicate(sha256, size, parent._id);
    if (duplicate) {
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_DUPLICATE_DETECTED,
        user.id,
        'Document',
        duplicate._id,
        { message: 'Exact duplicate file detected during version creation', fileHash: sha256, existingDocumentNumber: duplicate.documentNumber },
        req
      );
      throw httpError('Duplicate document detected. This exact file was already uploaded.', 409);
    }

    const sensitivity = data.sensitivity || parent.sensitivity;
    if (SENSITIVITY_RANK[sensitivity] > roleClearance(user) && user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Insufficient clearance for this sensitivity level.', 403);
    }

    const displayName = sanitizeDisplayFileName(file.originalname);
    const storedFileName = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    const storageReference = storage.buildStoragePath(extension);

    let version;
    try {
      await storage.save(storageReference, file.buffer);
      const documentNumber = await this.generateDocumentNumber();

      // Preserve the original — the new version references the previous one.
      parent.currentVersion = false;
      await parent.save();

      const parentCaseRef = parent.caseId && parent.caseId._id ? parent.caseId._id : parent.caseId;
      version = await Document.create({
        documentNumber,
        caseId: parentCaseRef,
        title: data.title || parent.title,
        description: data.description !== undefined ? data.description : parent.description,
        documentType: data.documentType || parent.documentType,
        category: data.category !== undefined ? data.category : parent.category,
        originalFileName: displayName,
        storedFileName,
        storageReference,
        mimeType: file.mimetype,
        fileSize: size,
        fileHash: {
          algorithm: 'SHA-256',
          hash: sha256,
          timestamp: new Date(),
          uploadedBy: user.id,
        },
        uploadedBy: user.id,
        sensitivity,
        status: DOCUMENT_STATUSES.UPLOADED,
        aiStatus: AI_STATUSES.NOT_STARTED,
        tags: Array.isArray(data.tags) ? data.tags : (parent.tags || []),
        version: (parent.version || 1) + 1,
        currentVersion: true,
        parentDocumentId: parent._id,
        versionRootId: parent.versionRootId || parent._id,
      });
    } catch (error) {
      parent.currentVersion = true;
      await parent.save().catch(() => {});
      try { await storage.remove(storageReference); } catch (e) { /* best effort */ }
      throw error;
    }

    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_VERSION_CREATED,
      user.id,
      'Document',
      version._id,
      {
        documentNumber: version.documentNumber,
        parentDocumentId: parent._id,
        parentDocumentNumber: parent.documentNumber,
        version: version.version,
      },
      req
    );

    aiService.enqueueForProcessing(version._id).catch(() => {});

    return this.getDocumentById(version._id, user, req, { auditView: false });
  }

  async listVersions(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) {
      throw httpError('Insufficient permissions to view documents.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'version list');
    const rootId = doc.versionRootId || doc._id;
    const versions = await Document.find({ versionRootId: rootId, isActive: true })
      .sort({ version: 1 })
      .populate('uploadedBy', 'name email role')
      .lean();
    return versions.map((d) => this._serialize(d, user, null));
  }

  async verifyDocument(documentId, action, notes, user, req) {
    const { doc, caseRef } = await this._assertCanAccess(documentId, user, req, 'verify');
    if (doc.status === DOCUMENT_STATUSES.ARCHIVED) {
      throw httpError('Cannot run verification on an archived document.', 400);
    }

    const from = doc.status;
    let to = null;
    let event = null;

    switch (action) {
      case 'START_REVIEW':
        if (!hasAnyPermission(user, [PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_APPROVE, PERMISSIONS.DOCUMENTS_REJECT])) {
          throw httpError('Insufficient permissions to start document review.', 403);
        }
        to = DOCUMENT_STATUSES.PENDING_REVIEW;
        event = AUDIT_EVENTS.DOCUMENT_VERIFICATION_STARTED;
        break;
      case 'VERIFY':
        if (!hasAnyPermission(user, [PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_APPROVE])) {
          throw httpError('Insufficient permissions to verify documents.', 403);
        }
        to = DOCUMENT_STATUSES.VERIFIED;
        event = AUDIT_EVENTS.DOCUMENT_VERIFIED;
        break;
      case 'REJECT':
        if (!hasPermission(user, PERMISSIONS.DOCUMENTS_REJECT)) {
          throw httpError('Insufficient permissions to reject documents.', 403);
        }
        if (!notes || !String(notes).trim()) {
          throw httpError('A rejection reason is required.', 400);
        }
        to = DOCUMENT_STATUSES.REJECTED;
        event = AUDIT_EVENTS.DOCUMENT_REJECTED;
        break;
      case 'CORRECTION_REQUIRED':
        if (!hasAnyPermission(user, [PERMISSIONS.DOCUMENTS_APPROVE, PERMISSIONS.DOCUMENTS_REJECT, PERMISSIONS.DOCUMENTS_VERIFY])) {
          throw httpError('Insufficient permissions to mark corrections.', 403);
        }
        to = DOCUMENT_STATUSES.CORRECTION_REQUIRED;
        event = AUDIT_EVENTS.DOCUMENT_CORRECTION_REQUIRED;
        break;
      default:
        throw httpError('Invalid verification action.', 400);
    }

    const allowed = DOCUMENT_STATUS_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
      throw httpError(`Invalid document status transition from ${from} to ${to}.`, 400);
    }

    doc.status = to;
    doc.verificationStatus = to;
    doc.verificationHistory.push({ action, performedBy: user.id, timestamp: new Date(), notes: notes || null });
    if (to === DOCUMENT_STATUSES.VERIFIED) {
      doc.verifiedBy = user.id;
      doc.verifiedAt = new Date();
      doc.rejectionReason = null;
    } else if (to === DOCUMENT_STATUSES.REJECTED || to === DOCUMENT_STATUSES.CORRECTION_REQUIRED) {
      if (notes) doc.rejectionReason = notes;
    }
    await doc.save();

    await auditService.log(
      event,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, from, to, notes: notes || null },
      req
    );

    return this.getDocumentById(doc._id, user, req, { auditView: false });
  }

  async archiveDocument(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_ARCHIVE)) {
      throw httpError('Insufficient permissions to archive documents.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'archive');
    if (doc.status === DOCUMENT_STATUSES.ARCHIVED) {
      throw httpError('Document is already archived.', 400);
    }
    const from = doc.status;
    const allowed = DOCUMENT_STATUS_TRANSITIONS[from] || [];
    if (!allowed.includes(DOCUMENT_STATUSES.ARCHIVED)) {
      throw httpError(`Document cannot be archived from status ${from}.`, 400);
    }
    doc.status = DOCUMENT_STATUSES.ARCHIVED;
    await doc.save();

    // Remove from search index (fire-and-forget)
    const searchService = require('./search.service');
    searchService.removeIndex('DOCUMENT', doc._id).catch(() => {});

    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_ARCHIVED,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, from },
      req
    );

    return this.getDocumentById(doc._id, user, req, { auditView: false });
  }

  async verifyIntegrity(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_INTEGRITY)) {
      throw httpError('Insufficient permissions to verify document integrity.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'integrity check');

    const storedHash = doc.fileHash && doc.fileHash.hash;
    const checkedAt = new Date();
    let calculatedHash = null;
    let intact = false;

    const existsInStorage = await storage.exists(doc.storageReference);
    if (!existsInStorage) {
      doc.integrityStatus = 'FILE_MISSING';
      doc.lastIntegrityCheck = { checkedAt, intact: false, storedHash, calculatedHash: null, checkedBy: user.id };
      doc.tamperFlaggedAt = checkedAt;
      doc.tamperFlaggedBy = user.id;
      await doc.save();
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_INTEGRITY_MISMATCH,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, reason: 'FILE_MISSING', storedHash },
        req
      );
      return { intact: false, storedHash, calculatedHash: null, checkedAt, missingFile: true };
    }

    try {
      calculatedHash = await storage.hashStream(storage.createHashStream(doc.storageReference));
    } catch (error) {
      throw httpError('Integrity check failed while reading the stored file.', 500);
    }

    intact = storedHash === calculatedHash;

    if (!intact) {
      doc.integrityStatus = 'MISMATCH';
      doc.tamperFlaggedAt = checkedAt;
      doc.tamperFlaggedBy = user.id;
      await doc.save();
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_INTEGRITY_MISMATCH,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, storedHash, calculatedHash, reason: 'HASH_MISMATCH' },
        req
      );
    } else {
      doc.integrityStatus = 'INTACT';
      doc.lastIntegrityCheck = { checkedAt, intact: true, storedHash, calculatedHash, checkedBy: user.id };
      await doc.save();
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_HASH_VERIFIED,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, storedHash, checkedAt },
        req
      );
    }

    return { intact, storedHash, calculatedHash, checkedAt };
  }

  async getActivity(documentId, user, req) {
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) {
      throw httpError('Insufficient permissions to view documents.', 403);
    }
    const { doc } = await this._assertCanAccess(documentId, user, req, 'activity');
    const logs = await AuditLog.find({ targetType: 'Document', targetId: String(doc._id) })
      .sort({ timestamp: -1 })
      .limit(50)
      .populate('performedBy', 'name email role')
      .lean()
      .catch(() => []);
    return logs;
  }

  /**
   * Audit an AI-result view (no OCR text / document contents are logged).
   */
  async _logViewAi(user, doc) {
    if (!user || !doc) return;
    await auditService.log(
      AUDIT_EVENTS.AI_VERIFICATION_VIEWED,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, caseId: doc.caseId && doc.caseId._id ? String(doc.caseId._id) : String(doc.caseId), version: doc.version },
      null
    );
  }

  async deleteDocument(documentId, user, req) {
    if (!user || user.role !== ROLES.SUPER_ADMIN) {
      throw httpError('Only SUPER_ADMIN can delete documents.', 403);
    }
    const doc = await Document.findById(documentId);
    if (!doc || !doc.isActive) throw httpError('Document not found.', 404);
    if (doc.legalHold) {
      await auditService.log(
        AUDIT_EVENTS.DOCUMENT_DELETED,
        user.id,
        'Document',
        doc._id,
        { documentNumber: doc.documentNumber, reason: 'legal_hold' },
        req,
        { result: 'FAILURE', reason: 'legal_hold', severity: SEVERITY.MEDIUM }
      );
      throw httpError('Document is under legal hold and cannot be deleted.', 403);
    }
    doc.isActive = false;
    await doc.save();

    // Remove from search index (fire-and-forget)
    const searchService = require('./search.service');
    searchService.removeIndex('DOCUMENT', doc._id).catch(() => {});

    await auditService.log(
      AUDIT_EVENTS.DOCUMENT_DELETED,
      user.id,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber },
      req
    );
    return { _id: doc._id, documentNumber: doc.documentNumber, deleted: true };
  }

  /* ------------------------------ serialization ------------------------------ */

  _accessFlags(doc, caseRef, user) {
    const canViewBase = hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW);
    return {
      canView: canViewBase,
      canDownload: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_DOWNLOAD),
      canPreview: canViewBase && PREVIEWABLE_MIME_TYPES.includes(doc.mimeType),
      canUpdate: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_UPDATE) && canModifyDocument(user, caseRef, doc),
      canCreateVersion: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_VERSION) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED && caseRef && caseRef.status !== CASE_STATUSES.ARCHIVED,
      canVerify: canViewBase && hasAnyPermission(user, [PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_APPROVE]) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED,
      canReject: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_REJECT) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED,
      canArchive: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_ARCHIVE) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED,
      canChangeSensitivity: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_SENSITIVITY) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED,
      canCheckIntegrity: canViewBase && hasPermission(user, PERMISSIONS.DOCUMENTS_INTEGRITY),
      canTriggerAi: canViewBase && hasAnyPermission(user, [PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_UPDATE]) &&
        doc.status !== DOCUMENT_STATUSES.ARCHIVED,
    };
  }

  _serialize(doc, user, caseRef) {
    const caseId = doc.caseId;
    const caseInfo = caseId && (caseId._id || caseId)
      ? { _id: String(caseId._id || caseId), caseNumber: caseId.caseNumber || null, title: caseId.title || null, status: caseId.status || null }
      : (caseRef ? { _id: String(caseRef._id || caseRef.caseId), caseNumber: caseRef.caseNumber || null, title: caseRef.title || null, status: caseRef.status || null } : { _id: null });

    return {
      _id: doc._id,
      documentId: doc.documentId,
      documentNumber: doc.documentNumber,
      caseId,
      case: caseInfo,
      title: doc.title,
      description: doc.description,
      documentType: doc.documentType,
      category: doc.category,
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      fileSize: doc.fileSize,
      fileHash: doc.fileHash
        ? {
            algorithm: doc.fileHash.algorithm,
            hash: doc.fileHash.hash,
            timestamp: doc.fileHash.timestamp,
          }
        : null,
      uploadedBy: doc.uploadedBy,
      uploadedAt: doc.uploadedAt || doc.createdAt,
      status: doc.status,
      sensitivity: doc.sensitivity,
      version: doc.version,
      currentVersion: doc.currentVersion,
      parentDocumentId: doc.parentDocumentId ? String((doc.parentDocumentId._id || doc.parentDocumentId)) : null,
      versionRootId: doc.versionRootId,
      previousVersion: doc.parentDocumentId
        ? { _id: String(doc.parentDocumentId._id || doc.parentDocumentId), documentNumber: doc.parentDocumentId.documentNumber || null, version: doc.parentDocumentId.version || null }
        : null,
      aiStatus: doc.aiStatus,
      aiJobId: doc.aiJobId || null,
      aiProcessedAt: doc.aiProcessedAt || null,
      ocrStatus: doc.ocrStatus || 'PENDING',
      aiResults: doc.aiResults || null,
      aiProcessing: doc.aiProcessing || null,
      quality: doc.quality || null,
      verificationStatus: doc.verificationStatus,
      verifiedBy: doc.verifiedBy,
      verifiedAt: doc.verifiedAt,
      rejectionReason: doc.rejectionReason,
      verificationHistory: doc.verificationHistory || [],
      tags: doc.tags || [],
      metadata: doc.metadata || null,
      integrityStatus: doc.integrityStatus,
      lastIntegrityCheck: doc.lastIntegrityCheck || null,
      tamperFlaggedAt: doc.tamperFlaggedAt || null,
      currentWorkflowState: doc.currentWorkflowState,
      isActive: doc.isActive,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      // Deliberately NOT exposed: storageReference / storedFileName (internal paths)
      access: user ? this._accessFlags(doc, caseRef || doc.caseId, user) : null,
    };
  }
}

module.exports = new DocumentService();