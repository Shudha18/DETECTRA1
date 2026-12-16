const crypto = require('crypto');
const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const AuditMeta = require('../models/AuditMeta');
const logger = require('../utils/logger');
const {
  EVENT_CATEGORIES,
  CATEGORY_BY_EVENT,
  SEVERITY,
  SEVERITY_BY_EVENT,
  SECURITY_EVENTS,
} = require('../utils/constants');

const GENESIS_HASH = crypto
  .createHash('sha256')
  .update('CAPSTONE-AUDIT-GENESIS-v1')
  .digest('hex');

const isDBConnected = () => mongoose.connection.readyState === 1;

// Serialize the chain-linking critical section (sequence increment -> previous
// hash lookup -> insert). Without this, concurrent audit writes can commit in
// sequence order that differs from insertion order, leaving stale previous-hash
// links and breaking the tamper-evident chain. An in-process queue is correct
// for single-instance deploys; multi-instance deployments must route audit
// writes through a single writer or use another serialization mechanism.
let auditWriteTail = Promise.resolve();
const enqueueAuditWrite = (fn) => {
  const run = auditWriteTail.then(fn, fn);
  auditWriteTail = run.catch(() => {});
  return run;
};

const normalizeScalar = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('hex');
  if (typeof value === 'object' && typeof value.toHexString === 'function') return value.toHexString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const canonicalString = (record) => {
  const fields = [
    record.eventType || record.action || '',
    record.eventCategory || '',
    record.severity || '',
    record.result || '',
    record.reason || '',
    record.actorRole || '',
    record.performedBy ? String(record.performedBy) : '',
    record.targetType || '',
    record.targetId || '',
    record.resourceType || '',
    record.resourceId || '',
    record.caseId || '',
    record.documentId || '',
    record.evidenceId || '',
    record.workflowId || '',
    record.requestId || '',
    record.sequence !== undefined && record.sequence !== null ? record.sequence : '',
    record.previousEventHash || '',
    record.timestamp ? new Date(record.timestamp).toISOString() : '',
  ];
  return fields.map((v) => normalizeScalar(v)).join('|');
};

const hashRecord = (record) =>
  crypto.createHash('sha256').update(canonicalString(record)).digest('hex');

const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const resolveCategory = (action) => {
  const byEvent = CATEGORY_BY_EVENT[action];
  if (byEvent) return byEvent;
  if (/^CASE|^CASE_|CASE_|^UNAUTHORIZED_CASE/.test(action || '')) return EVENT_CATEGORIES.CASE_MANAGEMENT;
  if (/^DOCUMENT|DOCUMENT_/.test(action || '')) return EVENT_CATEGORIES.DOCUMENT_MANAGEMENT;
  if (/^EVIDENCE|EVIDENCE_/.test(action || '')) return EVENT_CATEGORIES.EVIDENCE_MANAGEMENT;
  if (/^WORKFLOW|WORKFLOW_/.test(action || '')) return EVENT_CATEGORIES.WORKFLOW_MANAGEMENT;
  if (/^AI_|OCR_|^DOCUMENT_CLASSIFIED|^DOCUMENT_ANALYZED/.test(action || '')) return EVENT_CATEGORIES.AI_SERVICES;
  if (/^USER_|^PERMISSION_|^ROLE_|^PASSWORD_/.test(action || '')) return EVENT_CATEGORIES.USER_MANAGEMENT;
  if (/LOGIN|MFA_|TOKEN_|ACCOUNT_/.test(action || '')) return EVENT_CATEGORIES.AUTHENTICATION;
  if (/UNAUTHORIZED|DENIED/.test(action || '')) return EVENT_CATEGORIES.AUTHORIZATION;
  return EVENT_CATEGORIES.SYSTEM;
};

const resolveResult = (action, opts) => {
  if (opts.result) return opts.result;
  if (/FAILED|FAILURE|REJECTED|MISMATCH|DENIED|LOCKED|UNAUTHORIZED/.test(action || '')) return 'FAILURE';
  return 'SUCCESS';
};

const resolveSeverity = (action, result, opts) => {
  if (opts.severity) return opts.severity;
  if (SEVERITY_BY_EVENT[action]) return SEVERITY_BY_EVENT[action];
  if (result === 'FAILURE') return SEVERITY.MEDIUM;
  return SEVERITY.INFO;
};

class AuditService {
  /**
   * Write an audit event into the tamper-evident chain. Safe to call from any
   * service; failures are logged but never thrown.
   */
  async log(action, performedBy, targetType, targetId, details, req, opts = {}) {
    if (!isDBConnected()) {
      logger.debug(`Audit skipped (no database connection): ${action}`);
      return null;
    }

    try {
      const timestamp = new Date();
      const result = resolveResult(action, opts);
      const severity = resolveSeverity(action, result, opts);
      const actorRole = opts.actorRole || (req && req.user && req.user.role) || null;
      const requestId = opts.requestId || (req && (req.requestId || req.id)) || null;
      const str = (v) => (v === null || v === undefined ? null : String(v));
      const caseId = str(
        opts.caseId ||
          (details && details.caseId) ||
          (targetType === 'Case' ? targetId : null)
      );
      const documentId = str(
        opts.documentId ||
          (details && details.documentId) ||
          (targetType === 'Document' ? targetId : null)
      );
      const evidenceId = str(
        opts.evidenceId ||
          (details && details.evidenceId) ||
          (targetType === 'Evidence' ? targetId : null)
      );
      const workflowId = str(
        opts.workflowId ||
          (details && details.workflowId) ||
          (targetType === 'Workflow' || targetType === 'WorkflowInstance' ? targetId : null)
      );

      const entry = await enqueueAuditWrite(async () => {
        const meta = await AuditMeta.findOneAndUpdate(
          { key: 'chain' },
          { $inc: { sequence: 1 } },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        const sequence = meta.sequence;

        const previousRecord = await AuditLog.findOne({ sequence: sequence - 1 })
          .select('eventHash sequence')
          .lean();
        const previousEventHash = previousRecord ? previousRecord.eventHash : GENESIS_HASH;

        const next = {
          action,
          eventType: action,
          eventCategory: resolveCategory(action),
          severity,
          result,
          reason: opts.reason || (details && details.reason) || null,
          actorRole,
          performedBy,
          targetType,
          targetId,
          resourceType: opts.resourceType || targetType || null,
          resourceId: opts.resourceId ? String(opts.resourceId) : targetId ? String(targetId) : null,
          caseId,
          documentId,
          evidenceId,
          workflowId,
          requestId,
          sequence,
          previousEventHash,
          details,
          ipAddress: req ? req.ip || (req.connection && req.connection.remoteAddress) : null,
          userAgent: req && typeof req.get === 'function' ? req.get('User-Agent') : null,
          timestamp,
        };

        next.eventHash = hashRecord(next);

        await AuditLog.create(next);

        return next;
      });

      logger.info(`Audit: ${action} on ${targetType}:${targetId} by ${performedBy}`);

      this.maybeCreateAlerts(entry).catch((err) => {
        logger.error(`Security alert generation error: ${err.message}`);
      });

      return entry;
    } catch (error) {
      logger.error(`Audit log error: ${error.message}`);
      return null;
    }
  }

  /**
   * Fire-and-forget audit write for synchronous middleware deny paths.
   */
  logNoWait(action, performedBy, targetType, targetId, details, req, opts) {
    this.log(action, performedBy, targetType, targetId, details, req, opts).catch((err) => {
      logger.error(`Audit log error: ${err.message}`);
    });
  }

  async getLogs(filters = {}, pagination = {}) {
    const { page = 1, limit = 50 } = pagination;
    const skip = (page - 1) * limit;

    const query = {};

    const match = (key, value, fn) => {
      if (value !== undefined && value !== null && value !== '') query[key] = fn ? fn(value) : value;
    };

    match('action', filters.action);
    match('eventType', filters.eventType);
    match('eventCategory', filters.eventCategory);
    match('severity', filters.severity);
    match('result', filters.result);
    match('actorRole', filters.role || filters.actorRole);
    match('performedBy', filters.performedBy || filters.actorId, (v) =>
      mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(v) : v
    );
    match('requestId', filters.requestId);
    match('resourceType', filters.resourceType);
    match('resourceId', filters.resourceId);
    match('caseId', filters.caseId);
    match('documentId', filters.documentId);
    match('evidenceId', filters.evidenceId);
    match('workflowId', filters.workflowId);

    const from = filters.dateFrom || filters.startDate;
    const to = filters.dateTo || filters.endDate;
    if (from || to) {
      query.timestamp = {};
      if (from) query.timestamp.$gte = new Date(from);
      if (to) query.timestamp.$lte = new Date(to);
    }

    if (filters.search) {
      const pattern = new RegExp(escapeRegExp(String(filters.search)), 'i');
      query.$or = [{ action: pattern }, { reason: pattern }, { targetType: pattern }, { requestId: pattern }];
    }

    const sortField = ['timestamp', 'sequence', 'severity'].includes(filters.sortBy) ? filters.sortBy : 'timestamp';
    const sortOrder = filters.sortOrder === 'asc' ? 1 : -1;

    const mongoQuery = AuditLog.find(query)
      .sort({ [sortField]: sortOrder })
      .skip(skip)
      .limit(limit)
      .populate('performedBy', 'name email role');

    const [logs, total] = await Promise.all([
      mongoQuery,
      AuditLog.countDocuments(query),
    ]);

    return {
      logs,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async getSecurityStats(filters = {}) {
    const windowSeconds = parseInt(filters.windowSeconds, 10) || 24 * 60 * 60;
    const from = filters.from ? new Date(filters.from) : new Date(Date.now() - windowSeconds * 1000);
    const match = { timestamp: { $gte: from } };
    if (filters.severity) match.severity = filters.severity;

    const [total, failedLogins, unauthorizedAttempts, highCritical, bySeverityRows] =
      await Promise.all([
        AuditLog.countDocuments(match),
        AuditLog.countDocuments({ ...match, action: 'LOGIN_FAILED' }),
        AuditLog.countDocuments({
          ...match,
          result: 'FAILURE',
          eventCategory: { $in: ['AUTHORIZATION', 'AUTHENTICATION'] },
        }),
        AuditLog.countDocuments({ ...match, severity: { $in: ['HIGH', 'CRITICAL'] } }),
        AuditLog.aggregate([
          { $match: match },
          { $group: { _id: '$severity', count: { $sum: 1 } } },
        ]),
      ]);

    const bySeverity = {
      INFO: 0,
      LOW: 0,
      MEDIUM: 0,
      HIGH: 0,
      CRITICAL: 0,
      ...Object.fromEntries(bySeverityRows.map((r) => [r._id || 'UNKNOWN', r.count])),
    };

    return {
      window: { from, seconds: windowSeconds },
      total,
      bySeverity,
      failedLogins,
      unauthorizedAttempts,
      highCritical,
      integrity: await this.verifyIntegrity(filters),
    };
  }

  async verifyIntegrity({ checkAll = true } = {}) {
    const records = await AuditLog.find({ sequence: { $gt: 0 } })
      .sort({ sequence: 1 })
      .select(
        'sequence eventHash previousEventHash action eventType eventCategory severity result reason actorRole performedBy targetType targetId timestamp requestId caseId documentId evidenceId workflowId resourceType resourceId'
      )
      .lean();

    if (!records.length) {
      return { valid: true, checked: 0, fullyVerified: true, firstBrokenEvent: null, reason: 'chain is empty' };
    }

    let expectedPrevious = GENESIS_HASH;
    const firstBrokenEvent =
      records.find((record, index) => {
        const ok =
          record.previousEventHash === expectedPrevious &&
          record.eventHash === hashRecord(record);
        if (!ok) return true;
        expectedPrevious = record.eventHash;
        return false;
      }) || null;

    const checked = firstBrokenEvent ? records.indexOf(firstBrokenEvent) + 1 : records.length;

    return {
      valid: !firstBrokenEvent,
      checked,
      fullyVerified: true,
      firstBrokenEvent,
      reason: firstBrokenEvent
        ? `Hash chain broken at event ${firstBrokenEvent.sequence} (${firstBrokenEvent.action})`
        : 'all events verified',
    };
  }

  async maybeCreateAlerts(entry) {
    if (entry.reason === 'audit_alert') return;

    const type = this.alertTypeForEvent(entry);
    if (!type) return;

    const existingOpen = await mongoose.model('SecurityAlert').findOne({
      type,
      status: { $in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      actorId: entry.performedBy || null,
      createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) },
    });
    if (existingOpen) return;

    const alert = await mongoose.model('SecurityAlert').create({
      type,
      severity: entry.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
      actorId: entry.performedBy || null,
      actorEmail: (entry.details && entry.details.email) || null,
      relatedEventIds: [entry._id],
      reason: entry.reason || entry.action,
    });

    await this.log(
      SECURITY_EVENTS.SECURITY_ALERT_CREATED,
      null,
      'SecurityAlert',
      alert.alertId,
      { alertId: alert.alertId, type, severity: alert.severity, reason: entry.reason || entry.action },
      null,
      { reason: 'audit_alert', severity: SEVERITY.MEDIUM, result: 'SUCCESS' }
    );
  }

  alertTypeForEvent(entry) {
    if (entry.action === SECURITY_EVENTS.AUDIT_INTEGRITY_FAILURE) {
      return 'AUDIT_INTEGRITY_FAILURE';
    }
    if (entry.action === 'LOGIN_FAILED') {
      return 'REPEATED_LOGIN_FAILURES';
    }
    if (/UNAUTHORIZED|_UNAUTHORIZED_ACCESS_ATTEMPT|UNAUTHORIZED_ACCESS_ATTEMPT/.test(entry.action || '')) {
      return 'REPEATED_UNAUTHORIZED_ATTEMPTS';
    }
    return null;
  }
}

module.exports = new AuditService();
module.exports.GENESIS_HASH = GENESIS_HASH;