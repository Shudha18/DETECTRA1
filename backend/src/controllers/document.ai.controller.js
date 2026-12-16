/**
 * Document AI controller — endpoints for AI-assisted document processing.
 *
 * All endpoints enforce: JWT auth -> RBAC permission -> case/document ACL ->
 * sensitivity clearance. The user's identity/access is derived server-side and
 * never trusted from the client. AI results are ADVISORY only.
 */
const documentService = require('../services/document.service');
const aiService = require('../services/ai.service');
const { sendSuccess } = require('../utils/response');
const { AUDIT_EVENTS, PERMISSIONS } = require('../utils/constants');

/**
 * POST /documents/:id/ai/process
 * Queue the document for AI processing (idempotent; does not force).
 */
exports.processDocument = async (req, res, next) => {
  try {
    // Authorize access first (also confirms RPC + ACL + clearance).
    await documentService._assertCanAccess(req.params.id, req.user, req, 'ai process');
    const result = await aiService.enqueueJob(req.params.id);
    return sendSuccess(res, result, 'Document queued for AI processing');
  } catch (error) {
    next(error);
  }
};

/**
 * GET /documents/:id/ai
 * Return the current AI status/results (with audit on view).
 */
exports.getAiStatus = async (req, res, next) => {
  try {
    const { doc } = await documentService._assertCanAccess(req.params.id, req.user, req, 'ai view');
    await documentService._logViewAi(req.user, doc);
    const data = await aiService.getAiStatus(req.params.id);
    return sendSuccess(res, data, 'AI status retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * GET /documents/:id/ai/ocr
 * Return OCR text + pages (with audit on view).
 */
exports.getOcr = async (req, res, next) => {
  try {
    const { doc } = await documentService._assertCanAccess(req.params.id, req.user, req, 'ai ocr view');
    await documentService._logViewAi(req.user, doc);
    const data = await aiService.getOcr(req.params.id);
    return sendSuccess(res, data, 'OCR result retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * GET /documents/:id/ai/analysis
 * Return the full AI analysis (classification, quality, similarity, anomaly,
 * verification assistance) with audit on view.
 */
exports.getAnalysis = async (req, res, next) => {
  try {
    const { doc } = await documentService._assertCanAccess(req.params.id, req.user, req, 'ai analysis view');
    await documentService._logViewAi(req.user, doc);
    const data = await aiService.getAiStatus(req.params.id);
    return sendSuccess(res, data, 'AI analysis retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * POST /documents/:id/ai/reprocess
 * Force re-queue of AI processing (rate-limited / cooldown protected + audited).
 */
exports.reprocess = async (req, res, next) => {
  try {
    const { doc } = await documentService._assertCanAccess(req.params.id, req.user, req, 'ai reprocess');
    const result = await aiService.reprocess(req.params.id, req.user, req);
    return sendSuccess(res, result, 'Document queued for AI reprocessing');
  } catch (error) {
    next(error);
  }
};
