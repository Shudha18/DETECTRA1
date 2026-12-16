const express = require('express');
const router = express.Router();
const workflowController = require('../controllers/workflow.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { requirePermission, requireAnyPermission, requireRole, ROLES } = require('../middleware/rbac');
const { PERMISSIONS } = require('../utils/constants');
const {
  workflowStartSchema,
  workflowActionSchema,
  workflowInstanceParamSchema,
  workflowDefinitionCreateSchema,
  workflowDefinitionUpdateSchema,
  workflowDefinitionParamSchema,
  workflowDefinitionResolveSchema,
  workflowDelegateSchema,
  workflowDelegationParamSchema,
} = require('../utils/validators');

/**
 * Workflow is internal platform machinery. Every route here is behind a real
 * permission check now.
 *
 * These 18 routes previously ran on `authenticate` alone, which meant ANY
 * signed-in account — including a WOMEN_USER — could create workflow
 * definitions, start workflows, act on instances, read platform statistics and
 * delegate other people's approvals. The client never showed a link, so nothing
 * about the exposure was visible from the UI.
 */

// Definition reads need the view permission; the definitions themselves are
// platform configuration, so changing one is restricted to supervisory roles.
const canViewWorkflow = requirePermission(PERMISSIONS.WORKFLOW_VIEW);
const canConfigureWorkflow = requireRole(ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER);

router.get('/definitions', authenticate, canViewWorkflow, workflowController.listDefinitions);
router.get('/definitions/resolve', authenticate, canViewWorkflow, validate(workflowDefinitionResolveSchema), workflowController.resolveDefinitions);
router.get('/definitions/:id', authenticate, canViewWorkflow, validate(workflowDefinitionParamSchema), workflowController.getDefinition);
router.post('/definitions', authenticate, canConfigureWorkflow, validate(workflowDefinitionCreateSchema), workflowController.createDefinition);
router.put('/definitions/:id', authenticate, canConfigureWorkflow, validate(workflowDefinitionUpdateSchema), workflowController.updateDefinition);
router.delete('/definitions/:id', authenticate, canConfigureWorkflow, validate(workflowDefinitionParamSchema), workflowController.deactivateDefinition);

router.post('/start', authenticate, requirePermission(PERMISSIONS.WORKFLOW_CREATE), validate(workflowStartSchema), workflowController.startWorkflow);

router.get('/instances', authenticate, canViewWorkflow, workflowController.listInstances);
router.get('/instances/pending', authenticate, canViewWorkflow, workflowController.listPending);
router.get('/instances/entity/:entityType/:entityId', authenticate, canViewWorkflow, workflowController.getInstanceByEntity);
router.get('/startable', authenticate, canViewWorkflow, workflowController.listStartable);
router.get('/stats', authenticate, canViewWorkflow, workflowController.getStats);
router.get('/instances/:id', authenticate, canViewWorkflow, validate(workflowInstanceParamSchema), workflowController.getInstance);
router.get('/instances/:id/history', authenticate, canViewWorkflow, validate(workflowInstanceParamSchema), workflowController.getHistory);
// The action type in the body decides which permission is needed, and the
// service layer still validates that specific transition. This gate only
// refuses an account that may not act on a workflow at all.
router.post(
  '/instances/:id/action',
  authenticate,
  requireAnyPermission(
    PERMISSIONS.WORKFLOW_SUBMIT,
    PERMISSIONS.WORKFLOW_FORWARD,
    PERMISSIONS.WORKFLOW_APPROVE,
    PERMISSIONS.WORKFLOW_REJECT,
    PERMISSIONS.WORKFLOW_SEND_BACK,
    PERMISSIONS.WORKFLOW_CANCEL,
    PERMISSIONS.WORKFLOW_DELEGATE
  ),
  validate(workflowActionSchema),
  workflowController.performAction
);

router.get('/delegations', authenticate, canViewWorkflow, workflowController.listDelegations);
router.post('/delegations', authenticate, requirePermission(PERMISSIONS.WORKFLOW_DELEGATE), validate(workflowDelegateSchema), workflowController.delegateWorkflow);
router.post('/delegations/:id/revoke', authenticate, requireAnyPermission(PERMISSIONS.WORKFLOW_DELEGATE, PERMISSIONS.WORKFLOW_CANCEL), validate(workflowDelegationParamSchema), workflowController.revokeDelegation);

module.exports = router;
