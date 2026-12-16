const express = require('express');
const router = express.Router();
const legalReviewController = require('../controllers/legalReview.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  legalReviewCaseIdParamSchema,
  legalReviewRequestSchema,
  legalReviewApproveSchema,
  legalReviewSendBackSchema,
  legalReviewRejectSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/', authenticate, requirePermission(PERMISSIONS.LEGAL_REVIEW_VIEW), legalReviewController.getLegalReviewQueue);

router.get('/:caseId', authenticate, requirePermission(PERMISSIONS.LEGAL_REVIEW_VIEW), validate(legalReviewCaseIdParamSchema), legalReviewController.getLegalReviewContext);

router.post(
  '/:caseId/request',
  authenticate,
  requirePermission(PERMISSIONS.LEGAL_REVIEW_REQUEST),
  validate(legalReviewRequestSchema),
  legalReviewController.requestLegalReview
);

router.post(
  '/:caseId/approve',
  authenticate,
  requirePermission(PERMISSIONS.LEGAL_REVIEW_APPROVE),
  validate(legalReviewApproveSchema),
  legalReviewController.approveLegalReview
);

router.post(
  '/:caseId/send-back',
  authenticate,
  requirePermission(PERMISSIONS.LEGAL_REVIEW_SEND_BACK),
  validate(legalReviewSendBackSchema),
  legalReviewController.sendBackLegalReview
);

router.post(
  '/:caseId/reject',
  authenticate,
  requirePermission(PERMISSIONS.LEGAL_REVIEW_REJECT),
  validate(legalReviewRejectSchema),
  legalReviewController.rejectLegalReview
);

module.exports = router;