const express = require('express');
const router = express.Router();
const courtReviewController = require('../controllers/courtReview.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  courtReviewCaseIdParamSchema,
  courtReviewRequestSchema,
  courtReviewAssignSchema,
  courtReviewRespondSchema,
  courtReviewCompleteSchema,
} = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');

router.get('/', authenticate, requirePermission(PERMISSIONS.COURT_REVIEW_VIEW), courtReviewController.getCourtReviewQueue);

router.get('/:caseId', authenticate, requirePermission(PERMISSIONS.COURT_REVIEW_VIEW), validate(courtReviewCaseIdParamSchema), courtReviewController.getCourtReviewContext);

router.post(
  '/:caseId/request',
  authenticate,
  requirePermission(PERMISSIONS.COURT_REVIEW_REQUEST),
  validate(courtReviewRequestSchema),
  courtReviewController.requestCourtReview
);

router.post(
  '/:caseId/assign',
  authenticate,
  requirePermission(PERMISSIONS.COURT_REVIEW_ASSIGN),
  validate(courtReviewAssignSchema),
  courtReviewController.assignCourtReview
);

router.post(
  '/:caseId/respond',
  authenticate,
  requirePermission(PERMISSIONS.COURT_REVIEW_RESPOND),
  validate(courtReviewRespondSchema),
  courtReviewController.respondCourtReview
);

router.post(
  '/:caseId/complete',
  authenticate,
  requirePermission(PERMISSIONS.COURT_REVIEW_RESPOND),
  validate(courtReviewCompleteSchema),
  courtReviewController.completeCourtReview
);

module.exports = router;