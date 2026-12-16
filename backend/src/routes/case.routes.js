const express = require('express');
const router = express.Router();
const caseController = require('../controllers/case.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireRole } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  PERMISSIONS,
  ROLES,
} = require('../utils/constants');
const {
  caseCreateSchema,
  caseUpdateSchema,
  caseAssignSchema,
  caseInvestigatorSchema,
  caseRemoveInvestigatorSchema,
  caseNoteSchema,
  caseCloseSchema,
  caseArchiveSchema,
  caseReopenSchema,
  caseInvestigationReportSchema,
  caseIdParamSchema,
} = require('../utils/validators');

// NOTE: /stats must be declared before /:id so Express does not treat "stats" as an id param.
router.get('/stats', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), caseController.getCaseStats);

router.post('/', authenticate, requirePermission(PERMISSIONS.CASES_CREATE), validate(caseCreateSchema), caseController.createCase);

router.get('/', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), caseController.getCases);

router.get('/:id', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), validate(caseIdParamSchema), caseController.getCaseById);

router.put('/:id', authenticate, requirePermission(PERMISSIONS.CASES_UPDATE), validate([...caseIdParamSchema, ...caseUpdateSchema]), caseController.updateCase);

router.post('/:id/assign', authenticate, requirePermission(PERMISSIONS.CASES_ASSIGN), validate([...caseIdParamSchema, ...caseAssignSchema]), caseController.assignCase);

router.get('/:id/team', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), validate(caseIdParamSchema), caseController.getCaseTeam);

router.post('/:id/investigators', authenticate, requirePermission(PERMISSIONS.CASES_ASSIGN), validate([...caseIdParamSchema, ...caseInvestigatorSchema]), caseController.addInvestigator);

router.delete('/:id/investigators/:userId', authenticate, requirePermission(PERMISSIONS.CASES_ASSIGN), validate(caseRemoveInvestigatorSchema), caseController.removeInvestigator);

router.post('/:id/notes', authenticate, requirePermission(PERMISSIONS.CASES_NOTES), validate([...caseIdParamSchema, ...caseNoteSchema]), caseController.addCaseNote);

router.get('/:id/timeline', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), validate(caseIdParamSchema), caseController.getCaseTimeline);

router.get('/:id/notes', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), validate(caseIdParamSchema), caseController.getCaseNotes);

router.get('/:id/activity', authenticate, requirePermission(PERMISSIONS.CASES_VIEW), validate(caseIdParamSchema), caseController.getCaseActivity);

router.post('/:id/close', authenticate, requirePermission(PERMISSIONS.CASES_CLOSE), validate([...caseIdParamSchema, ...caseCloseSchema]), caseController.closeCase);

router.post('/:id/archive', authenticate, requirePermission(PERMISSIONS.CASES_ARCHIVE), validate([...caseIdParamSchema, ...caseArchiveSchema]), caseController.archiveCase);

router.post('/:id/reopen', authenticate, requirePermission(PERMISSIONS.CASES_STATUS), validate([...caseIdParamSchema, ...caseReopenSchema]), caseController.reopenCase);

router.post('/:id/legal-hold', authenticate, requireRole(ROLES.SUPER_ADMIN), validate([...caseIdParamSchema, ...caseArchiveSchema]), caseController.placeLegalHold);

router.delete('/:id/legal-hold', authenticate, requireRole(ROLES.SUPER_ADMIN), validate(caseIdParamSchema), caseController.removeLegalHold);

router.put('/:id/investigation-report', authenticate, requirePermission(PERMISSIONS.CASES_UPDATE), validate([...caseIdParamSchema, ...caseInvestigationReportSchema]), caseController.upsertInvestigationReport);

router.post('/:id/investigation-report/submit', authenticate, requirePermission(PERMISSIONS.CASES_UPDATE), validate(caseIdParamSchema), caseController.submitInvestigation);

router.delete('/:id', authenticate, requirePermission(PERMISSIONS.CASES_DELETE), validate([...caseIdParamSchema, ...caseArchiveSchema]), caseController.deleteCase);

module.exports = router;