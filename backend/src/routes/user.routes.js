const express = require('express');
const router = express.Router();
const userController = require('../controllers/user.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission, preventSelfModification } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const { createUserSchema, changeRoleSchema, setStatusSchema, updatePermissionsSchema } = require('../utils/validators');
const { PERMISSIONS } = require('../utils/constants');
const { adminLimiter } = require('../middleware/rateLimiter');

router.use(adminLimiter);

router.get('/', authenticate, requirePermission('users.view'), userController.getUsers);
router.post('/', authenticate, requirePermission('users.create'), validate(createUserSchema), userController.createUser);
router.get('/roles', authenticate, requirePermission('users.view'), userController.getRoles);
router.get('/stats', authenticate, requirePermission('users.view'), userController.getStats);
router.get('/role/:role', authenticate, requirePermission('users.view'), userController.getUsersByRole);
router.get('/permissions/matrix', authenticate, requirePermission('users.manage_roles'), userController.getPermissionMatrix);

// Scoped assignment directory for assign/court-review/forensic UIs. Uses
// requireAnyPermission so legitimate assigners never need users.view
// (SUPER_ADMIN-only) simply to populate an assignment dropdown.
router.get(
  '/assignable',
  authenticate,
  requireAnyPermission(
    PERMISSIONS.CASES_ASSIGN,
    PERMISSIONS.FORENSIC_REQUEST_ASSIGN,
    PERMISSIONS.COURT_REVIEW_ASSIGN,
    PERMISSIONS.LEGAL_REVIEW_REQUEST
  ),
  userController.getAssignableUsers
);

router.put('/:id/role', authenticate, requirePermission('users.manage_roles'), preventSelfModification, validate(changeRoleSchema), userController.changeRole);
router.put('/:id/status', authenticate, requirePermission('users.update'), preventSelfModification, validate(setStatusSchema), userController.setUserStatus);
router.put('/:id/permissions', authenticate, requirePermission('users.manage_roles'), preventSelfModification, validate(updatePermissionsSchema), userController.updatePermissions);

router.get('/:id', authenticate, requirePermission('users.view'), userController.getUserById);
router.put('/:id', authenticate, requirePermission('users.update'), preventSelfModification, userController.updateUser);
router.delete('/:id', authenticate, requirePermission('users.delete'), userController.deleteUser);

module.exports = router;