const express = require('express');
const router = express.Router();
const safetyEscalationController = require('../controllers/safetyEscalation.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { requireRole } = require('../middleware/rbac');
const { ROLES } = require('../utils/constants');
const {
  safetyEscalationCreateSchema,
  safetyEscalationParamSchema,
  safetyEscalationActionSchema,
  safetyEscalationCaseSchema,
  safetyEscalationLegalReviewSchema,
} = require('../utils/validators');

// Safet users create and manage escalations; LEGAL_OFFICER gets a scoped legal
// view. This is a deliberate, route-scoped grant — the RBAC matrix is
// unchanged and court/audit/read-only roles never receive escalation access.
router.post('/', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN), validate(safetyEscalationCreateSchema), safetyEscalationController.create);
router.get('/', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.LEGAL_OFFICER, ROLES.SUPER_ADMIN), safetyEscalationController.list);
router.get('/:escalationId', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.LEGAL_OFFICER, ROLES.SUPER_ADMIN), validate(safetyEscalationParamSchema), safetyEscalationController.getOne);
// Part 7 — the two follow-on actions, each gated on the permission the SERVICE
// enforces. The role list here is a first gate only: `create-case` requires
// CASES_CREATE, which in this build means SUPER_ADMIN, and the service refuses
// anybody else regardless of what this line allows.
router.post('/:escalationId/create-case', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN), validate(safetyEscalationCaseSchema), safetyEscalationController.createCase);
// Legal review is a case workflow, so the actors are the ones who can start one:
// the legal office and the officers above it. The escalation must already target
// them and already have a case, or the service refuses.
router.post('/:escalationId/request-legal-review', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.LEGAL_OFFICER, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER, ROLES.SUPER_ADMIN), validate(safetyEscalationLegalReviewSchema), safetyEscalationController.requestLegalReview);

router.post('/:escalationId/resolve', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.LEGAL_OFFICER, ROLES.SUPER_ADMIN), validate(safetyEscalationActionSchema), safetyEscalationController.resolve);
router.post('/:escalationId/cancel', authenticate, requireRole(ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN), validate(safetyEscalationActionSchema), safetyEscalationController.cancel);

module.exports = router;