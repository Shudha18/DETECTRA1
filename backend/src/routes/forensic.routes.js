const express = require('express');
const router = express.Router();
const forensicController = require('../controllers/forensic.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  forensicRequestCreateSchema,
  forensicRequestIdParamSchema,
  forensicRequestAssignSchema,
  forensicRequestFindingsSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_VIEW), forensicController.listForensicRequests);

router.get('/:id', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_VIEW), validate(forensicRequestIdParamSchema), forensicController.getForensicRequest);

// IO / SENIOR / SUPER request forensic review on a specific case
router.post(
  '/case/:caseId',
  authenticate,
  requirePermission(PERMISSIONS.FORENSIC_REQUEST_CREATE),
  validate(forensicRequestCreateSchema),
  forensicController.createForensicRequest
);

router.post('/:id/assign', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_ASSIGN), validate(forensicRequestAssignSchema), forensicController.assignForensicRequest);
router.post('/:id/accept', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_WORK), validate(forensicRequestIdParamSchema), forensicController.acceptForensicRequest);
router.post('/:id/start', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_WORK), validate(forensicRequestIdParamSchema), forensicController.startForensicExamination);
router.put('/:id/findings', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_WORK), validate(forensicRequestFindingsSchema), forensicController.recordForensicFindings);
router.post('/:id/complete', authenticate, requirePermission(PERMISSIONS.FORENSIC_REQUEST_WORK), validate(forensicRequestIdParamSchema), forensicController.completeForensicReview);

module.exports = router;