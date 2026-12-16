const express = require('express');
const router = express.Router();
const aiController = require('../controllers/ai.controller');
const { authenticate } = require('../middleware/auth');
const { requireRole, requirePermission } = require('../middleware/rbac');
const { ROLES, PERMISSIONS } = require('../utils/constants');
const { aiLimiter } = require('../middleware/rateLimiter');

router.use(aiLimiter);

/**
 * The AI surface is investigation tooling: it searches cases and documents and
 * answers questions about them.
 *
 * Eight of these twelve routes previously ran on `authenticate` alone —
 * /search, /rag, /summarize, /contradiction and all four conversation routes
 * were reachable by any signed-in account, so a survivor's token could query
 * and read the platform's case and document corpus. They now require an
 * investigation capability, and a WOMEN_USER is refused at the router level
 * regardless of permissions.
 *
 * AI is also never a safety decision maker. It is absent from the personal
 * safety service entirely, so it cannot say a woman is in danger, tell her to
 * call anyone, or open a case.
 */

// Searching, summarising and contradicting all read the case/document corpus.
const canQueryCorpus = requirePermission(PERMISSIONS.CASES_VIEW);

// Existing
router.post('/verify', authenticate, requireRole(ROLES.FORENSIC_OFFICER, ROLES.SUPER_ADMIN), aiController.verifyDocument);

// Search
router.post('/search', authenticate, canQueryCorpus, aiController.search);

// RAG
router.post('/rag', authenticate, canQueryCorpus, aiController.ragQuery);

// Summarize
router.post('/summarize', authenticate, canQueryCorpus, aiController.summarize);

// Contradictions
router.post('/contradiction', authenticate, canQueryCorpus, aiController.detectContradictions);

// Conversations. A conversation is a saved view over that same corpus, so it
// carries the same gate rather than being treated as a personal note.
router.get('/conversations', authenticate, canQueryCorpus, aiController.getConversations);
router.post('/conversations', authenticate, canQueryCorpus, aiController.createConversation);
router.get('/conversations/:conversationId', authenticate, canQueryCorpus, aiController.getConversation);
router.delete('/conversations/:conversationId', authenticate, canQueryCorpus, aiController.deleteConversation);

// Indexing (admin/officer only)
router.post('/index/document', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER, ROLES.INVESTIGATION_OFFICER), aiController.indexDocument);
router.post('/index/case', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER, ROLES.INVESTIGATION_OFFICER), aiController.indexCase);

module.exports = router;
