/**
 * Search Service — authorization-aware search, indexing, RAG, and conversations.
 *
 * CRITICAL: Authorization happens BEFORE data enters the AI retrieval context.
 * The backend builds permitted record sets using existing RBAC/ACL/clearance,
 * then sends only authorized candidates to the AI service for embedding/ranking.
 */
const crypto = require('crypto');
const logger = require('../utils/logger');
const SearchIndex = require('../models/SearchIndex');
const AIConversation = require('../models/AIConversation');
const Case = require('../models/Case');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const EmergencyEvent = require('../models/EmergencyEvent');
const { buildCaseAccessQuery, hasPermission, roleClearance, clearedLevels, idRef } = require('../utils/caseAccess');
const {
  ROLES, PERMISSIONS, SENSITIVITY_LEVELS, SENSITIVITY_RANK,
  CLEARANCE_BY_ROLE, AUDIT_EVENTS,
} = require('../utils/constants');

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://localhost:5001').trim();
const MAX_QUERY_LENGTH = 500;
const MAX_CONTEXT_CHUNKS = 15;
const MAX_CONTEXT_CHARS = 8000;
const DEFAULT_TOP_K = 10;

function genChunkId() {
  return `CHK-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function genConversationId() {
  return `CONV-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

class SearchService {
  // ─── INDEXING ──────────────────────────────────────────────────────────

  async indexDocument(document) {
    try {
      const textParts = [];
      if (document.title) textParts.push(`Title: ${document.title}`);
      if (document.description) textParts.push(`Description: ${document.description}`);
      if (document.aiResults && document.aiResults.ocrText) {
        textParts.push(`OCR Text: ${document.aiResults.ocrText}`);
      }
      if (document.documentType) textParts.push(`Type: ${document.documentType}`);
      if (Array.isArray(document.tags) && document.tags.length) {
        textParts.push(`Tags: ${document.tags.join(', ')}`);
      }

      const text = textParts.join('\n').trim();
      if (!text) return null;

      const chunks = this._chunkText(text);
      const results = [];

      for (const chunk of chunks) {
        const chunkId = genChunkId();
        const doc = await SearchIndex.findOneAndUpdate(
          { sourceType: 'DOCUMENT', sourceId: document._id, text: chunk, status: 'ACTIVE' },
          {
            $set: {
              chunkId,
              caseId: document.caseId,
              title: document.title || document.documentNumber || 'Untitled Document',
              sensitivity: document.sensitivity || 'NORMAL',
              version: document.version || 1,
              metadata: {
                documentNumber: document.documentNumber,
                documentType: document.documentType,
                status: document.status,
              },
              indexedAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { upsert: true, new: true, timestamps: false }
        );
        results.push(doc);
      }

      logger.info(`Indexed ${results.length} chunks for document ${document._id}`);
      return results;
    } catch (error) {
      logger.error(`Document indexing failed: ${error.message}`);
      return null;
    }
  }

  async indexEvidence(evidence) {
    try {
      const textParts = [];
      if (evidence.title) textParts.push(`Title: ${evidence.title}`);
      if (evidence.description) textParts.push(`Description: ${evidence.description}`);
      if (evidence.evidenceType) textParts.push(`Type: ${evidence.evidenceType}`);
      if (Array.isArray(evidence.examinationRecords)) {
        for (const rec of evidence.examinationRecords) {
          if (rec.notes) textParts.push(`Examination: ${rec.notes}`);
          if (rec.result) textParts.push(`Result: ${rec.result}`);
        }
      }

      const text = textParts.join('\n').trim();
      if (!text) return null;

      const chunks = this._chunkText(text);
      const results = [];

      for (const chunk of chunks) {
        const chunkId = genChunkId();
        const doc = await SearchIndex.findOneAndUpdate(
          { sourceType: 'EVIDENCE', sourceId: evidence._id, text: chunk, status: 'ACTIVE' },
          {
            $set: {
              chunkId,
              caseId: evidence.caseId,
              title: evidence.title || evidence.evidenceNumber || 'Untitled Evidence',
              sensitivity: evidence.sensitivity || 'NORMAL',
              version: evidence.version || 1,
              metadata: {
                evidenceNumber: evidence.evidenceNumber,
                evidenceType: evidence.evidenceType,
                status: evidence.status,
              },
              indexedAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { upsert: true, new: true, timestamps: false }
        );
        results.push(doc);
      }

      logger.info(`Indexed ${results.length} chunks for evidence ${evidence._id}`);
      return results;
    } catch (error) {
      logger.error(`Evidence indexing failed: ${error.message}`);
      return null;
    }
  }

  async indexCase(caseDoc) {
    try {
      const textParts = [];
      if (caseDoc.title) textParts.push(`Title: ${caseDoc.title}`);
      if (caseDoc.description) textParts.push(`Description: ${caseDoc.description}`);
      if (caseDoc.caseNumber) textParts.push(`Case Number: ${caseDoc.caseNumber}`);
      if (Array.isArray(caseDoc.notes)) {
        for (const note of caseDoc.notes) {
          if (note.content) textParts.push(`Note: ${note.content}`);
        }
      }
      if (Array.isArray(caseDoc.tags) && caseDoc.tags.length) {
        textParts.push(`Tags: ${caseDoc.tags.join(', ')}`);
      }

      const text = textParts.join('\n').trim();
      if (!text) return null;

      const chunks = this._chunkText(text);
      const results = [];

      for (const chunk of chunks) {
        const chunkId = genChunkId();
        const doc = await SearchIndex.findOneAndUpdate(
          { sourceType: 'CASE', sourceId: caseDoc._id, text: chunk, status: 'ACTIVE' },
          {
            $set: {
              chunkId,
              caseId: caseDoc._id,
              title: caseDoc.title || caseDoc.caseNumber || 'Untitled Case',
              sensitivity: caseDoc.sensitivity || 'NORMAL',
              version: 1,
              metadata: {
                caseNumber: caseDoc.caseNumber,
                status: caseDoc.status,
                type: caseDoc.type,
                priority: caseDoc.priority,
              },
              indexedAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { upsert: true, new: true, timestamps: false }
        );
        results.push(doc);
      }

      logger.info(`Indexed ${results.length} chunks for case ${caseDoc._id}`);
      return results;
    } catch (error) {
      logger.error(`Case indexing failed: ${error.message}`);
      return null;
    }
  }

  async indexEmergency(emergency) {
    try {
      const textParts = [];
      if (emergency.description) textParts.push(`Description: ${emergency.description}`);
      if (emergency.eventType) textParts.push(`Type: ${emergency.eventType}`);
      if (emergency.severity) textParts.push(`Severity: ${emergency.severity}`);
      // Location coordinates/address are intentionally LEFT OUT of the search
      // index: the Emergency module reveals live location only to owner /
      // assigned responder / manage actors under a strict LOCATION_ACCESSED
      // contract. Indexing the address here would turn the AI search surface
      // into a cross-channel location leak for read-only audit roles.
      if (Array.isArray(emergency.updates)) {
        for (const update of emergency.updates) {
          if (update.message) textParts.push(`Update: ${update.message}`);
        }
      }

      const text = textParts.join('\n').trim();
      if (!text) return null;

      const chunks = this._chunkText(text);
      const results = [];

      for (const chunk of chunks) {
        const chunkId = genChunkId();
        const doc = await SearchIndex.findOneAndUpdate(
          { sourceType: 'EMERGENCY', sourceId: emergency._id, text: chunk, status: 'ACTIVE' },
          {
            $set: {
              chunkId,
              caseId: emergency.caseId || null,
              title: emergency.eventId || 'Emergency Event',
              sensitivity: 'SENSITIVE',
              version: 1,
              metadata: {
                eventId: emergency.eventId,
                eventType: emergency.eventType,
                severity: emergency.severity,
                status: emergency.status,
              },
              indexedAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { upsert: true, new: true, timestamps: false }
        );
        results.push(doc);
      }

      logger.info(`Indexed ${results.length} chunks for emergency ${emergency._id}`);
      return results;
    } catch (error) {
      logger.error(`Emergency indexing failed: ${error.message}`);
      return null;
    }
  }

  async removeIndex(sourceType, sourceId) {
    try {
      await SearchIndex.updateMany(
        { sourceType, sourceId },
        { $set: { status: 'INACTIVE', updatedAt: new Date() } }
      );
      logger.info(`Deactivated index for ${sourceType}:${sourceId}`);
    } catch (error) {
      logger.error(`Index removal failed: ${error.message}`);
    }
  }

  // ─── AUTHORIZATION-AWARE SEARCH ────────────────────────────────────────

  /**
   * Build a MongoDB query that matches only cases the user is authorized to see.
   */
  async _buildSearchFilter(user, filters = {}) {
    const sensitivityFilter = { $in: clearedLevels(user) };

    const query = { status: 'ACTIVE', sensitivity: sensitivityFilter };

    if (filters.sourceType) {
      query.sourceType = filters.sourceType;
    }

    if (filters.caseId) {
      query.caseId = filters.caseId;
    }

    if (filters.dateFrom || filters.dateTo) {
      query.indexedAt = {};
      if (filters.dateFrom) query.indexedAt.$gte = new Date(filters.dateFrom);
      if (filters.dateTo) query.indexedAt.$lte = new Date(filters.dateTo);
    }

    if (user.role !== ROLES.SUPER_ADMIN && user.role !== ROLES.SENIOR_OFFICER && user.role !== ROLES.SUPER_OFFICER && user.role !== ROLES.AUDITOR) {
      const caseQuery = buildCaseAccessQuery(user);
      const permittedCaseIds = await Case.find(caseQuery).distinct('_id').lean();
      if (permittedCaseIds.length === 0) {
        return { _noResults: true };
      }
      if (filters.caseId) {
        let caseObjId;
        try {
          caseObjId = new (require('mongoose').Types.ObjectId)(filters.caseId);
        } catch (e) {
          return { _noResults: true };
        }
        if (!permittedCaseIds.some(id => String(id) === String(caseObjId))) {
          return { _noResults: true };
        }
        query.caseId = caseObjId;
      } else {
        query.caseId = { $in: permittedCaseIds };
      }
    }

    // Search must never bypass module-level RBAC: a caller who lacks the
    // evidence.view / documents.view permission must not see chunk-level
    // titles or snippets of those record types (observed via COURT_USER /
    // LEGAL_OFFICER who can view a case but not its evidence module).
    const blockedTypes = [];
    if (!hasPermission(user, PERMISSIONS.EVIDENCE_VIEW)) blockedTypes.push('EVIDENCE');
    if (!hasPermission(user, PERMISSIONS.DOCUMENTS_VIEW)) blockedTypes.push('DOCUMENT');
    if (blockedTypes.length > 0) {
      if (query.sourceType) {
        if (blockedTypes.includes(query.sourceType)) return { _noResults: true };
      } else {
        query.sourceType = { $nin: blockedTypes };
      }
    }

    return query;
  }

  async search(user, query, options = {}) {
    const {
      mode = 'HYBRID',
      sourceType,
      caseId,
      dateFrom,
      dateTo,
      page = 1,
      limit = DEFAULT_TOP_K,
    } = options;

    const sanitizedQuery = (query || '').trim().slice(0, MAX_QUERY_LENGTH);
    if (!sanitizedQuery) return { results: [], total: 0, page, limit };

    const mongoQuery = await this._buildSearchFilter(user, { sourceType, caseId, dateFrom, dateTo });
    if (mongoQuery._noResults) {
      return { results: [], total: 0, page, limit };
    }

    const candidates = await SearchIndex.find(mongoQuery)
      .select('chunkId sourceType sourceId caseId title text sensitivity metadata embedding')
      .lean();

    if (!candidates.length) {
      return { results: [], total: 0, page, limit };
    }

    let aiResults = [];
    try {
      const endpoint = mode === 'KEYWORD' ? '/api/search/keyword' :
                       mode === 'SEMANTIC' ? '/api/search' :
                       '/api/search/hybrid';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const response = await fetch(`${AI_SERVICE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: sanitizedQuery,
          filters: { candidates },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = await response.json();
        aiResults = Array.isArray(data.results) ? data.results : [];
      } else {
        logger.warn(`AI search returned ${response.status}, using local fallback`);
        aiResults = this._localSearch(sanitizedQuery, candidates, mode);
      }
    } catch (error) {
      logger.warn(`AI search service unavailable, using local fallback: ${error.message}`);
      aiResults = this._localSearch(sanitizedQuery, candidates, mode);
    }

    const total = aiResults.length;
    const start = (page - 1) * limit;
    const paginatedResults = aiResults.slice(start, start + limit);

    return {
      results: paginatedResults.map(r => ({
        sourceType: r.sourceType,
        sourceId: r.sourceId,
        caseId: r.caseId,
        title: r.title,
        snippet: (r.text || '').slice(0, 300),
        score: r.score || 0,
        matchedBy: r.matchedBy || mode,
        sensitivity: r.sensitivity,
        chunkId: r.chunkId,
        eventId: r.metadata && r.metadata.eventId ? r.metadata.eventId : undefined,
      })),
      total,
      page,
      limit,
    };
  }

  _localSearch(query, candidates, mode) {
    const queryLower = query.toLowerCase();
    const queryTerms = new Set(queryLower.split(/\s+/).filter(Boolean));
    const results = [];

    for (const c of candidates) {
      const text = ((c.text || '') + ' ' + (c.title || '')).toLowerCase();
      let score = 0;
      for (const term of queryTerms) {
        if (text.includes(term)) score += 1;
      }
      if (queryLower.length > 3 && text.includes(queryLower)) score += 3;

      if (score > 0) {
        results.push({
          chunkId: c.chunkId,
          sourceType: c.sourceType,
          sourceId: String(c.sourceId),
          caseId: c.caseId ? String(c.caseId) : null,
          title: c.title,
          text: c.text,
          score: score / Math.max(queryTerms.size, 1),
          matchedBy: 'KEYWORD',
          sensitivity: c.sensitivity,
          metadata: c.metadata,
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, DEFAULT_TOP_K);
  }

  // ─── RAG PIPELINE ──────────────────────────────────────────────────────

  async ragQuery(user, question, options = {}) {
    const { caseId, conversationId } = options;
    const sanitizedQuestion = (question || '').trim().slice(0, MAX_QUERY_LENGTH);
    if (!sanitizedQuestion) {
      return { answer: 'Please provide a question.', sources: [] };
    }

    const searchResult = await this.search(user, sanitizedQuestion, {
      mode: 'HYBRID',
      caseId,
      limit: MAX_CONTEXT_CHUNKS,
    });

    if (!searchResult.results.length) {
      return {
        answer: 'I could not find sufficient authorized information to answer this question. Please try rephrasing or check if relevant documents exist.',
        sources: [],
        contextFound: false,
      };
    }

    const contextChunks = searchResult.results.map(r => r.snippet).slice(0, MAX_CONTEXT_CHUNKS);
    const contextText = contextChunks.join('\n\n').slice(0, MAX_CONTEXT_CHARS);

    let answer = '';
    let modelInfo = null;
    let usedIndices = [];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(`${AI_SERVICE_URL}/api/summarize/rag`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: sanitizedQuestion,
          context_chunks: contextChunks,
          case_id: caseId || null,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = await response.json();
        answer = data.answer || data.summary || '';
        modelInfo = data.model || data.method || 'ollama';
        if (Array.isArray(data.used_indices)) usedIndices = data.used_indices;
      }
    } catch (error) {
      logger.warn(`RAG generation unavailable: ${error.message}`);
      answer = this._buildFallbackAnswer(sanitizedQuestion, searchResult.results);
    }

    if (!answer) {
      answer = this._buildFallbackAnswer(sanitizedQuestion, searchResult.results);
    }

    const sources = (usedIndices.length ? usedIndices : searchResult.results.map((_, i) => i))
      .map((i) => searchResult.results[i])
      .filter(Boolean)
      .slice(0, 8)
      .map(r => ({
        sourceType: r.sourceType,
        sourceId: r.sourceId,
        title: r.title,
        score: r.score,
      }));

    return {
      answer,
      sources,
      contextFound: true,
      retrievedChunks: searchResult.results.length,
      modelInfo,
    };
  }

  _buildFallbackAnswer(question, results) {
    if (!results.length) return 'No relevant information found in authorized records.';
    const lines = results.slice(0, 5).map(r => `- ${r.title}: ${(r.snippet || '').slice(0, 150)}...`);
    return `Based on ${results.length} authorized source(s), here is what I found:\n\n${lines.join('\n')}\n\n**AI-assisted summary — requires human review.**`;
  }

  // ─── CASE ASSISTANT ────────────────────────────────────────────────────

  async caseAssistant(user, caseId, question) {
    const caseDoc = await Case.findById(caseId);
    if (!caseDoc) {
      return { answer: 'Case not found.', sources: [] };
    }

    const { canViewCase } = require('../utils/caseAccess');
    if (!canViewCase(user, caseDoc)) {
      return { answer: 'You are not authorized to access this case.', sources: [] };
    }

    return this.ragQuery(user, question, { caseId });
  }

  // ─── SUMMARIZATION ─────────────────────────────────────────────────────

  async summarizeText(user, text, options = {}) {
    if (!text || !text.trim()) {
      return { summary: null, key_points: [], word_count: 0 };
    }

    try {
      const response = await fetch(`${AI_SERVICE_URL}/api/summarize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 8000) }),
        signal: AbortSignal.timeout(20000),
      });

      if (response.ok) {
        return await response.json();
      }
    } catch (error) {
      logger.warn(`Summarization unavailable: ${error.message}`);
    }

    return {
      summary: text.slice(0, 500) + (text.length > 500 ? '...' : ''),
      key_points: [],
      word_count: text.split(/\s+/).length,
    };
  }

  // ─── CONTRADICTION DETECTION ───────────────────────────────────────────

  async detectContradictions(user, documents) {
    if (!documents || documents.length < 2) {
      return { has_contradictions: false, contradictions_list: [], confidence: 1.0 };
    }

    try {
      const response = await fetch(`${AI_SERVICE_URL}/api/detect-contradictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents }),
        signal: AbortSignal.timeout(20000),
      });

      if (response.ok) {
        return await response.json();
      }
    } catch (error) {
      logger.warn(`Contradiction detection unavailable: ${error.message}`);
    }

    return { has_contradictions: false, contradictions_list: [], confidence: 0.5 };
  }

  // ─── CONVERSATIONS ─────────────────────────────────────────────────────

  async createConversation(userId, caseId = null, title = 'New Conversation') {
    const conversation = await AIConversation.create({
      conversationId: genConversationId(),
      userId,
      caseId: caseId || undefined,
      title,
      messages: [],
      isActive: true,
    });
    return conversation;
  }

  async getConversations(userId, caseId = null) {
    const query = { userId, isActive: true };
    if (caseId) query.caseId = caseId;
    return AIConversation.find(query).sort({ lastMessageAt: -1 }).limit(50).lean();
  }

  async getConversation(conversationId, userId) {
    const conv = await AIConversation.findOne({ conversationId, userId, isActive: true });
    return conv;
  }

  async deleteConversation(conversationId, userId) {
    const conv = await AIConversation.findOne({ conversationId, userId });
    if (!conv) return null;
    conv.isActive = false;
    await conv.save();
    return conv;
  }

  async addMessage(conversationId, userId, role, content, sources = []) {
    const conv = await AIConversation.findOne({ conversationId, userId, isActive: true });
    if (!conv) return null;
    conv.messages.push({ role, content, sources });
    conv.lastMessageAt = new Date();
    await conv.save();
    return conv;
  }

  // ─── CHUNKING ──────────────────────────────────────────────────────────

  _chunkText(text, chunkSize = 500, overlap = 100) {
    if (!text) return [];
    const words = text.split(/\s+/);
    if (words.length <= chunkSize) return [text];

    const chunks = [];
    let start = 0;
    while (start < words.length) {
      const end = Math.min(start + chunkSize, words.length);
      chunks.push(words.slice(start, end).join(' '));
      start += chunkSize - overlap;
    }
    return chunks;
  }
}

module.exports = new SearchService();
