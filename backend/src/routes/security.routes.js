const express = require('express');
const router = express.Router();
const securityController = require('../controllers/security.controller');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const { ROLES } = require('../utils/constants');
const { adminLimiter } = require('../middleware/rateLimiter');
const { param } = require('express-validator');

router.use(adminLimiter);

const alertParamSchema = [
  param('id').isMongoId().withMessage('Valid alert ID is required'),
];

router.get('/config', authenticate, requireRole(ROLES.SUPER_ADMIN), securityController.getConfig);
router.get('/alerts', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), securityController.getAlerts);
router.post('/alerts/:id/acknowledge', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), validate(alertParamSchema), securityController.acknowledgeAlert);
router.post('/alerts/:id/resolve', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), validate(alertParamSchema), securityController.resolveAlert);

module.exports = router;