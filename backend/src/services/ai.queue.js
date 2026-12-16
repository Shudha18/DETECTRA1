/**
 * AI Job Queue — in-process asynchronous job mechanism for AI processing.
 *
 * Design note: This is a simple, reliable in-process queue used for development.
 * The interface (enqueue/worker lifecycle/status) is intentionally kept thin so
 * it can be swapped for Redis/BullMQ later without changing callers.
 *
 * De-dup: only one pending/in-flight job per document at a time (prevents
 * overlapping processing of the same document).
 */
const crypto = require('crypto');
const logger = require('./../utils/logger');
const { AI_STATUSES, AUDIT_EVENTS } = require('./../utils/constants');

const cooldownMs = Number(process.env.AI_REPROCESS_COOLDOWN_MS || 5000);
const idleTimeoutMs = Number(process.env.AI_QUEUE_IDLE_MS || 2000);

// Map<documentId, { jobId, status }> used to de-duplicate + cooldown.
const activeJobs = new Map();
// Map<documentId, timestamp> last enqueue time for cooldown.
const lastEnqueuedAt = new Map();

function randId() {
  return crypto.randomBytes(12).toString('hex');
}

function cooldownAvailable(documentId) {
  const last = lastEnqueuedAt.get(String(documentId)) || 0;
  return Date.now() - last >= cooldownMs;
}

/**
 * Register a document job. Returns { queued, jobId }.
 */
async function enqueue(documentId, opts = {}) {
  const id = String(documentId);
  if (activeJobs.has(id)) {
    return { queued: false, jobId: activeJobs.get(id).jobId, reason: 'ALREADY_QUEUED' };
  }
  if (opts.reprocess && !cooldownAvailable(id)) {
    return { queued: false, reason: 'COOLDOWN_ACTIVE' };
  }

  const jobId = randId();
  const entry = { jobId, status: 'QUEUED' };
  activeJobs.set(id, entry);
  lastEnqueuedAt.set(id, Date.now());

  const aiService = require('./ai.service');
  const Document = require('../models/Document');
  const auditService = require('./audit.service');

  // Move the document into QUEUED via the guarded lifecycle.
  try {
    const doc = await Document.findById(id);
    if (doc && doc.aiStatus !== AI_STATUSES.PROCESSING) {
      const { AI_STATUS_TRANSITIONS } = require('../utils/constants');
      const allowed = AI_STATUS_TRANSITIONS[doc.aiStatus] || [];
      if (allowed.includes(AI_STATUSES.QUEUED)) {
        doc.aiStatus = AI_STATUSES.QUEUED;
        doc.aiJobId = jobId;
        doc.aiResults = null;
        doc.aiProcessedAt = null;
        doc.ocrStatus = 'PENDING';
        if (doc.aiProcessing) {
          doc.aiProcessing.errorStatus = null;
          doc.aiProcessing.errorMessage = null;
        }
        await doc.save();
        await auditService.log(
          AUDIT_EVENTS.AI_PROCESSING_STARTED,
          null,
          'Document',
          id,
          { documentNumber: doc.documentNumber, jobId, phase: 'enqueue' },
          null
        );
      }
    }
  } catch (err) {
    activeJobs.delete(id);
    logger.error(`AI queue could not set QUEUED for ${id}: ${err.message}`);
    return { queued: false, reason: 'ENQUEUE_ERROR' };
  }

  // Schedule background processing (non-blocking).
  runInBackground(id, entry);

  return { queued: true, jobId };
}

function runInBackground(id, entry) {
  // Fire-and-forget; the worker marks the in-flight state.
  setTimeout(() => {
    processJob(id, entry).catch((err) => {
      logger.error(`AI background job failed for ${id}: ${err.message}`);
      markFailed(id, err.message || 'AI processing failed.');
    });
  }, idleTimeoutMs);
}

async function processJob(id, entry) {
  const aiService = require('./ai.service');
  const Document = require('../models/Document');
  const doc = await Document.findById(id).populate('caseId', 'caseNumber title status sensitivity');
  if (!doc || !doc.isActive) {
    activeJobs.delete(id);
    return;
  }

  // Transition PROCESSING via guarded lifecycle.
  if (!allowedTransition(doc.aiStatus, AI_STATUSES.PROCESSING)) {
    // Already processing or terminal without reprocess — skip.
    markFailed(id, 'AI processing already running.');
    return;
  }
  doc.aiStatus = AI_STATUSES.PROCESSING;
  doc.aiProcessing = {
    processingStartedAt: new Date(),
    processingCompletedAt: null,
    modelName: 'ai-pipeline',
    modelVersion: null,
    jobId: entry.jobId,
    phases: {},
  };
  await doc.save().catch(() => {});

  try {
    const result = await aiService.runPipeline(doc);
    await aiService.confirmProcessing(id, result);
  } finally {
    activeJobs.delete(id);
  }
}

function allowedTransition(from, to) {
  const { AI_STATUS_TRANSITIONS } = require('../utils/constants');
  const allowed = AI_STATUS_TRANSITIONS[from] || [];
  return allowed.includes(to);
}

async function markFailed(id, message) {
  const aiService = require('./ai.service');
  activeJobs.delete(id);
  await aiService.failProcessing(id, message).catch(() => {});
}

module.exports = {
  enqueue,
  cooldownAvailable,
  activeCount: () => activeJobs.size,
  _resetForTests: () => {
    activeJobs.clear();
    lastEnqueuedAt.clear();
  },
};
