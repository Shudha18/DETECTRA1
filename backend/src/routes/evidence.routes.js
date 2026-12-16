const express = require('express');
const router = express.Router();
const evidenceController = require('../controllers/evidence.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireRole, ROLES } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const { upload } = require('../middleware/fileUpload');
const {
  evidenceCreateSchema,
  evidenceIdParamSchema,
  evidenceUpdateSchema,
  evidenceTransferSchema,
  evidenceAcceptSchema,
  evidenceReleaseSchema,
  evidenceReturnSchema,
  evidenceExaminationStartSchema,
  evidenceExaminationCompleteSchema,
  evidenceSealSchema,
  evidenceUnsealSchema,
  evidenceArchiveSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/dashboard', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), evidenceController.getDashboard);

// Register — multer runs before validation so multipart fields are parsed first
router.post(
  '/',
  authenticate,
  requirePermission(PERMISSIONS.EVIDENCE_CREATE),
  upload.single('file'),
  validate(evidenceCreateSchema),
  evidenceController.registerEvidence
);

router.get('/', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), evidenceController.listEvidence);

router.get('/:id/custody', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), validate(evidenceIdParamSchema), evidenceController.getCustody);
router.get('/:id/activity', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), validate(evidenceIdParamSchema), evidenceController.getActivity);
router.get('/:id/download', authenticate, requirePermission(PERMISSIONS.EVIDENCE_DOWNLOAD), validate(evidenceIdParamSchema), evidenceController.downloadEvidence);
router.get('/:id/preview', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), validate(evidenceIdParamSchema), evidenceController.previewEvidence);
router.get('/:id', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VIEW), validate(evidenceIdParamSchema), evidenceController.getEvidenceById);

router.put('/:id', authenticate, requirePermission(PERMISSIONS.EVIDENCE_UPDATE), validate(evidenceUpdateSchema), evidenceController.updateEvidence);

// Chain of custody lifecycle actions
router.post('/:id/transfer', authenticate, requirePermission(PERMISSIONS.EVIDENCE_TRANSFER), validate(evidenceTransferSchema), evidenceController.transferEvidence);
router.post('/:id/accept', authenticate, requirePermission(PERMISSIONS.EVIDENCE_ACCEPT), validate(evidenceAcceptSchema), evidenceController.acceptTransfer);
router.post('/:id/release', authenticate, requirePermission(PERMISSIONS.EVIDENCE_RELEASE), validate(evidenceReleaseSchema), evidenceController.releaseEvidence);
router.post('/:id/return', authenticate, requirePermission(PERMISSIONS.EVIDENCE_RELEASE), validate(evidenceReturnSchema), evidenceController.returnEvidence);
router.post('/:id/examination/start', authenticate, requirePermission(PERMISSIONS.EVIDENCE_EXAMINE), validate(evidenceExaminationStartSchema), evidenceController.startExamination);
router.post('/:id/examination/complete', authenticate, requirePermission(PERMISSIONS.EVIDENCE_EXAMINE), validate(evidenceExaminationCompleteSchema), evidenceController.completeExamination);
router.post('/:id/seal', authenticate, requirePermission(PERMISSIONS.EVIDENCE_SEAL), validate(evidenceSealSchema), evidenceController.sealEvidence);
router.post('/:id/unseal', authenticate, requirePermission(PERMISSIONS.EVIDENCE_UNSEAL), validate(evidenceUnsealSchema), evidenceController.unsealEvidence);
router.post('/:id/verify-integrity', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VERIFY_INTEGRITY), validate(evidenceIdParamSchema), evidenceController.verifyEvidenceIntegrity);
router.post('/:id/verify-chain', authenticate, requirePermission(PERMISSIONS.EVIDENCE_VERIFY_CHAIN), validate(evidenceIdParamSchema), evidenceController.verifyEvidenceChain);
router.post('/:id/archive', authenticate, requirePermission(PERMISSIONS.EVIDENCE_ARCHIVE), validate(evidenceArchiveSchema), evidenceController.archiveEvidence);

// Soft-delete reserved for SUPER_ADMIN (evidence hidden, retained for audit)
router.delete('/:id', authenticate, requireRole(ROLES.SUPER_ADMIN), validate(evidenceIdParamSchema), evidenceController.deleteEvidence);

module.exports = router;