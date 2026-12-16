const { sendSuccess, sendError } = require('../utils/response');
const searchService = require('../services/search.service');
const auditService = require('../services/audit.service');
const { AUDIT_EVENTS, EVENT_CATEGORIES } = require('../utils/constants');

exports.verifyDocument = async (req, res, next) => {
  try {
    const aiService = require('../services/ai.service');
    const documentService = require('../services/document.service');
    const documentId = req.body.documentId || req.params.documentId;
    const { doc } = await documentService._assertCanAccess(documentId, req.user, req, 'ai verify');
    await documentService._logViewAi(req.user, doc);
    const result = await aiService.verifyDocument(documentId);
    return sendSuccess(res, result, 'AI verification result');
  } catch (error) {
    next(error);
  }
};

exports.search = async (req, res, next) => {
  try {
    const user = req.user;
    const { query, mode, sourceType, caseId, dateFrom, dateTo, page, limit } = req.body || req.query;

    if (!query || !query.trim()) {
      return sendError(res, 'Search query is required.', 400);
    }

    const result = await searchService.search(user, query, {
      mode: mode || 'HYBRID',
      sourceType,
      caseId,
      dateFrom,
      dateTo,
      page: parseInt(page, 10) || 1,
      limit: Math.min(parseInt(limit, 10) || 10, 50),
    });

    await auditService.log(
      mode === 'KEYWORD' ? AUDIT_EVENTS.AI_KEYWORD_SEARCH :
      mode === 'SEMANTIC' ? AUDIT_EVENTS.AI_SEMANTIC_SEARCH :
      AUDIT_EVENTS.AI_HYBRID_SEARCH,
      user.id,
      'SearchQuery',
      null,
      { query: query.slice(0, 200), mode: mode || 'HYBRID', resultCount: result.total, caseId: caseId || null },
      req
    );

    return sendSuccess(res, result, 'Search completed');
  } catch (error) {
    next(error);
  }
};

exports.ragQuery = async (req, res, next) => {
  try {
    const user = req.user;
    const { question, caseId, conversationId } = req.body;

    if (!question || !question.trim()) {
      return sendError(res, 'Question is required.', 400);
    }

    const result = await searchService.ragQuery(user, question, { caseId, conversationId });

    // Persist the Q&A in the active conversation so history survives reloads.
    if (conversationId) {
      const sources = Array.isArray(result.sources)
        ? result.sources.map((s) => ({
            sourceType: s.sourceType,
            sourceId: s.sourceId,
            caseId: s.caseId,
            title: s.title,
            score: s.score,
          }))
        : [];
      await searchService.addMessage(conversationId, user.id, 'user', question);
      await searchService.addMessage(conversationId, user.id, 'assistant', result.answer, sources);
    }

    await auditService.log(
      caseId ? AUDIT_EVENTS.AI_CASE_ASSISTANT : AUDIT_EVENTS.AI_GLOBAL_ASSISTANT,
      user.id,
      'RAGQuery',
      null,
      {
        question: question.slice(0, 200),
        caseId: caseId || null,
        contextFound: result.contextFound,
        retrievedChunks: result.retrievedChunks || 0,
      },
      req
    );

    return sendSuccess(res, result, 'RAG query completed');
  } catch (error) {
    next(error);
  }
};

exports.summarize = async (req, res, next) => {
  try {
    const user = req.user;
    const { text, caseId } = req.body;

    if (!text || !text.trim()) {
      return sendError(res, 'Text is required for summarization.', 400);
    }

    const result = await searchService.summarizeText(user, text, { caseId });
    return sendSuccess(res, result, 'Summary generated');
  } catch (error) {
    next(error);
  }
};

exports.detectContradictions = async (req, res, next) => {
  try {
    const user = req.user;
    const { documents } = req.body;

    if (!documents || !Array.isArray(documents) || documents.length < 2) {
      return sendError(res, 'At least two documents are required for contradiction detection.', 400);
    }

    const result = await searchService.detectContradictions(user, documents);
    return sendSuccess(res, result, 'Contradiction analysis completed');
  } catch (error) {
    next(error);
  }
};

exports.getConversations = async (req, res, next) => {
  try {
    const user = req.user;
    const { caseId } = req.query;
    const conversations = await searchService.getConversations(user.id, caseId);
    return sendSuccess(res, conversations, 'Conversations retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createConversation = async (req, res, next) => {
  try {
    const user = req.user;
    const { caseId, title } = req.body;
    const conversation = await searchService.createConversation(user.id, caseId, title);
    return sendSuccess(res, conversation, 'Conversation created', 201);
  } catch (error) {
    next(error);
  }
};

exports.getConversation = async (req, res, next) => {
  try {
    const user = req.user;
    const { conversationId } = req.params;
    const conversation = await searchService.getConversation(conversationId, user.id);
    if (!conversation) {
      return sendError(res, 'Conversation not found.', 404);
    }
    return sendSuccess(res, conversation, 'Conversation retrieved');
  } catch (error) {
    next(error);
  }
};

exports.deleteConversation = async (req, res, next) => {
  try {
    const user = req.user;
    const { conversationId } = req.params;
    const result = await searchService.deleteConversation(conversationId, user.id);
    if (!result) {
      return sendError(res, 'Conversation not found.', 404);
    }
    return sendSuccess(res, null, 'Conversation deleted');
  } catch (error) {
    next(error);
  }
};

exports.indexDocument = async (req, res, next) => {
  try {
    const { documentId } = req.body || req.params;
    if (!documentId) {
      return sendError(res, 'Document ID is required.', 400);
    }
    // Indexing is NOT exempt from access control: an officer may only index a
    // document they are authorized to access. Unauthorized documents must never
    // be supplied to the AI index/embedding pipeline.
    const documentService = require('../services/document.service');
    const { doc } = await documentService._assertCanAccess(documentId, req.user, req, 'ai indexing');
    const result = await searchService.indexDocument(doc);
    return sendSuccess(res, { indexed: !!result }, 'Document indexed');
  } catch (error) {
    next(error);
  }
};

exports.indexCase = async (req, res, next) => {
  try {
    const { caseId } = req.body || req.params;
    if (!caseId) {
      return sendError(res, 'Case ID is required.', 400);
    }
    const Case = require('../models/Case');
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) {
      return sendError(res, 'Case not found.', 404);
    }
    // Indexing is NOT exempt from access control: an officer may only index a
    // case they are authorized to access (assignment / clearance / COURT_USER
    // and SAFETY_RESPONDER scoping all apply).
    const caseAccess = require('../utils/caseAccess');
    if (!caseAccess.canViewCase(req.user, caseDoc)) {
      return sendError(res, 'You do not have access to this case.', 403);
    }
    const result = await searchService.indexCase(caseDoc);
    return sendSuccess(res, { indexed: !!result }, 'Case indexed');
  } catch (error) {
    next(error);
  }
};
