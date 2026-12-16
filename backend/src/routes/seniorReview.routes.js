const express = require('express');
const router = express.Router();
const seniorReviewController = require('../controllers/seniorReview.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  seniorReviewCaseIdParamSchema,
  seniorReviewApproveSchema,
  seniorReviewSendBackSchema,
  seniorReviewRejectSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/', authenticate, requirePermission(PERMISSIONS.SENIOR_REVIEW_VIEW), seniorReviewController.getSeniorReviewQueue);

router.get('/:caseId', authenticate, requirePermission(PERMISSIONS.SENIOR_REVIEW_VIEW), validate(seniorReviewCaseIdParamSchema), seniorReviewController.getSeniorReviewContext);

router.post(
  '/:caseId/approve',
  authenticate,
  requirePermission(PERMISSIONS.SENIOR_REVIEW_APPROVE),
  validate(seniorReviewApproveSchema),
  seniorReviewController.approveSeniorReview
);

router.post(
  '/:caseId/send-back',
  authenticate,
  requirePermission(PERMISSIONS.SENIOR_REVIEW_SEND_BACK),
  validate(seniorReviewSendBackSchema),
  seniorReviewController.sendBackSeniorReview
);

router.post(
  '/:caseId/reject',
  authenticate,
  requirePermission(PERMISSIONS.SENIOR_REVIEW_REJECT),
  validate(seniorReviewRejectSchema),
  seniorReviewController.rejectSeniorReview
);

module.exports = router;