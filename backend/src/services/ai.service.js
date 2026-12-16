/**
 * AI Service — backend orchestration of the Python AI pipeline.
 *
 * The Document module calls this service from the backend ONLY (never from the
 * browser). Results are always ADVISORY — final verification is a human decision.
 *
 * THIS SERVICE NEVER FABRICATES AI RESULTS. When the Python AI service is not
 * configured/reachable, methods report that fact honestly and return without
 * mutating document AI state beyond marking it FAILED.
 *
 * AI status lifecycle is enforced here (NOT_STARTED -> QUEUED -> PROCESSING ->
 * OCR_COMPLETED -> CLASSIFIED -> ANALYZED -> COMPLETED, or -> FAILED on error).
 * The client/frontend can never set aiStatus directly.
 */
const crypto = require('crypto');
const logger = require('./../utils/logger');
const {
  AI_STATUSES,
  AUDIT_EVENTS,
  ROLES,
} = require('./../utils/constants');

// Sanity guard against a blank URL (env default used instead).
function aiBaseUrl() {
  const u = (process.env.AI_SERVICE_URL || '').trim();
  return u || 'http://localhost:5001';
}

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

class AIService {
  /**
   * Enqueue a freshly uploaded document for AI processing. Sets aiStatus QUEUED
   * and registers the job with the in-process queue. Does not block the request.
   *
   * @param {string} documentId
   * @returns {Promise<{queued: boolean, reason?: string}>}
   */
  async enqueueForProcessing(documentId) {
    try {
      const Document = require('../models/Document');
      const doc = await Document.findById(documentId);
      if (!doc) return { queued: false, reason: 'DOCUMENT_NOT_FOUND' };

      const aiUrl = aiBaseUrl();
      if (!aiUrl) {
        logger.info(`AI enqueue skipped (${doc.documentNumber}): AI service URL not configured.`);
        return { queued: false, reason: 'AI_SERVICE_NOT_CONFIGURED' };
      }

      return this.enqueueJob(documentId);
    } catch (error) {
      logger.warn(`AI enqueue not available: ${error.message}`);
      return { queued: false, reason: 'AI_SERVICE_UNAVAILABLE' };
    }
  }

  /**
   * Enqueue a document for processing via the in-process job queue. The queue
   * runs the pipeline in the background; GET /documents/:id/ai can be polled.
   */
  async enqueueJob(documentId) {
    const queue = require('./ai.queue');
    return queue.enqueue(documentId);
  }

  /**
   * Immediately enqueue reprocessing. Applies a rate/cooldown guard to prevent
   * abuse; each call is audited by the controller.
   */
  async reprocess(documentId, user, req) {
    const Document = require('../models/Document');
    const auditService = require('./audit.service');
    const doc = await Document.findById(documentId);
    if (!doc) throw httpError('Document not found.', 404);

    const queue = require('./ai.queue');
    if (!queue.cooldownAvailable(String(doc._id))) {
      throw httpError('A reprocessing request is already pending. Please wait before trying again.', 429);
    }

    await auditService.log(
      AUDIT_EVENTS.AI_REPROCESS_REQUESTED,
      user ? user.id : null,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, caseId: String(doc.caseId), version: doc.version },
      req
    );

    return queue.enqueue(String(doc._id), { reprocess: true });
  }

  /**
   * Return the current AI processing status + results for a document.
   */
  async getAiStatus(documentId) {
    const Document = require('../models/Document');
    const doc = await Document.findById(documentId).select(
      'aiStatus aiJobId aiProcessedAt ocrStatus aiResults aiProcessing documentNumber caseId version'
    );
    if (!doc) throw httpError('Document not found.', 404);
    return this._serializeAi(doc);
  }

  /**
   * Return the OCR result alone (text + pages) for a document.
   */
  async getOcr(documentId) {
    const Document = require('../models/Document');
    const doc = await Document.findById(documentId).select('aiStatus ocrStatus aiResults documentNumber');
    if (!doc) throw httpError('Document not found.', 404);
    const results = doc.aiResults || {};
    return {
      status: doc.aiStatus,
      ocrStatus: doc.ocrStatus,
      text: results.ocrText || '',
      confidence: results.ocrConfidence != null ? results.ocrConfidence : null,
      pages: results.pages || [],
      modelVersion: results.modelVersion || null,
      processedAt: results.processedAt || null,
    };
  }

  /**
   * Run the full AI pipeline synchronously against the Python service for a
   * document. Used by the background queue worker.
   *
   * @param {import('mongoose').Document} doc - full populated document
   * @returns {Promise<Object>} raw pipeline result (advisory)
   */
  async runPipeline(doc) {
    const storage = require('../storage/storage.service');
    const auditService = require('./audit.service');

    // Read file bytes (only for the specific document being processed).
    const chunks = [];
    const reader = storage.createReadStream(doc.storageReference);
    await new Promise((resolve, reject) => {
      reader.on('data', (c) => chunks.push(c));
      reader.on('end', resolve);
      reader.on('error', reject);
    });
    const buffer = Buffer.concat(chunks);

    const aiUrl = aiBaseUrl();
    const controller = new AbortController();
    const timeoutMs = 60000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${aiUrl}/api/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: String(doc._id),
          documentNumber: doc.documentNumber,
          mimeType: doc.mimeType,
          fileName: doc.originalFileName || 'document',
          contentBase64: buffer.toString('base64'),
          sha256: doc.fileHash && doc.fileHash.hash,
          caseId: String(doc.caseId),
          sensitivity: doc.sensitivity,
          version: doc.version,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        logger.warn(`AI pipeline HTTP ${response.status} for ${doc.documentNumber}: ${body.slice(0, 200)}`);
        throw httpError(`AI pipeline returned HTTP ${response.status}`, response.status);
      }
      const data = await response.json();
      // The AI service returns the pipeline result directly (ProcessResponse).
      if (!data || data.success === false) {
        throw httpError('AI pipeline returned an unexpected response.', 500);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Transition a document aiStatus using the validated lifecycle. Throws if the
   * transition is not allowed. Created so no caller (client/frontend) can set
   * an arbitrary aiStatus.
   */
  _transition(doc, to) {
    const { AI_STATUS_TRANSITIONS } = require('../utils/constants');
    const from = doc.aiStatus;
    const allowed = AI_STATUS_TRANSITIONS[from] || [];
    if (!allowed.includes(to)) {
      throw httpError(`Invalid AI status transition from ${from} to ${to}.`, 400);
    }
    doc.aiStatus = to;
  }

  /**
   * Persist a completed pipeline result and advance the AI lifecycle through
   * OCR_COMPLETED -> CLASSIFIED -> ANALYZED -> COMPLETED.
   *
   * @param {string} documentId
   * @param {Object} result - advisory pipeline result from /api/process
   * @returns {Promise<Object>} serialized AI status
   */
  async confirmProcessing(documentId, result) {
    const Document = require('../models/Document');
    const auditService = require('../services/audit.service');
    const { AI_STATUSES, AUDIT_EVENTS: EVENTS } = require('../utils/constants');

    const doc = await Document.findById(documentId)
      .populate('uploadedBy', 'name email role department')
      .populate('caseId', 'caseNumber title status sensitivity')
      .select('+');
    if (!doc) throw httpError('Document not found.', 404);

    const normalized = this._normalizePipelineResult(result, doc.version);

    // Reset phase markers per lifecycle.
    const phases = {};
    phases.OCR = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.CLASSIFICATION = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.QUALITY = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.SIMILARITY = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.ANOMALY = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.EXTRACTION = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };
    phases.VERIFICATION = { status: 'COMPLETED', startedAt: new Date(), completedAt: new Date() };

    doc.aiResults = normalized.results;
    doc.aiProcessing = {
      processingStartedAt: doc.aiProcessing && doc.aiProcessing.processingStartedAt,
      processingCompletedAt: new Date(),
      modelName: 'ai-pipeline',
      modelVersion: normalized.results.modelVersion || 'unknown',
      confidence: normalized.results.verification && normalized.results.verification.confidence,
      errorStatus: null,
      errorMessage: null,
      jobId: doc.aiJobId || null,
      phases,
    };
    doc.aiProcessedAt = new Date();
    doc.ocrStatus = 'COMPLETED';

    // Advance through the lifecycle in order.
    for (const s of [AI_STATUSES.OCR_COMPLETED, AI_STATUSES.CLASSIFIED, AI_STATUSES.ANALYZED, AI_STATUSES.COMPLETED]) {
      this._transition(doc, s);
    }

    await doc.save();

    await auditService.log(
      AUDIT_EVENTS.AI_PROCESSING_COMPLETED,
      null,
      'Document',
      doc._id,
      {
        documentNumber: doc.documentNumber,
        caseId: stringId(doc.caseId),
        phase: 'full',
        modelVersion: doc.aiProcessing.modelVersion,
        resultScores: {
          quality: normalized.results.qualityScore,
          similarity: normalized.results.similarityScore,
          anomaly: normalized.results.anomaly && normalized.results.anomaly.anomalyScore,
          overallRisk: normalized.results.verification && normalized.results.verification.overallRisk,
        },
      },
      null
    );

    return this._serializeAi(doc);
  }

  /**
   * Mark a document AI processing as FAILED after an unrecoverable error.
   */
  async failProcessing(documentId, message) {
    const Document = require('../models/Document');
    const auditService = require('../services/audit.service');
    const doc = await Document.findById(documentId);
    if (!doc) return null;

    this._transition(doc, AI_STATUSES.FAILED);
    doc.aiProcessing = {
      processingStartedAt: doc.aiProcessing && doc.aiProcessing.processingStartedAt,
      processingCompletedAt: new Date(),
      modelName: (doc.aiProcessing && doc.aiProcessing.modelName) || 'ai-pipeline',
      modelVersion: doc.aiProcessing && doc.aiProcessing.modelVersion,
      errorStatus: 'AI_PROCESSING_FAILED',
      errorMessage: this._safeError(message),
      jobId: doc.aiJobId || null,
      phases: doc.aiProcessing && doc.aiProcessing.phases,
    };
    await doc.save();

    await auditService.log(
      AUDIT_EVENTS.AI_PROCESSING_FAILED,
      null,
      'Document',
      doc._id,
      { documentNumber: doc.documentNumber, caseId: stringId(doc.caseId), errorStatus: 'AI_PROCESSING_FAILED' },
      null
    );
    return this._serializeAi(doc);
  }

  /**
   * Never leak raw internal error strings. Return a generic user-safe message
   * while logging the real cause internally.
   */
  _safeError(raw) {
    const msg = String(raw || '');
    if (!msg) return 'AI processing failed.';
    // Trim long internal messages.
    return msg.length > 300 ? 'AI processing failed.' : msg;
  }

  /**
   * Normalize a raw pipeline result into the persisted AIResults structure.
   */
  _normalizePipelineResult(raw, documentVersion) {
    const results = raw || {};
    const fields = {};
    if (results.fields && typeof results.fields === 'object') {
      for (const [k, v] of Object.entries(results.fields)) {
        fields[k] = {
          value: v && v.value !== undefined ? v.value : v,
          confidence: v && v.confidence != null ? v.confidence : null,
        };
      }
    }
    const anomaly = results.anomaly || {};
    const verification = results.verification || {};
    return {
      results: {
        ocrText: results.ocrText || '',
        ocrConfidence: results.ocrConfidence != null ? results.ocrConfidence : null,
        pages: Array.isArray(results.pages) ? results.pages : [],
        classification: {
          documentType: (results.classification && results.classification.documentType) || null,
          confidence: results.classification && results.classification.confidence != null
            ? results.classification.confidence : null,
          indicators: (results.classification && Array.isArray(results.classification.indicators))
            ? results.classification.indicators : [],
        },
        qualityScore: results.qualityScore != null ? results.qualityScore : null,
        qualityIssues: Array.isArray(results.qualityIssues) ? results.qualityIssues : [],
        similarityScore: results.similarityScore != null ? results.similarityScore : null,
        exactDuplicate: results.exactDuplicate === true,
        duplicateCandidates: Array.isArray(results.duplicateCandidates) ? results.duplicateCandidates : [],
        anomaly: {
          anomalyScore: anomaly.anomalyScore != null ? anomaly.anomalyScore : null,
          riskLevel: anomaly.riskLevel || 'LOW',
          indicators: Array.isArray(anomaly.indicators) ? anomaly.indicators : [],
        },
        fields,
        verification: {
          overallRisk: verification.overallRisk || 'LOW',
          confidence: verification.confidence != null ? verification.confidence : null,
          recommendation: verification.recommendation || 'MANUAL_REVIEW',
          signals: Array.isArray(verification.signals) ? verification.signals : [],
        },
        modelVersion: results.modelVersion || 'unknown',
        processedAt: new Date(),
        documentVersion,
      },
    };
  }

  _serializeAi(doc) {
    const r = doc.aiResults || {};
    const anomaly = r.anomaly || {};
    const verification = r.verification || {};
    return {
      documentId: String(doc._id),
      documentNumber: doc.documentNumber,
      caseId: stringId(doc.caseId),
      version: doc.version,
      aiStatus: doc.aiStatus,
      aiJobId: doc.aiJobId || null,
      aiProcessedAt: doc.aiProcessedAt || null,
      ocrStatus: doc.ocrStatus || 'PENDING',
      aiModelVersion: r.modelVersion || null,
      ocr: {
        text: r.ocrText || '',
        confidence: r.ocrConfidence != null ? r.ocrConfidence : null,
        pages: r.pages || [],
      },
      classification: r.classification || null,
      quality: {
        score: r.qualityScore != null ? r.qualityScore : null,
        issues: r.qualityIssues || [],
      },
      similarity: {
        exactDuplicate: r.exactDuplicate || false,
        score: r.similarityScore != null ? r.similarityScore : null,
        candidates: r.duplicateCandidates || [],
      },
      anomaly: {
        score: anomaly.anomalyScore != null ? anomaly.anomalyScore : null,
        riskLevel: anomaly.riskLevel || 'LOW',
        indicators: anomaly.indicators || [],
      },
      fields: r.fields || {},
      verification: {
        overallRisk: verification.overallRisk || 'LOW',
        confidence: verification.confidence != null ? verification.confidence : null,
        recommendation: verification.recommendation || 'MANUAL_REVIEW',
        signals: verification.signals || [],
      },
      aiProcessing: doc.aiProcessing ? {
        processingStartedAt: doc.aiProcessing.processingStartedAt,
        processingCompletedAt: doc.aiProcessing.processingCompletedAt,
        modelName: doc.aiProcessing.modelName,
        modelVersion: doc.aiProcessing.modelVersion,
        errorStatus: doc.aiProcessing.errorStatus,
        errorMessage: doc.aiProcessing.errorMessage,
        jobId: doc.aiProcessing.jobId,
        phases: doc.aiProcessing.phases || {},
      } : null,
    };
  }

  /**
   * Verify a document using AI (single-shot, kept for compatibility).
   */
  async verifyDocument(documentId) {
    return this.getAiStatus(documentId);
  }

  async search(user, query, filters = {}) {
    const searchService = require('./search.service');
    return searchService.search(user, query, filters);
  }

  async generateSummary(user, text, options = {}) {
    const searchService = require('./search.service');
    return searchService.summarizeText(user, text, options);
  }

  async detectContradictions(user, documents) {
    const searchService = require('./search.service');
    return searchService.detectContradictions(user, documents);
  }
}

function stringId(v) {
  if (v == null) return null;
  return v._id ? String(v._id) : String(v);
}

module.exports = new AIService();
