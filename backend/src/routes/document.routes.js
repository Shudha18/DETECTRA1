const express = require('express');
const router = express.Router();
const documentController = require('../controllers/document.controller');
const documentAiController = require('../controllers/document.ai.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission, requireRole, ROLES } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const { upload } = require('../middleware/fileUpload');
const { createRateLimiter, uploadLimiter, downloadLimiter } = require('../middleware/rateLimiter');
const {
  documentUploadSchema,
  documentUpdateSchema,
  documentVersionSchema,
  documentVerifySchema,
  documentRejectSchema,
  documentIdParamSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

// Upload — multer runs before validation so multipart fields are parsed first
router.post(
  '/',
  authenticate,
  requirePermission(PERMISSIONS.DOCUMENTS_UPLOAD),
  uploadLimiter,
  upload.single('file'),
  validate(documentUploadSchema),
  documentController.uploadDocument
);

router.get('/', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_VIEW), documentController.getDocuments);

router.get('/:id/activity', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_VIEW), validate(documentIdParamSchema), documentController.getActivity);
router.get('/:id/versions', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_VIEW), validate(documentIdParamSchema), documentController.listVersions);
router.get('/:id/download', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_DOWNLOAD), downloadLimiter, validate(documentIdParamSchema), documentController.downloadDocument);
router.get('/:id/preview', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_VIEW), downloadLimiter, validate(documentIdParamSchema), documentController.previewDocument);
router.get('/:id', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_VIEW), validate(documentIdParamSchema), documentController.getDocumentById);

router.put('/:id', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_UPDATE), validate(documentUpdateSchema), documentController.updateDocument);

// Versioning — a corrected/replacement file, never overwriting the original
router.post(
  '/:id/versions',
  authenticate,
  requirePermission(PERMISSIONS.DOCUMENTS_VERSION),
  uploadLimiter,
  upload.single('file'),
  validate(documentVersionSchema),
  documentController.createVersion
);

router.post('/:id/verify', authenticate, validate(documentVerifySchema), documentController.verifyDocument);
router.post('/:id/reject', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_REJECT), validate(documentRejectSchema), documentController.rejectDocument);
router.post('/:id/archive', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_ARCHIVE), validate(documentIdParamSchema), documentController.archiveDocument);
router.post('/:id/verify-integrity', authenticate, requirePermission(PERMISSIONS.DOCUMENTS_INTEGRITY), validate(documentIdParamSchema), documentController.verifyIntegrity);

// Soft-delete reserved for SUPER_ADMIN (documents hidden, retained for audit)
router.delete('/:id', authenticate, requireRole(ROLES.SUPER_ADMIN), validate(documentIdParamSchema), documentController.deleteDocument);

// ---------------- AI-assisted document processing ----------------
// Every route enforces auth + RBAC + case/document ACL + sensitivity clearance
// server-side. Results are advisory; final verification is a human decision.

const aiViewerPerms = [PERMISSIONS.DOCUMENTS_VIEW];
const aiTriggerPerms = [PERMISSIONS.DOCUMENTS_VERIFY, PERMISSIONS.DOCUMENTS_UPDATE];
const aiReprocessLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  message: 'Too many reprocessing requests. Please wait.',
});

router.post(
  '/:id/ai/process',
  authenticate,
  requireAnyPermission(...aiTriggerPerms),
  validate(documentIdParamSchema),
  documentAiController.processDocument
);

router.get(
  '/:id/ai',
  authenticate,
  requirePermission(...aiViewerPerms),
  validate(documentIdParamSchema),
  documentAiController.getAiStatus
);

router.get(
  '/:id/ai/ocr',
  authenticate,
  requirePermission(...aiViewerPerms),
  validate(documentIdParamSchema),
  documentAiController.getOcr
);

router.get(
  '/:id/ai/analysis',
  authenticate,
  requirePermission(...aiViewerPerms),
  validate(documentIdParamSchema),
  documentAiController.getAnalysis
);

router.post(
  '/:id/ai/reprocess',
  authenticate,
  requireAnyPermission(...aiTriggerPerms),
  aiReprocessLimiter,
  validate(documentIdParamSchema),
  documentAiController.reprocess
);

module.exports = router;