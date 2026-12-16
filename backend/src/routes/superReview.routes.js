const express = require('express');
const router = express.Router();
const superReviewController = require('../controllers/superReview.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  superReviewCaseIdParamSchema,
  superReviewRequestSchema,
  superReviewApproveSchema,
  superReviewSendBackSchema,
  superReviewRejectSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/', authenticate, requirePermission(PERMISSIONS.SUPER_REVIEW_VIEW), superReviewController.getSuperReviewQueue);

router.get('/:caseId', authenticate, requirePermission(PERMISSIONS.SUPER_REVIEW_VIEW), validate(superReviewCaseIdParamSchema), superReviewController.getSuperReviewContext);

router.post(
  '/:caseId/request',
  authenticate,
  requirePermission(PERMISSIONS.SUPER_REVIEW_REQUEST),
  validate(superReviewRequestSchema),
  superReviewController.requestSuperReview
);

router.post(
  '/:caseId/approve',
  authenticate,
  requirePermission(PERMISSIONS.SUPER_REVIEW_APPROVE),
  validate(superReviewApproveSchema),
  superReviewController.approveSuperReview
);

router.post(
  '/:caseId/send-back',
  authenticate,
  requirePermission(PERMISSIONS.SUPER_REVIEW_SEND_BACK),
  validate(superReviewSendBackSchema),
  superReviewController.sendBackSuperReview
);

router.post(
  '/:caseId/reject',
  authenticate,
  requirePermission(PERMISSIONS.SUPER_REVIEW_REJECT),
  validate(superReviewRejectSchema),
  superReviewController.rejectSuperReview
);

module.exports = router;